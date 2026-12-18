/**
 * One-time idempotent D1 -> Neon Postgres data migration, orphan reconciliation,
 * projection backfill, and parity verification tool.
 *
 * Usage:
 *   node --network-family-autoselection-attempt-timeout=2000 \
 *     scripts/migrate-d1-to-neon.ts \
 *     --gizlet-sql <path> \
 *     --dashboard-sql <path> \
 *     [--dry-run] \
 *     [--truncate]
 *
 * Environment:
 *   DATABASE_URL  Neon Postgres direct connection string (neondb_owner)
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import pg from "pg";

type ColKind =
  | "text"
  | "text_null"
  | "int"
  | "int_null"
  | "bigint"
  | "bigint_null"
  | "bool"
  | "bool_null"
  | "ts"
  | "ts_null"
  | "ts_zero_null"
  | "text_array"
  | "text_array_null"
  | "jsonb"
  | "jsonb_obj"
  | "jsonb_arr"
  | "jsonb_null";

interface ColDef {
  name: string;
  kind: ColKind;
}

interface TableSpec {
  schema: "public" | "dashboard";
  table: string;
  sourceDb: "gizlet" | "dashboard";
  pk: readonly string[];
  columns: readonly ColDef[];
  /** Overwrite conflicting rows (used for `seasons` so real D1 Season 0 replaces 0016 seed). */
  upsertOnConflict?: boolean;
}

interface TableReport {
  table: string;
  sourceRows: number;
  droppedRows: number;
  droppedByReason: Record<string, number>;
  nullifiedUserId: number;
  nullifiedParentId: number;
  validRows: number;
  targetRows?: number;
}

interface SampleCheckResult {
  table: string;
  sampled: number;
  matched: number;
  mismatches: Array<{ pk: string; reason: string }>;
}

interface ParityReport {
  passed: boolean;
  tableCountMismatches: Array<{ table: string; expected: number; actual: number }>;
  aggregates: {
    gizletsDownloads: { expected: number; actual: number; ok: boolean };
    gizletsFlame: { expected: number; actual: number; ok: boolean };
    gizletsVisibility: { expected: Record<string, number>; actual: Record<string, number>; ok: boolean };
    publishedBlogSlugs: { expectedCount: number; actualCount: number; ok: boolean; diff?: string[] };
    hostedRepositoryIds: { expectedCount: number; actualCount: number; ok: boolean; diff?: string[] };
    dashboardAuditLogs: {
      expectedCount: number;
      actualCount: number;
      expectedMaxId: number | null;
      actualMaxId: number | null;
      ok: boolean;
    };
  };
  samples: SampleCheckResult[];
}

const PG_CAST: Record<ColKind, string> = {
  text: "text",
  text_null: "text",
  int: "integer",
  int_null: "integer",
  bigint: "bigint",
  bigint_null: "bigint",
  bool: "boolean",
  bool_null: "boolean",
  ts: "timestamptz",
  ts_null: "timestamptz",
  ts_zero_null: "timestamptz",
  text_array: "text[]",
  text_array_null: "text[]",
  jsonb: "jsonb",
  jsonb_obj: "jsonb",
  jsonb_arr: "jsonb",
  jsonb_null: "jsonb",
};

/** All 43 migrated tables in strict topological foreign-key order. */
const TABLE_SPECS: readonly TableSpec[] = [
  {
    schema: "public",
    table: "deleted_gizlets",
    sourceDb: "gizlet",
    pk: ["repo"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "purged_at", kind: "ts_zero_null" },
    ],
  },
  {
    schema: "public",
    table: "gizlets",
    sourceDb: "gizlet",
    pk: ["repo"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "owner", kind: "text" },
      { name: "name_repo", kind: "text" },
      { name: "repository_id", kind: "bigint_null" },
      { name: "app_id", kind: "text" },
      { name: "name", kind: "text" },
      { name: "names", kind: "jsonb_obj" },
      { name: "description", kind: "text_null" },
      { name: "descriptions", kind: "jsonb_obj" },
      { name: "kind", kind: "text" },
      { name: "category", kind: "text" },
      { name: "tags", kind: "text_array" },
      { name: "color", kind: "text_null" },
      { name: "license", kind: "text_null" },
      { name: "links", kind: "jsonb_obj" },
      { name: "icon", kind: "text_null" },
      { name: "cover", kind: "text_null" },
      { name: "pattern", kind: "text_null" },
      { name: "screenshots", kind: "jsonb_arr" },
      { name: "about", kind: "jsonb_obj" },
      { name: "controls", kind: "jsonb_arr" },
      { name: "latest_tag", kind: "text_null" },
      { name: "stable_tag", kind: "text_null" },
      { name: "previous_stable_tag", kind: "text_null" },
      { name: "version", kind: "text_null" },
      { name: "targets", kind: "text_array" },
      { name: "tiers", kind: "text_array" },
      { name: "downloads", kind: "bigint" },
      { name: "visibility", kind: "text" },
      { name: "visibility_reason", kind: "text_null" },
      { name: "visibility_locked", kind: "bool" },
      { name: "publish", kind: "bool" },
      { name: "web_play", kind: "bool" },
      { name: "background", kind: "text_array" },
      { name: "permissions", kind: "text_array" },
      { name: "private", kind: "bool" },
      { name: "marks", kind: "text_array" },
      { name: "rating_count", kind: "int" },
      { name: "rating_sum", kind: "int" },
      { name: "score", kind: "int" },
      { name: "like_count", kind: "int" },
      { name: "comment_count", kind: "int" },
      { name: "fame_base", kind: "bigint" },
      { name: "flame", kind: "bigint" },
      { name: "platform", kind: "text_null" },
      { name: "takedown_kind", kind: "text_null" },
      { name: "takedown_reference", kind: "text_null" },
      { name: "takedown_claimant", kind: "text_null" },
      { name: "takedown_at", kind: "ts_null" },
      { name: "created_at", kind: "ts" },
      { name: "updated_at", kind: "ts" },
      { name: "checked_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "releases",
    sourceDb: "gizlet",
    pk: ["repo", "tag"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "tag", kind: "text" },
      { name: "version", kind: "text" },
      { name: "status", kind: "text" },
      { name: "revision", kind: "int" },
      { name: "error", kind: "text_null" },
      { name: "warnings", kind: "jsonb_arr" },
      { name: "spec_json", kind: "jsonb" },
      { name: "mirrored", kind: "bool" },
      { name: "published_at", kind: "ts" },
      { name: "updated_at", kind: "ts" },
      { name: "scan", kind: "text_null" },
      { name: "scan_report", kind: "jsonb_null" },
      { name: "repository_id", kind: "bigint_null" },
      { name: "source", kind: "text" },
      { name: "promoted_at", kind: "ts_null" },
      { name: "promoted_by", kind: "text_null" },
      { name: "stable_checked_revision", kind: "int_null" },
    ],
  },
  {
    schema: "public",
    table: "packages",
    sourceDb: "gizlet",
    pk: ["repo", "tag", "file"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "tag", kind: "text" },
      { name: "file", kind: "text" },
      { name: "target", kind: "text" },
      { name: "tier", kind: "text" },
      { name: "entry", kind: "text" },
      { name: "size", kind: "bigint_null" },
      { name: "sha256", kind: "text_null" },
      { name: "object", kind: "text_null" },
      { name: "revision", kind: "int" },
      { name: "assets_json", kind: "jsonb_arr" },
      { name: "split", kind: "int" },
    ],
  },
  {
    schema: "public",
    table: "release_assets",
    sourceDb: "gizlet",
    pk: ["repo", "tag", "revision", "name"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "tag", kind: "text" },
      { name: "revision", kind: "int" },
      { name: "name", kind: "text" },
      { name: "file", kind: "text" },
      { name: "mount", kind: "text" },
      { name: "size", kind: "bigint_null" },
      { name: "sha256", kind: "text_null" },
      { name: "object", kind: "text_null" },
      { name: "kind", kind: "text" },
      { name: "download", kind: "bool" },
      { name: "required", kind: "bool" },
      { name: "title", kind: "text_null" },
      { name: "titles_json", kind: "jsonb_null" },
      { name: "detect_json", kind: "jsonb_null" },
    ],
  },
  {
    schema: "public",
    table: "package_lineage",
    sourceDb: "gizlet",
    pk: ["repo", "tag", "source_sha256"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "tag", kind: "text" },
      { name: "source_sha256", kind: "text" },
    ],
  },
  {
    schema: "public",
    table: "repo_upload_state",
    sourceDb: "gizlet",
    pk: ["repo"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "next_build", kind: "int" },
      { name: "promoting_tag", kind: "text_null" },
      { name: "promoting_at", kind: "ts_null" },
    ],
  },
  {
    schema: "public",
    table: "misses",
    sourceDb: "gizlet",
    pk: ["repo"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "checked_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "hosted_gizlets",
    sourceDb: "gizlet",
    pk: ["repo"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "owner_user_id", kind: "text_null" },
      { name: "owner", kind: "text" },
      { name: "slug", kind: "text" },
      { name: "app_id", kind: "text" },
      { name: "name", kind: "text" },
      { name: "repository_id", kind: "bigint" },
      { name: "version", kind: "text" },
      { name: "next_build", kind: "int" },
      { name: "promoting_tag", kind: "text_null" },
      { name: "promoting_at", kind: "ts_null" },
      { name: "github_repository_id", kind: "bigint_null" },
      { name: "github_repo", kind: "text_null" },
      { name: "github_private", kind: "bool_null" },
      { name: "github_default_branch", kind: "text_null" },
      { name: "github_branch_checked_at", kind: "ts_null" },
      { name: "github_bound_by", kind: "text_null" },
      { name: "github_bound_at", kind: "ts_null" },
      { name: "created_at", kind: "ts" },
      { name: "deleted_at", kind: "ts_null" },
    ],
  },
  {
    schema: "public",
    table: "hosted_builds",
    sourceDb: "gizlet",
    pk: ["repo", "build"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "build", kind: "int" },
      { name: "version", kind: "text" },
      { name: "status", kind: "text" },
      { name: "toml", kind: "text" },
      { name: "source", kind: "text" },
      { name: "commit_sha", kind: "text_null" },
      { name: "created_by", kind: "text_null" },
      { name: "created_at", kind: "ts" },
      { name: "expires_at", kind: "ts" },
      { name: "submitted_at", kind: "ts_null" },
      { name: "tag", kind: "text_null" },
      { name: "upload_token_hash", kind: "text_null" },
    ],
  },
  {
    schema: "public",
    table: "hosted_build_files",
    sourceDb: "gizlet",
    pk: ["repo", "build", "kind", "path"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "build", kind: "int" },
      { name: "kind", kind: "text" },
      { name: "path", kind: "text" },
      { name: "target", kind: "text_null" },
      { name: "tier", kind: "text_null" },
      { name: "sha256", kind: "text" },
      { name: "size", kind: "bigint" },
    ],
  },
  {
    schema: "public",
    table: "hosted_blobs",
    sourceDb: "gizlet",
    pk: ["repo", "sha256"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "sha256", kind: "text" },
      { name: "size", kind: "bigint" },
      { name: "parts", kind: "int" },
      { name: "object", kind: "text" },
      { name: "upload_id", kind: "text_null" },
      { name: "complete", kind: "bool" },
      { name: "verified", kind: "bool" },
      { name: "created_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "hosted_blob_parts",
    sourceDb: "gizlet",
    pk: ["repo", "sha256", "part"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "sha256", kind: "text" },
      { name: "part", kind: "int" },
      { name: "etag", kind: "text" },
    ],
  },
  {
    schema: "public",
    table: "hosted_tags",
    sourceDb: "gizlet",
    pk: ["repo", "tag"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "tag", kind: "text" },
      { name: "build", kind: "int" },
      { name: "created_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "ratings",
    sourceDb: "gizlet",
    pk: ["repo", "user_id"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "user_id", kind: "text" },
      { name: "stars", kind: "int" },
      { name: "created_at", kind: "ts" },
      { name: "updated_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "likes",
    sourceDb: "gizlet",
    pk: ["repo", "user_id"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "user_id", kind: "text" },
      { name: "created_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "comments",
    sourceDb: "gizlet",
    pk: ["id"],
    columns: [
      { name: "id", kind: "bigint" },
      { name: "repo", kind: "text" },
      { name: "parent_id", kind: "bigint_null" },
      { name: "user_id", kind: "text_null" },
      { name: "author_name", kind: "text" },
      { name: "author_image", kind: "text_null" },
      { name: "author_github", kind: "text_null" },
      { name: "developer", kind: "bool" },
      { name: "body", kind: "text" },
      { name: "created_at", kind: "ts" },
      { name: "deleted_at", kind: "ts_null" },
    ],
  },
  {
    schema: "public",
    table: "wants",
    sourceDb: "gizlet",
    pk: ["handheld", "user_id"],
    columns: [
      { name: "handheld", kind: "text" },
      { name: "user_id", kind: "text" },
      { name: "created_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "input_mappings",
    sourceDb: "gizlet",
    pk: ["user_id"],
    columns: [
      { name: "user_id", kind: "text" },
      { name: "mapping", kind: "jsonb" },
      { name: "updated_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "developers",
    sourceDb: "gizlet",
    pk: ["login"],
    columns: [
      { name: "login", kind: "text" },
      { name: "github_id", kind: "bigint_null" },
      { name: "kind", kind: "text_null" },
      { name: "name", kind: "text_null" },
      { name: "bio", kind: "text_null" },
      { name: "blog", kind: "text_null" },
      { name: "location", kind: "text_null" },
      { name: "followers", kind: "int_null" },
      { name: "links", kind: "jsonb_arr" },
      { name: "avatar", kind: "text_null" },
      { name: "checked_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "links",
    sourceDb: "gizlet",
    pk: ["id"],
    columns: [
      { name: "id", kind: "text" },
      { name: "gizlet", kind: "text" },
      { name: "repo", kind: "text" },
      { name: "repository_id", kind: "bigint_null" },
      { name: "user_id", kind: "text_null" },
      { name: "expires_at", kind: "ts_null" },
      { name: "created_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "seasons",
    sourceDb: "gizlet",
    pk: ["number"],
    upsertOnConflict: true,
    columns: [
      { name: "number", kind: "int" },
      { name: "started_at", kind: "ts" },
      { name: "ends_at", kind: "ts_null" },
      { name: "tiers", kind: "jsonb" },
      { name: "backfilled_at", kind: "ts_null" },
      { name: "settled_at", kind: "ts_null" },
      { name: "purged_at", kind: "ts_null" },
    ],
  },
  {
    schema: "public",
    table: "fame_events",
    sourceDb: "gizlet",
    pk: ["id"],
    columns: [
      { name: "id", kind: "bigint" },
      { name: "created_at", kind: "ts" },
      { name: "user_id", kind: "text_null" },
      { name: "device_id", kind: "text_null" },
      { name: "repo", kind: "text" },
      { name: "action", kind: "text" },
      { name: "detail", kind: "jsonb_obj" },
      { name: "author", kind: "bool_null" },
      { name: "outcome", kind: "text" },
      { name: "user_name", kind: "text_null" },
      { name: "user_image", kind: "text_null" },
      { name: "user_github", kind: "text_null" },
      { name: "user_handle", kind: "text_null" },
    ],
  },
  {
    schema: "public",
    table: "fame_verdicts",
    sourceDb: "gizlet",
    pk: ["event_id"],
    columns: [
      { name: "event_id", kind: "bigint" },
      { name: "user_id", kind: "text_null" },
      { name: "author", kind: "bool_null" },
      { name: "outcome", kind: "text" },
      { name: "judged_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "fame_records",
    sourceDb: "gizlet",
    pk: ["key"],
    columns: [
      { name: "key", kind: "text" },
      { name: "season", kind: "int" },
      { name: "kind", kind: "text" },
      { name: "repo", kind: "text" },
      { name: "owner", kind: "text" },
      { name: "user_id", kind: "text_null" },
      { name: "user_points", kind: "int" },
      { name: "gizlet_points", kind: "int" },
      { name: "event_id", kind: "bigint_null" },
      { name: "day", kind: "text" },
      { name: "created_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "fame_season_gizlets",
    sourceDb: "gizlet",
    pk: ["season", "repo"],
    columns: [
      { name: "season", kind: "int" },
      { name: "repo", kind: "text" },
      { name: "owner", kind: "text" },
      { name: "fame", kind: "int" },
      { name: "downloads", kind: "int" },
      { name: "likes", kind: "int" },
      { name: "comments", kind: "int" },
      { name: "ratings", kind: "int" },
      { name: "daily", kind: "jsonb" },
    ],
  },
  {
    schema: "public",
    table: "fame_season_users",
    sourceDb: "gizlet",
    pk: ["season", "user_id"],
    columns: [
      { name: "season", kind: "int" },
      { name: "user_id", kind: "text" },
      { name: "github_login", kind: "text_null" },
      { name: "fame", kind: "int" },
      { name: "own", kind: "int" },
      { name: "crafted", kind: "int" },
      { name: "tier", kind: "int" },
      { name: "daily", kind: "jsonb" },
      { name: "collected", kind: "int" },
      { name: "crafted_downloads", kind: "int" },
      { name: "crafted_likes", kind: "int" },
    ],
  },
  {
    schema: "public",
    table: "fame_authors",
    sourceDb: "gizlet",
    pk: ["repo", "user_id"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "user_id", kind: "text" },
      { name: "developer", kind: "bool" },
      { name: "checked_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "fame_avatars",
    sourceDb: "gizlet",
    pk: ["user_id", "source"],
    columns: [
      { name: "user_id", kind: "text" },
      { name: "source", kind: "text" },
      { name: "object", kind: "text_null" },
      { name: "checked_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "fame_cards",
    sourceDb: "gizlet",
    pk: ["user_id", "season", "side", "frame"],
    columns: [
      { name: "user_id", kind: "text" },
      { name: "season", kind: "int" },
      { name: "side", kind: "text" },
      { name: "frame", kind: "text" },
      { name: "version", kind: "text_null" },
      { name: "object", kind: "text_null" },
      { name: "rendered_at", kind: "ts_null" },
      { name: "rendering_at", kind: "ts_null" },
    ],
  },
  {
    schema: "public",
    table: "fame_devices",
    sourceDb: "gizlet",
    pk: ["device_id"],
    columns: [
      { name: "device_id", kind: "text" },
      { name: "user_id", kind: "text" },
      { name: "linked_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "fame_pending",
    sourceDb: "gizlet",
    pk: ["kind", "target", "user_id"],
    columns: [
      { name: "kind", kind: "text" },
      { name: "target", kind: "text" },
      { name: "user_id", kind: "text" },
      { name: "after_id", kind: "bigint" },
      { name: "created_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "blog_posts",
    sourceDb: "gizlet",
    pk: ["id"],
    columns: [
      { name: "id", kind: "bigint" },
      { name: "slug", kind: "text" },
      { name: "title", kind: "text" },
      { name: "summary", kind: "text" },
      { name: "body", kind: "text" },
      { name: "revision", kind: "int" },
      { name: "published_slug", kind: "text_null" },
      { name: "published_title", kind: "text_null" },
      { name: "published_summary", kind: "text_null" },
      { name: "published_body", kind: "text_null" },
      { name: "published_at", kind: "ts_null" },
      { name: "revised_at", kind: "ts_null" },
      { name: "created_by", kind: "text" },
      { name: "updated_by", kind: "text" },
      { name: "published_by", kind: "text_null" },
      { name: "created_at", kind: "ts" },
      { name: "updated_at", kind: "ts" },
      { name: "source_locale", kind: "text" },
      { name: "category", kind: "text" },
      { name: "tags", kind: "text_array" },
      { name: "translation_key", kind: "text" },
      { name: "published_source_locale", kind: "text_null" },
      { name: "published_category", kind: "text_null" },
      { name: "published_tags", kind: "text_array_null" },
      { name: "published_translation_key", kind: "text_null" },
      { name: "format", kind: "text" },
      { name: "published_format", kind: "text" },
      { name: "helpful_count", kind: "int" },
    ],
  },
  {
    schema: "public",
    table: "blog_translations",
    sourceDb: "gizlet",
    pk: ["post_id", "translation_key", "locale"],
    columns: [
      { name: "post_id", kind: "bigint" },
      { name: "translation_key", kind: "text" },
      { name: "locale", kind: "text" },
      { name: "title", kind: "text" },
      { name: "summary", kind: "text" },
      { name: "body", kind: "text" },
    ],
  },
  {
    schema: "public",
    table: "blog_featured",
    sourceDb: "gizlet",
    pk: ["post_id"],
    columns: [
      { name: "post_id", kind: "bigint" },
      { name: "position", kind: "int" },
    ],
  },
  {
    schema: "public",
    table: "blog_helpful",
    sourceDb: "gizlet",
    pk: ["post_id", "user_id"],
    columns: [
      { name: "post_id", kind: "bigint" },
      { name: "user_id", kind: "text" },
      { name: "created_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "marks",
    sourceDb: "gizlet",
    pk: ["repo", "mark"],
    columns: [
      { name: "repo", kind: "text" },
      { name: "mark", kind: "text" },
      { name: "note", kind: "text_null" },
      { name: "created_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "infected",
    sourceDb: "gizlet",
    pk: ["sha256"],
    columns: [
      { name: "sha256", kind: "text" },
      { name: "repo", kind: "text" },
      { name: "tag", kind: "text" },
      { name: "error", kind: "text" },
      { name: "created_at", kind: "ts" },
    ],
  },
  {
    schema: "public",
    table: "takedowns",
    sourceDb: "gizlet",
    pk: ["id"],
    columns: [
      { name: "id", kind: "bigint" },
      { name: "repo", kind: "text" },
      { name: "owner_key", kind: "text" },
      { name: "kind", kind: "text" },
      { name: "visibility", kind: "text" },
      { name: "claimant", kind: "text_null" },
      { name: "reference", kind: "text_null" },
      { name: "reason", kind: "text_null" },
      { name: "actor", kind: "text_null" },
      { name: "created_at", kind: "ts" },
      { name: "reversed_at", kind: "ts_null" },
      { name: "reversed_reason", kind: "text_null" },
    ],
  },
  {
    schema: "public",
    table: "infringer_strikes",
    sourceDb: "gizlet",
    pk: ["owner_key"],
    columns: [
      { name: "owner_key", kind: "text" },
      { name: "strike_count", kind: "int" },
      { name: "last_takedown_at", kind: "ts" },
      { name: "blocked_at", kind: "ts_null" },
    ],
  },
  {
    schema: "public",
    table: "handheld_ports",
    sourceDb: "gizlet",
    pk: ["handheld"],
    columns: [
      { name: "handheld", kind: "text" },
      { name: "progress", kind: "text" },
      { name: "estimated_release_date", kind: "text_null" },
    ],
  },
  {
    schema: "dashboard",
    table: "audit_logs",
    sourceDb: "dashboard",
    pk: ["id"],
    columns: [
      { name: "id", kind: "bigint" },
      { name: "created_at", kind: "ts" },
      { name: "actor_user_id", kind: "text_null" },
      { name: "actor_email", kind: "text_null" },
      { name: "actor_type", kind: "text" },
      { name: "actor_roles", kind: "jsonb_arr" },
      { name: "action", kind: "text" },
      { name: "target_type", kind: "text" },
      { name: "target_id", kind: "text" },
      { name: "before_json", kind: "jsonb_null" },
      { name: "after_json", kind: "jsonb_null" },
      { name: "reason", kind: "text_null" },
      { name: "ip", kind: "text_null" },
      { name: "user_agent", kind: "text_null" },
    ],
  },
  {
    schema: "dashboard",
    table: "operator_notes",
    sourceDb: "dashboard",
    pk: ["id"],
    columns: [
      { name: "id", kind: "bigint" },
      { name: "target_type", kind: "text" },
      { name: "target_id", kind: "text" },
      { name: "author_user_id", kind: "text" },
      { name: "author_name", kind: "text" },
      { name: "body", kind: "text" },
      { name: "created_at", kind: "ts" },
    ],
  },
];

const TRIGGERED_PUBLIC_TABLES = [
  "gizlets",
  "releases",
  "packages",
  "comments",
  "likes",
  "ratings",
  "marks",
  "misses",
  "deleted_gizlets",
  "blog_posts",
] as const;

const IDENTITY_TABLES = [
  "public.blog_posts",
  "public.comments",
  "public.takedowns",
  "public.fame_events",
  "dashboard.audit_logs",
  "dashboard.operator_notes",
] as const;

const SAMPLE_TABLES = [
  "public.gizlets",
  "public.releases",
  "public.blog_posts",
  "public.fame_records",
  "dashboard.audit_logs",
] as const;

function fqName(spec: TableSpec): string {
  return `${spec.schema}.${spec.table}`;
}

function parseArgs(argv: string[]): {
  gizletSql: string;
  dashboardSql: string;
  dryRun: boolean;
  truncate: boolean;
} {
  let gizletSql = "";
  let dashboardSql = "";
  let dryRun = false;
  let truncate = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--truncate") {
      truncate = true;
    } else if (arg === "--gizlet-sql") {
      gizletSql = argv[++i] ?? "";
    } else if (arg.startsWith("--gizlet-sql=")) {
      gizletSql = arg.slice("--gizlet-sql=".length);
    } else if (arg === "--dashboard-sql") {
      dashboardSql = argv[++i] ?? "";
    } else if (arg.startsWith("--dashboard-sql=")) {
      dashboardSql = arg.slice("--dashboard-sql=".length);
    } else if (arg === "--help" || arg === "-h") {
      console.error(
        "Usage: node scripts/migrate-d1-to-neon.ts --gizlet-sql <path> --dashboard-sql <path> [--dry-run] [--truncate]",
      );
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }

  if (!gizletSql || !dashboardSql) {
    console.error("Both --gizlet-sql <path> and --dashboard-sql <path> are required.");
    process.exit(2);
  }
  return { gizletSql, dashboardSql, dryRun, truncate };
}

/**
 * Splits a SQLite dump into top-level SQL statements safely (aware of string literals,
 * double-quoted identifiers, comments, and CREATE TRIGGER ... BEGIN ... END blocks).
 */
function splitSqliteStatements(sql: string): string[] {
  const statements: string[] = [];
  const n = sql.length;
  let start = 0;
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;
  let inTriggerBody = false;

  while (i < n) {
    const ch = sql[i]!;
    const next = i + 1 < n ? sql[i + 1] : "";

    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      i++;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i += 2;
      } else {
        i++;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'") {
        if (next === "'") {
          i += 2;
        } else {
          inSingle = false;
          i++;
        }
      } else {
        i++;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '"') {
        if (next === '"') {
          i += 2;
        } else {
          inDouble = false;
          i++;
        }
      } else {
        i++;
      }
      continue;
    }

    if (ch === "-" && next === "-") {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      i++;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      i++;
      continue;
    }

    if (!inTriggerBody && ch === ";") {
      const stmt = sql.slice(start, i + 1).trim();
      if (stmt.length > 0) statements.push(stmt);
      start = i + 1;
      i++;
      continue;
    }

    // Detect CREATE TRIGGER ... BEGIN ... END;
    if (
      !inTriggerBody &&
      (ch === "B" || ch === "b") &&
      /^BEGIN(?=\s|$)/i.test(sql.slice(i, i + 6)) &&
      (i === 0 || !/[A-Za-z0-9_]/.test(sql[i - 1]!))
    ) {
      const prefix = sql.slice(start, i).trimStart();
      if (/^CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(prefix)) {
        inTriggerBody = true;
        i += 5;
        continue;
      }
    }

    if (
      inTriggerBody &&
      (ch === "E" || ch === "e") &&
      /^END\s*;/i.test(sql.slice(i, i + 16)) &&
      (i === 0 || !/[A-Za-z0-9_]/.test(sql[i - 1]!))
    ) {
      const m = /^END\s*;/i.exec(sql.slice(i, i + 16))!;
      const endPos = i + m[0].length;
      const stmt = sql.slice(start, endPos).trim();
      if (stmt.length > 0) statements.push(stmt);
      inTriggerBody = false;
      start = endPos;
      i = endPos;
      continue;
    }

    i++;
  }

  const tail = sql.slice(start).trim();
  if (tail.length > 0) statements.push(tail);
  return statements;
}

function shouldSkipSqliteStatement(stmt: string): boolean {
  // Strip leading comments when classifying the statement.
  const head = stmt.replace(/^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)+/, "");
  if (!head) return true;
  if (/^PRAGMA\b/i.test(head)) return true;
  if (/^BEGIN\b|^COMMIT\b/i.test(head)) return true;
  if (/^DELETE\s+FROM\s+"?sqlite_sequence"?/i.test(head)) return true;
  if (/^INSERT\s+INTO\s+"?sqlite_sequence"?/i.test(head)) return true;
  if (/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?d1_migrations"?/i.test(head)) return true;
  if (/^INSERT\s+INTO\s+"?d1_migrations"?/i.test(head)) return true;
  if (/^CREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(head)) return true;
  if (/^CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(head)) return true;
  return false;
}

async function loadD1DumpIntoSqlite(filePath: string): Promise<DatabaseSync> {
  const raw = await readFile(filePath, "utf8");
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = OFF;");
  const stmts = splitSqliteStatements(raw);
  db.exec("BEGIN;");
  try {
    for (const stmt of stmts) {
      if (shouldSkipSqliteStatement(stmt)) continue;
      db.exec(stmt);
    }
    db.exec("COMMIT;");
  } catch (err) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // ignore rollback error
    }
    db.close();
    throw new Error(`Failed to import SQLite dump ${filePath}: ${err instanceof Error ? err.message : String(err)}`);
  }
  return db;
}

function sqliteHasTable(db: DatabaseSync, table: string): boolean {
  const row = db
    .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table) as { ok?: number } | undefined;
  return row?.ok === 1;
}

function readSqliteRows(db: DatabaseSync, table: string): Record<string, unknown>[] {
  if (!sqliteHasTable(db, table)) return [];
  return db.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[];
}

function toIsoTimestamp(v: unknown, ctx: string): string {
  if (v === null || v === undefined) {
    throw new Error(`Unexpected NULL timestamp for ${ctx}`);
  }
  const n = Number(v);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid timestamp value (${String(v)}) for ${ctx}`);
  }
  return new Date(n).toISOString();
}

function toIsoTimestampNullable(v: unknown, zeroAsNull: boolean, ctx: string): string | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid nullable timestamp value (${String(v)}) for ${ctx}`);
  }
  if (zeroAsNull && n === 0) return null;
  return new Date(n).toISOString();
}

function toStringArray(v: unknown): string[] {
  if (v === null || v === undefined || v === "") return [];
  if (Array.isArray(v)) return v.map((x) => String(x));
  if (typeof v === "string") {
    try {
      const parsed: unknown = JSON.parse(v);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x));
    } catch {
      return [];
    }
  }
  return [];
}

function toStringArrayNullable(v: unknown): string[] | null {
  if (v === null || v === undefined) return null;
  return toStringArray(v);
}

function toJsonbString(v: unknown, fallback: string, ctx: string): string {
  if (v === null || v === undefined || v === "") return fallback;
  if (typeof v === "string") {
    try {
      const parsed: unknown = JSON.parse(v);
      return JSON.stringify(parsed);
    } catch (err) {
      throw new Error(`Invalid JSON in ${ctx}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return JSON.stringify(v);
}

function toJsonbStringNullable(v: unknown, ctx: string): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") {
    const trimmed = v.trim();
    if (!trimmed) return null;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return JSON.stringify(parsed);
    } catch (err) {
      throw new Error(`Invalid nullable JSON in ${ctx}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return JSON.stringify(v);
}

function convertValue(val: unknown, col: ColDef, table: string): unknown {
  const ctx = `${table}.${col.name}`;
  switch (col.kind) {
    case "text":
      if (val === null || val === undefined) return "";
      return String(val);
    case "text_null":
      return val === null || val === undefined ? null : String(val);
    case "int":
      if (val === null || val === undefined) return 0;
      return Math.trunc(Number(val));
    case "int_null":
      return val === null || val === undefined ? null : Math.trunc(Number(val));
    case "bigint":
      if (val === null || val === undefined) return 0;
      return typeof val === "bigint" ? Number(val) : Math.trunc(Number(val));
    case "bigint_null":
      if (val === null || val === undefined) return null;
      return typeof val === "bigint" ? Number(val) : Math.trunc(Number(val));
    case "bool":
      return Boolean(Number(val));
    case "bool_null":
      return val === null || val === undefined ? null : Boolean(Number(val));
    case "ts":
      return toIsoTimestamp(val, ctx);
    case "ts_null":
      return toIsoTimestampNullable(val, false, ctx);
    case "ts_zero_null":
      return toIsoTimestampNullable(val, true, ctx);
    case "text_array":
      return toStringArray(val);
    case "text_array_null":
      return toStringArrayNullable(val);
    case "jsonb":
      return toJsonbString(val, "{}", ctx);
    case "jsonb_obj":
      return toJsonbString(val, "{}", ctx);
    case "jsonb_arr":
      return toJsonbString(val, "[]", ctx);
    case "jsonb_null":
      return toJsonbStringNullable(val, ctx);
  }
}

function convertRow(raw: Record<string, unknown>, spec: TableSpec): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const col of spec.columns) {
    out[col.name] = convertValue(raw[col.name], col, fqName(spec));
  }
  return out;
}

function recordDrop(report: TableReport, reason: string): void {
  report.droppedRows++;
  report.droppedByReason[reason] = (report.droppedByReason[reason] ?? 0) + 1;
}

function sortCommentsParentFirst(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const byId = new Map<number, Record<string, unknown>>();
  for (const r of rows) byId.set(Number(r.id), r);

  const visited = new Set<number>();
  const visiting = new Set<number>();
  const result: Record<string, unknown>[] = [];

  const visit = (id: number): void => {
    if (visited.has(id)) return;
    const row = byId.get(id);
    if (!row) return;
    if (visiting.has(id)) {
      // Break any impossible cycle safely
      row.parent_id = null;
      return;
    }
    visiting.add(id);
    const parentId = row.parent_id as number | null;
    if (parentId !== null && byId.has(parentId)) {
      visit(parentId);
    }
    visiting.delete(id);
    visited.add(id);
    result.push(row);
  };

  const sortedIds = [...byId.keys()].sort((a, b) => a - b);
  for (const id of sortedIds) visit(id);
  return result;
}

interface PreparedMigrationData {
  rowsByTable: Map<string, Record<string, unknown>[]>;
  reports: Map<string, TableReport>;
  recalcLikesRepos: Set<string>;
  recalcCommentsRepos: Set<string>;
  recalcRatingsRepos: Set<string>;
  recalcBlogHelpfulPostIds: Set<number>;
}

function prepareAndReconcile(
  gizletDb: DatabaseSync,
  dashboardDb: DatabaseSync,
  userSet: Set<string>,
): PreparedMigrationData {
  const rowsByTable = new Map<string, Record<string, unknown>[]>();
  const reports = new Map<string, TableReport>();

  const recalcLikesRepos = new Set<string>();
  const recalcCommentsRepos = new Set<string>();
  const recalcRatingsRepos = new Set<string>();
  const recalcBlogHelpfulPostIds = new Set<number>();

  // Parent key sets built incrementally in topological order
  const deletedGizletSet = new Set<string>();
  const gizletSet = new Set<string>();
  const releaseKeySet = new Set<string>();
  const hostedBuildKeySet = new Set<string>();
  const hostedBlobKeySet = new Set<string>();
  const seasonSet = new Set<number>();
  const fameEventIdSet = new Set<number>();
  const blogPostIdSet = new Set<number>();

  const relKey = (repo: string, tag: string) => `${repo}\0${tag}`;
  const buildKey = (repo: string, build: number) => `${repo}\0${build}`;
  const blobKey = (repo: string, sha256: string) => `${repo}\0${sha256}`;

  for (const spec of TABLE_SPECS) {
    const name = fqName(spec);
    const sourceDb = spec.sourceDb === "gizlet" ? gizletDb : dashboardDb;
    const rawRows = readSqliteRows(sourceDb, spec.table);

    const report: TableReport = {
      table: name,
      sourceRows: rawRows.length,
      droppedRows: 0,
      droppedByReason: {},
      nullifiedUserId: 0,
      nullifiedParentId: 0,
      validRows: 0,
    };
    reports.set(name, report);

    const out: Record<string, unknown>[] = [];

    if (name === "public.deleted_gizlets") {
      for (const raw of rawRows) {
        const row = convertRow(raw, spec);
        deletedGizletSet.add(row.repo as string);
        out.push(row);
      }
    } else if (name === "public.gizlets") {
      for (const raw of rawRows) {
        const repo = String(raw.repo ?? "");
        if (deletedGizletSet.has(repo)) {
          recordDrop(report, "deleted_gizlet");
          continue;
        }
        const row = convertRow(raw, spec);
        gizletSet.add(repo);
        out.push(row);
      }
    } else if (name === "public.releases") {
      for (const raw of rawRows) {
        const repo = String(raw.repo ?? "");
        if (deletedGizletSet.has(repo)) {
          recordDrop(report, "deleted_gizlet");
          continue;
        }
        if (!gizletSet.has(repo)) {
          recordDrop(report, "missing_gizlet");
          continue;
        }
        const row = convertRow(raw, spec);
        releaseKeySet.add(relKey(repo, row.tag as string));
        out.push(row);
      }
    } else if (
      name === "public.packages" ||
      name === "public.release_assets" ||
      name === "public.package_lineage"
    ) {
      for (const raw of rawRows) {
        const repo = String(raw.repo ?? "");
        const tag = String(raw.tag ?? "");
        if (deletedGizletSet.has(repo)) {
          recordDrop(report, "deleted_gizlet");
          continue;
        }
        if (!releaseKeySet.has(relKey(repo, tag))) {
          recordDrop(report, "missing_release");
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else if (name === "public.misses") {
      for (const raw of rawRows) {
        const repo = String(raw.repo ?? "");
        if (deletedGizletSet.has(repo)) {
          recordDrop(report, "deleted_gizlet");
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else if (name === "public.hosted_gizlets") {
      for (const raw of rawRows) {
        const row = convertRow(raw, spec);
        const ownerUserId = row.owner_user_id as string | null;
        if (ownerUserId !== null && (ownerUserId === "" || !userSet.has(ownerUserId))) {
          row.owner_user_id = null;
          report.nullifiedUserId++;
        }
        out.push(row);
      }
    } else if (name === "public.hosted_builds") {
      for (const raw of rawRows) {
        const row = convertRow(raw, spec);
        hostedBuildKeySet.add(buildKey(row.repo as string, row.build as number));
        out.push(row);
      }
    } else if (name === "public.hosted_build_files") {
      for (const raw of rawRows) {
        const repo = String(raw.repo ?? "");
        const build = Math.trunc(Number(raw.build));
        if (!hostedBuildKeySet.has(buildKey(repo, build))) {
          recordDrop(report, "missing_hosted_build");
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else if (name === "public.hosted_blobs") {
      for (const raw of rawRows) {
        const row = convertRow(raw, spec);
        hostedBlobKeySet.add(blobKey(row.repo as string, row.sha256 as string));
        out.push(row);
      }
    } else if (name === "public.hosted_blob_parts") {
      for (const raw of rawRows) {
        const repo = String(raw.repo ?? "");
        const sha256 = String(raw.sha256 ?? "");
        if (!hostedBlobKeySet.has(blobKey(repo, sha256))) {
          recordDrop(report, "missing_hosted_blob");
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else if (name === "public.ratings") {
      for (const raw of rawRows) {
        const repo = String(raw.repo ?? "");
        const userId = String(raw.user_id ?? "");
        if (deletedGizletSet.has(repo)) {
          recordDrop(report, "deleted_gizlet");
          continue;
        }
        if (!gizletSet.has(repo)) {
          recordDrop(report, "missing_gizlet");
          continue;
        }
        if (!userSet.has(userId)) {
          recordDrop(report, "missing_user");
          recalcRatingsRepos.add(repo);
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else if (name === "public.likes") {
      for (const raw of rawRows) {
        const repo = String(raw.repo ?? "");
        const userId = String(raw.user_id ?? "");
        if (deletedGizletSet.has(repo)) {
          recordDrop(report, "deleted_gizlet");
          continue;
        }
        if (!gizletSet.has(repo)) {
          recordDrop(report, "missing_gizlet");
          continue;
        }
        if (!userSet.has(userId)) {
          recordDrop(report, "missing_user");
          recalcLikesRepos.add(repo);
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else if (name === "public.comments") {
      const prelim: Record<string, unknown>[] = [];
      const survivingIds = new Set<number>();
      for (const raw of rawRows) {
        const repo = String(raw.repo ?? "");
        if (deletedGizletSet.has(repo)) {
          recordDrop(report, "deleted_gizlet");
          continue;
        }
        if (!gizletSet.has(repo)) {
          recordDrop(report, "missing_gizlet");
          continue;
        }
        const row = convertRow(raw, spec);
        const userId = row.user_id as string | null;
        if (userId !== null && (userId === "" || !userSet.has(userId))) {
          row.user_id = null;
          report.nullifiedUserId++;
        }
        survivingIds.add(Number(row.id));
        prelim.push(row);
      }
      for (const row of prelim) {
        const parentId = row.parent_id as number | null;
        if (parentId !== null && (!survivingIds.has(parentId) || parentId === Number(row.id))) {
          row.parent_id = null;
          report.nullifiedParentId++;
        }
      }
      const ordered = sortCommentsParentFirst(prelim);
      for (const row of ordered) out.push(row);
    } else if (name === "public.wants" || name === "public.input_mappings") {
      for (const raw of rawRows) {
        const userId = String(raw.user_id ?? "");
        if (!userSet.has(userId)) {
          recordDrop(report, "missing_user");
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else if (name === "public.developers") {
      // Deduplicate case-insensitive lower(login) collisions keeping newest checked_at
      const byLower = new Map<string, { rawCheckedAt: number; row: Record<string, unknown> }>();
      for (const raw of rawRows) {
        const row = convertRow(raw, spec);
        const login = row.login as string;
        const lower = login.toLowerCase();
        const checkedAt = Number(raw.checked_at ?? 0);
        const existing = byLower.get(lower);
        if (!existing) {
          byLower.set(lower, { rawCheckedAt: checkedAt, row });
        } else {
          recordDrop(report, "duplicate_lower_login");
          const existingLogin = existing.row.login as string;
          if (checkedAt > existing.rawCheckedAt || (checkedAt === existing.rawCheckedAt && login < existingLogin)) {
            byLower.set(lower, { rawCheckedAt: checkedAt, row });
          }
        }
      }
      for (const entry of byLower.values()) out.push(entry.row);
    } else if (name === "public.links") {
      for (const raw of rawRows) {
        const row = convertRow(raw, spec);
        const userId = row.user_id as string | null;
        if (userId !== null && (userId === "" || !userSet.has(userId))) {
          row.user_id = null;
          report.nullifiedUserId++;
        }
        out.push(row);
      }
    } else if (name === "public.seasons") {
      for (const raw of rawRows) {
        const row = convertRow(raw, spec);
        seasonSet.add(Number(row.number));
        out.push(row);
      }
    } else if (name === "public.fame_events") {
      for (const raw of rawRows) {
        const row = convertRow(raw, spec);
        const userId = row.user_id as string | null;
        if (userId !== null && (userId === "" || !userSet.has(userId))) {
          row.user_id = null;
          report.nullifiedUserId++;
        }
        fameEventIdSet.add(Number(row.id));
        out.push(row);
      }
    } else if (name === "public.fame_verdicts") {
      for (const raw of rawRows) {
        const eventId = Math.trunc(Number(raw.event_id));
        if (!fameEventIdSet.has(eventId)) {
          recordDrop(report, "missing_fame_event");
          continue;
        }
        const row = convertRow(raw, spec);
        const userId = row.user_id as string | null;
        if (userId !== null && (userId === "" || !userSet.has(userId))) {
          row.user_id = null;
          report.nullifiedUserId++;
        }
        out.push(row);
      }
    } else if (name === "public.fame_records") {
      for (const raw of rawRows) {
        const season = Math.trunc(Number(raw.season));
        if (!seasonSet.has(season)) {
          recordDrop(report, "missing_season");
          continue;
        }
        const row = convertRow(raw, spec);
        const userId = row.user_id as string | null;
        if (userId !== null && (userId === "" || !userSet.has(userId))) {
          row.user_id = null;
          report.nullifiedUserId++;
        }
        out.push(row);
      }
    } else if (name === "public.fame_season_gizlets") {
      for (const raw of rawRows) {
        const season = Math.trunc(Number(raw.season));
        if (!seasonSet.has(season)) {
          recordDrop(report, "missing_season");
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else if (name === "public.fame_season_users" || name === "public.fame_cards") {
      for (const raw of rawRows) {
        const season = Math.trunc(Number(raw.season));
        const userId = String(raw.user_id ?? "");
        if (!seasonSet.has(season)) {
          recordDrop(report, "missing_season");
          continue;
        }
        if (!userSet.has(userId)) {
          recordDrop(report, "missing_user");
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else if (
      name === "public.fame_devices" ||
      name === "public.fame_authors" ||
      name === "public.fame_avatars"
    ) {
      for (const raw of rawRows) {
        const userId = String(raw.user_id ?? "");
        if (!userSet.has(userId)) {
          recordDrop(report, "missing_user");
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else if (name === "public.blog_posts") {
      for (const raw of rawRows) {
        const row = convertRow(raw, spec);
        blogPostIdSet.add(Number(row.id));
        out.push(row);
      }
    } else if (name === "public.blog_translations" || name === "public.blog_featured") {
      for (const raw of rawRows) {
        const postId = Math.trunc(Number(raw.post_id));
        if (!blogPostIdSet.has(postId)) {
          recordDrop(report, "missing_blog_post");
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else if (name === "public.blog_helpful") {
      for (const raw of rawRows) {
        const postId = Math.trunc(Number(raw.post_id));
        const userId = String(raw.user_id ?? "");
        if (!blogPostIdSet.has(postId)) {
          recordDrop(report, "missing_blog_post");
          continue;
        }
        if (!userSet.has(userId)) {
          recordDrop(report, "missing_user");
          recalcBlogHelpfulPostIds.add(postId);
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else if (name === "public.marks") {
      for (const raw of rawRows) {
        const repo = String(raw.repo ?? "");
        if (deletedGizletSet.has(repo)) {
          recordDrop(report, "deleted_gizlet");
          continue;
        }
        if (!gizletSet.has(repo)) {
          recordDrop(report, "missing_gizlet");
          continue;
        }
        out.push(convertRow(raw, spec));
      }
    } else {
      for (const raw of rawRows) {
        out.push(convertRow(raw, spec));
      }
    }

    report.validRows = out.length;
    rowsByTable.set(name, out);
  }

  return {
    rowsByTable,
    reports,
    recalcLikesRepos,
    recalcCommentsRepos,
    recalcRatingsRepos,
    recalcBlogHelpfulPostIds,
  };
}

async function checkTargetTablesExist(pool: pg.Pool): Promise<void> {
  const required = [
    'public."user"',
    "public.download_counters",
    "public.system_state",
    ...TABLE_SPECS.map((s) => `${s.schema}."${s.table}"`),
  ];
  const res = await pool.query<{ name: string; reg: string | null }>(
    `SELECT x.name, to_regclass(x.name)::text AS reg FROM unnest($1::text[]) AS x(name)`,
    [required],
  );
  const missing = res.rows.filter((r) => r.reg === null).map((r) => r.name);
  if (missing.length > 0) {
    throw new Error(`Missing required Postgres target tables: ${missing.join(", ")}`);
  }
}

async function batchInsertTable(
  client: pg.PoolClient,
  spec: TableSpec,
  rows: Record<string, unknown>[],
): Promise<void> {
  if (rows.length === 0) return;

  const colCount = spec.columns.length;
  // Cap at 1000 rows or 60,000 bind params (PG wire protocol limit is 65,535)
  const batchSize = Math.max(1, Math.min(1000, Math.floor(60000 / colCount)));
  const colList = spec.columns.map((c) => `"${c.name}"`).join(", ");
  const target = `${spec.schema}."${spec.table}"`;

  const conflictClause = spec.upsertOnConflict
    ? `ON CONFLICT (${spec.pk.map((k) => `"${k}"`).join(", ")}) DO UPDATE SET ${spec.columns
        .filter((c) => !spec.pk.includes(c.name))
        .map((c) => `"${c.name}" = EXCLUDED."${c.name}"`)
        .join(", ")}`
    : "ON CONFLICT DO NOTHING";

  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const chunk = rows.slice(offset, offset + batchSize);
    const values: unknown[] = [];
    const tuples: string[] = [];
    let paramIdx = 1;

    for (const row of chunk) {
      const placeholders: string[] = [];
      for (const col of spec.columns) {
        values.push(row[col.name]);
        placeholders.push(`$${paramIdx++}::${PG_CAST[col.kind]}`);
      }
      tuples.push(`(${placeholders.join(", ")})`);
    }

    const sql = `INSERT INTO ${target} (${colList}) VALUES ${tuples.join(", ")} ${conflictClause}`;
    await client.query(sql, values);
  }
}

/** Recursively canonicalizes JSON values (sorted object keys) for deterministic parity hashing. */
function canonicalizeJson(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(canonicalizeJson);
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      out[key] = canonicalizeJson(obj[key]);
    }
    return out;
  }
  return value;
}

function normalizeFieldForParity(val: unknown, col: ColDef): unknown {
  if (val === null || val === undefined) return null;
  switch (col.kind) {
    case "text":
    case "text_null":
      return String(val);
    case "int":
    case "int_null":
    case "bigint":
    case "bigint_null":
      return Number(val);
    case "bool":
    case "bool_null":
      return Boolean(val);
    case "ts":
    case "ts_null":
    case "ts_zero_null": {
      const ms = val instanceof Date ? val.getTime() : Date.parse(String(val));
      return Number.isFinite(ms) ? ms : String(val);
    }
    case "text_array":
    case "text_array_null":
      return Array.isArray(val) ? val.map((x) => String(x)) : [];
    case "jsonb":
    case "jsonb_obj":
    case "jsonb_arr":
    case "jsonb_null": {
      const parsed = typeof val === "string" ? JSON.parse(val) : val;
      return canonicalizeJson(parsed);
    }
  }
}

function hashNormalizedRow(
  row: Record<string, unknown>,
  spec: TableSpec,
  skipCols: Set<string>,
): string {
  const normalized: Record<string, unknown> = {};
  for (const col of spec.columns) {
    if (skipCols.has(col.name)) continue;
    normalized[col.name] = normalizeFieldForParity(row[col.name], col);
  }
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

function pickDeterministicSample<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  const out: T[] = [];
  const step = items.length / limit;
  for (let i = 0; i < limit; i++) {
    out.push(items[Math.floor(i * step)]!);
  }
  return out;
}

async function verifyParity(
  pool: pg.Pool,
  prepared: PreparedMigrationData,
): Promise<ParityReport> {
  const tableCountMismatches: Array<{ table: string; expected: number; actual: number }> = [];

  // Fetch all 43 target row counts in a single round-trip
  const countUnionSql = TABLE_SPECS.map(
    (s) => `SELECT '${fqName(s)}' AS tbl, COUNT(*)::text AS c FROM ${s.schema}."${s.table}"`,
  ).join(" UNION ALL ");
  const countRes = await pool.query<{ tbl: string; c: string }>(countUnionSql);
  const actualCountByTable = new Map(countRes.rows.map((r) => [r.tbl, Number(r.c)]));

  for (const spec of TABLE_SPECS) {
    const name = fqName(spec);
    const expected = prepared.rowsByTable.get(name)!.length;
    const actual = actualCountByTable.get(name) ?? -1;
    prepared.reports.get(name)!.targetRows = actual;
    if (actual !== expected) {
      tableCountMismatches.push({ table: name, expected, actual });
    }
  }

  // Core aggregate parity checks
  const gizletRows = prepared.rowsByTable.get("public.gizlets")!;
  const expectedDownloads = gizletRows.reduce((acc, r) => acc + Number(r.downloads ?? 0), 0);
  const expectedFlame = gizletRows.reduce((acc, r) => acc + Number(r.flame ?? 0), 0);
  const expectedVis: Record<string, number> = {};
  for (const r of gizletRows) {
    const v = String(r.visibility);
    expectedVis[v] = (expectedVis[v] ?? 0) + 1;
  }

  const aggRes = await pool.query<{ dl: string; fl: string }>(
    `SELECT COALESCE(SUM(downloads), 0)::text AS dl, COALESCE(SUM(flame), 0)::text AS fl FROM public.gizlets`,
  );
  const actualDownloads = Number(aggRes.rows[0]!.dl);
  const actualFlame = Number(aggRes.rows[0]!.fl);

  const visRes = await pool.query<{ visibility: string; c: string }>(
    `SELECT visibility, COUNT(*)::text AS c FROM public.gizlets GROUP BY visibility ORDER BY visibility`,
  );
  const actualVis: Record<string, number> = {};
  for (const r of visRes.rows) actualVis[r.visibility] = Number(r.c);

  const visOk =
    Object.keys(expectedVis).length === Object.keys(actualVis).length &&
    Object.keys(expectedVis).every((k) => expectedVis[k] === actualVis[k]);

  // Published blog slugs
  const expectedPubSlugs = prepared.rowsByTable
    .get("public.blog_posts")!
    .map((r) => r.published_slug as string | null)
    .filter((s): s is string => s !== null)
    .sort();
  const actualPubSlugsRes = await pool.query<{ published_slug: string }>(
    `SELECT published_slug FROM public.blog_posts WHERE published_slug IS NOT NULL ORDER BY published_slug`,
  );
  const actualPubSlugs = actualPubSlugsRes.rows.map((r) => r.published_slug);
  const pubSlugDiff = [
    ...expectedPubSlugs.filter((s) => !actualPubSlugs.includes(s)).map((s) => `missing:${s}`),
    ...actualPubSlugs.filter((s) => !expectedPubSlugs.includes(s)).map((s) => `extra:${s}`),
  ];
  const pubSlugsOk = pubSlugDiff.length === 0 && expectedPubSlugs.length === actualPubSlugs.length;

  // hosted_gizlets.repository_id set
  const expectedHostedIds = prepared.rowsByTable
    .get("public.hosted_gizlets")!
    .map((r) => Number(r.repository_id))
    .sort((a, b) => a - b);
  const actualHostedRes = await pool.query<{ repository_id: string }>(
    `SELECT repository_id::text AS repository_id FROM public.hosted_gizlets ORDER BY repository_id`,
  );
  const actualHostedIds = actualHostedRes.rows.map((r) => Number(r.repository_id));
  const hostedSetExp = new Set(expectedHostedIds);
  const hostedSetAct = new Set(actualHostedIds);
  const hostedDiff = [
    ...expectedHostedIds.filter((id) => !hostedSetAct.has(id)).map((id) => `missing:${id}`),
    ...actualHostedIds.filter((id) => !hostedSetExp.has(id)).map((id) => `extra:${id}`),
  ];
  const hostedIdsOk = hostedDiff.length === 0 && expectedHostedIds.length === actualHostedIds.length;

  // dashboard.audit_logs count & max(id)
  const auditRows = prepared.rowsByTable.get("dashboard.audit_logs")!;
  const expectedAuditCount = auditRows.length;
  const expectedAuditMaxId =
    auditRows.length > 0 ? Math.max(...auditRows.map((r) => Number(r.id))) : null;
  const auditRes = await pool.query<{ c: string; max_id: string | null }>(
    `SELECT COUNT(*)::text AS c, MAX(id)::text AS max_id FROM dashboard.audit_logs`,
  );
  const actualAuditCount = Number(auditRes.rows[0]!.c);
  const actualAuditMaxId = auditRes.rows[0]!.max_id !== null ? Number(auditRes.rows[0]!.max_id) : null;
  const auditOk = expectedAuditCount === actualAuditCount && expectedAuditMaxId === actualAuditMaxId;

  // Sample up to 100 rows total across 5 key tables (up to 20 per table, redistributing spare budget)
  const specByName = new Map(TABLE_SPECS.map((s) => [fqName(s), s]));
  const sampleResults: SampleCheckResult[] = [];
  let remainingBudget = 100;
  const samplePlan = SAMPLE_TABLES.map((name) => ({
    name,
    available: prepared.rowsByTable.get(name)!.length,
    quota: 0,
  }));
  // Fair allocation up to 100 rows total
  for (let round = 0; round < 3 && remainingBudget > 0; round++) {
    const hungry = samplePlan.filter((p) => p.quota < p.available);
    if (hungry.length === 0) break;
    const share = Math.max(1, Math.floor(remainingBudget / hungry.length));
    for (const p of hungry) {
      if (remainingBudget <= 0) break;
      const take = Math.min(share, p.available - p.quota, remainingBudget);
      p.quota += take;
      remainingBudget -= take;
    }
  }

  for (const item of samplePlan) {
    const spec = specByName.get(item.name)!;
    const allSrc = prepared.rowsByTable.get(item.name)!;
    const sampled = pickDeterministicSample(allSrc, item.quota);
    const mismatches: Array<{ pk: string; reason: string }> = [];
    let matched = 0;

    if (sampled.length === 0) {
      sampleResults.push({ table: item.name, sampled: 0, matched: 0, mismatches });
      continue;
    }

    const colSelect = spec.columns.map((c) => `"${c.name}"`).join(", ");
    const colKindMap = new Map(spec.columns.map((c) => [c.name, c.kind]));
    const rowKey = (r: Record<string, unknown>) =>
      spec.pk.map((k) => String(normalizeFieldForParity(r[k], { name: k, kind: colKindMap.get(k)! }))).join("\0");

    // Fetch all sampled rows for this table in one round-trip
    let pgRows: Record<string, unknown>[];
    if (spec.pk.length === 1) {
      const pkCol = spec.pk[0]!;
      const pkCast = PG_CAST[colKindMap.get(pkCol)!];
      const pkVals = sampled.map((r) => r[pkCol]);
      const pgRes = await pool.query<Record<string, unknown>>(
        `SELECT ${colSelect} FROM ${spec.schema}."${spec.table}" WHERE "${pkCol}" = ANY($1::${pkCast}[])`,
        [pkVals],
      );
      pgRows = pgRes.rows;
    } else {
      const params: unknown[] = [];
      const tuples: string[] = [];
      let pIdx = 1;
      for (const r of sampled) {
        const parts: string[] = [];
        for (const pkCol of spec.pk) {
          params.push(r[pkCol]);
          parts.push(`$${pIdx++}::${PG_CAST[colKindMap.get(pkCol)!]}`);
        }
        tuples.push(`(${parts.join(", ")})`);
      }
      const pkTupleCols = spec.pk.map((k) => `"${k}"`).join(", ");
      const pgRes = await pool.query<Record<string, unknown>>(
        `SELECT ${colSelect} FROM ${spec.schema}."${spec.table}" WHERE (${pkTupleCols}) IN (${tuples.join(", ")})`,
        params,
      );
      pgRows = pgRes.rows;
    }

    const pgByKey = new Map<string, Record<string, unknown>>();
    for (const pgRow of pgRows) pgByKey.set(rowKey(pgRow), pgRow);

    for (const srcRow of sampled) {
      const pkLabel = spec.pk.map((k) => `${k}=${String(srcRow[k])}`).join(",");
      const pgRow = pgByKey.get(rowKey(srcRow));
      if (!pgRow) {
        mismatches.push({ pk: pkLabel, reason: "row missing in target" });
        continue;
      }

      const skipCols = new Set<string>();
      if (item.name === "public.gizlets") {
        const repo = String(srcRow.repo);
        if (prepared.recalcLikesRepos.has(repo)) skipCols.add("like_count");
        if (prepared.recalcCommentsRepos.has(repo)) skipCols.add("comment_count");
        if (prepared.recalcRatingsRepos.has(repo)) {
          skipCols.add("rating_count");
          skipCols.add("rating_sum");
          skipCols.add("score");
        }
      } else if (item.name === "public.blog_posts") {
        if (prepared.recalcBlogHelpfulPostIds.has(Number(srcRow.id))) {
          skipCols.add("helpful_count");
        }
      }

      const srcHash = hashNormalizedRow(srcRow, spec, skipCols);
      const pgHash = hashNormalizedRow(pgRow, spec, skipCols);
      if (srcHash !== pgHash) {
        const diffCols: string[] = [];
        for (const col of spec.columns) {
          if (skipCols.has(col.name)) continue;
          const a = JSON.stringify(normalizeFieldForParity(srcRow[col.name], col));
          const b = JSON.stringify(normalizeFieldForParity(pgRow[col.name], col));
          if (a !== b) diffCols.push(col.name);
        }
        mismatches.push({ pk: pkLabel, reason: `hash mismatch on columns: ${diffCols.join(", ")}` });
      } else {
        matched++;
      }
    }

    sampleResults.push({
      table: item.name,
      sampled: sampled.length,
      matched,
      mismatches,
    });
  }

  const samplesOk = sampleResults.every((s) => s.mismatches.length === 0);
  const passed =
    tableCountMismatches.length === 0 &&
    expectedDownloads === actualDownloads &&
    expectedFlame === actualFlame &&
    visOk &&
    pubSlugsOk &&
    hostedIdsOk &&
    auditOk &&
    samplesOk;

  return {
    passed,
    tableCountMismatches,
    aggregates: {
      gizletsDownloads: {
        expected: expectedDownloads,
        actual: actualDownloads,
        ok: expectedDownloads === actualDownloads,
      },
      gizletsFlame: {
        expected: expectedFlame,
        actual: actualFlame,
        ok: expectedFlame === actualFlame,
      },
      gizletsVisibility: {
        expected: expectedVis,
        actual: actualVis,
        ok: visOk,
      },
      publishedBlogSlugs: {
        expectedCount: expectedPubSlugs.length,
        actualCount: actualPubSlugs.length,
        ok: pubSlugsOk,
        ...(pubSlugDiff.length > 0 ? { diff: pubSlugDiff } : {}),
      },
      hostedRepositoryIds: {
        expectedCount: expectedHostedIds.length,
        actualCount: actualHostedIds.length,
        ok: hostedIdsOk,
        ...(hostedDiff.length > 0 ? { diff: hostedDiff } : {}),
      },
      dashboardAuditLogs: {
        expectedCount: expectedAuditCount,
        actualCount: actualAuditCount,
        expectedMaxId: expectedAuditMaxId,
        actualMaxId: actualAuditMaxId,
        ok: auditOk,
      },
    },
    samples: sampleResults,
  };
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  const { gizletSql, dashboardSql, dryRun, truncate } = parseArgs(process.argv.slice(2));

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL environment variable is not set.");
    process.exit(2);
  }

  // 1. Load D1 SQLite snapshots into in-memory DatabaseSync instances
  const tLoadStart = Date.now();
  const gizletDb = await loadD1DumpIntoSqlite(gizletSql);
  const dashboardDb = await loadD1DumpIntoSqlite(dashboardSql);
  const sqliteLoadMs = Date.now() - tLoadStart;

  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  try {
    // 2. Verify target schema & load existing Better Auth user IDs
    await checkTargetTablesExist(pool);
    const usersRes = await pool.query<{ id: string }>('SELECT id FROM public."user"');
    const userSet = new Set(usersRes.rows.map((r) => r.id));

    // 3. Deterministic orphan reconciliation & type normalization
    const tPrepStart = Date.now();
    const prepared = prepareAndReconcile(gizletDb, dashboardDb, userSet);
    const reconcileMs = Date.now() - tPrepStart;

    const totalSourceRows = [...prepared.reports.values()].reduce((s, r) => s + r.sourceRows, 0);
    const totalDroppedRows = [...prepared.reports.values()].reduce((s, r) => s + r.droppedRows, 0);
    const totalNullifiedUserIds = [...prepared.reports.values()].reduce((s, r) => s + r.nullifiedUserId, 0);
    const totalNullifiedParentIds = [...prepared.reports.values()].reduce((s, r) => s + r.nullifiedParentId, 0);
    const totalValidRows = [...prepared.reports.values()].reduce((s, r) => s + r.validRows, 0);

    // 4. Dry-run exits without writing to Postgres
    if (dryRun) {
      const output = {
        mode: "dry-run",
        existingUsers: userSet.size,
        totals: {
          tables: TABLE_SPECS.length,
          sourceRows: totalSourceRows,
          droppedRows: totalDroppedRows,
          nullifiedUserIds: totalNullifiedUserIds,
          nullifiedParentIds: totalNullifiedParentIds,
          validRows: totalValidRows,
        },
        timingMs: {
          sqliteLoadMs,
          reconcileMs,
          totalMs: Date.now() - startedAt,
        },
        reconciliation: [...prepared.reports.values()],
      };
      console.log(JSON.stringify(output, null, 2));
      return;
    }

    // 5. Transactional bulk load into Neon Postgres
    const tWriteStart = Date.now();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      if (truncate) {
        // Explicit list of all 41 public business tables + download_counters + 2 dashboard tables.
        // Never touches Better Auth, Cloud, LAN, system_state, or _migrations tables.
        // Public tables use RESTART IDENTITY; dashboard tables (owned by gizlet_dashboard_migrator)
        // omit RESTART IDENTITY because ALTER SEQUENCE RESTART requires ownership, while setval()
        // below resets their sequences cleanly with granted UPDATE privilege.
        const publicTruncateTargets = [
          "public.download_counters",
          ...TABLE_SPECS.filter((s) => s.schema === "public").map((s) => `public."${s.table}"`),
        ].join(", ");
        const dashboardTruncateTargets = TABLE_SPECS.filter((s) => s.schema === "dashboard")
          .map((s) => `dashboard."${s.table}"`)
          .join(", ");
        await client.query(`TRUNCATE TABLE ${publicTruncateTargets} RESTART IDENTITY`);
        await client.query(`TRUNCATE TABLE ${dashboardTruncateTargets}`);
      } else {
        // Refuse silent conflict-skips when target business tables already contain seed/prior rows
        // (e.g. migration 0016 baseline blog posts & seasons). Require explicit --truncate to replace.
        const nonEmpty: string[] = [];
        for (const spec of TABLE_SPECS) {
          const r = await client.query<{ has_row: number }>(
            `SELECT 1 AS has_row FROM ${spec.schema}."${spec.table}" LIMIT 1`,
          );
          if (r.rows.length > 0) nonEmpty.push(`${spec.schema}.${spec.table}`);
        }
        if (nonEmpty.length > 0) {
          throw new Error(
            `Target tables are not empty (${nonEmpty.join(", ")}). Re-run with --truncate to replace existing/seeded rows atomically with the D1 snapshot.`,
          );
        }
      }

      // Disable user triggers on public tables during bulk import (single round-trip)
      await client.query(
        TRIGGERED_PUBLIC_TABLES.map((tbl) => `ALTER TABLE public."${tbl}" DISABLE TRIGGER USER`).join("; "),
      );

      // Insert all 43 tables in topological FK order
      for (const spec of TABLE_SPECS) {
        const rows = prepared.rowsByTable.get(fqName(spec))!;
        await batchInsertTable(client, spec, rows);
      }

      // Recalculate counters for any rows whose orphan children were dropped
      if (prepared.recalcLikesRepos.size > 0) {
        await client.query(
          `UPDATE public.gizlets g
              SET like_count = (SELECT COUNT(*)::integer FROM public.likes l WHERE l.repo = g.repo)
            WHERE g.repo = ANY($1::text[])`,
          [[...prepared.recalcLikesRepos]],
        );
      }
      if (prepared.recalcCommentsRepos.size > 0) {
        await client.query(
          `UPDATE public.gizlets g
              SET comment_count = (
                SELECT COUNT(*)::integer
                  FROM public.comments c
                 WHERE c.repo = g.repo AND c.deleted_at IS NULL
              )
            WHERE g.repo = ANY($1::text[])`,
          [[...prepared.recalcCommentsRepos]],
        );
      }
      if (prepared.recalcRatingsRepos.size > 0) {
        await client.query(
          `UPDATE public.gizlets g
              SET rating_count = x.n,
                  rating_sum   = x.s,
                  score        = CAST(round(LEAST(100.0, GREATEST(0.0,
                    50.0 * ((15.0 + x.s) / (5.0 + x.n) - 1.0) / 4.0
                    + 25.0 * LEAST(1.0, log(10.0, 1.0 + GREATEST(0, x.downloads)::numeric)::double precision / 4.0)
                    + 15.0 * (CASE WHEN x.ready_tag IS NULL THEN 0.0 WHEN x.warnings = 0 THEN 1.0 ELSE 0.5 END)
                    + 10.0 * x.scanned
                  ))) AS integer)
             FROM (
               SELECT
                 g2.repo,
                 g2.downloads,
                 (SELECT COUNT(*)::integer FROM public.ratings r WHERE r.repo = g2.repo) AS n,
                 (SELECT COALESCE(SUM(stars), 0)::integer FROM public.ratings r WHERE r.repo = g2.repo) AS s,
                 rel.tag AS ready_tag,
                 jsonb_array_length(COALESCE(rel.warnings, '[]'::jsonb)) AS warnings,
                 CASE WHEN rel.scan = 'clean' THEN 1 ELSE 0 END AS scanned
               FROM public.gizlets g2
               LEFT JOIN public.releases rel
                 ON rel.repo = g2.repo AND rel.tag = g2.latest_tag AND rel.status = 'ready'
               WHERE g2.repo = ANY($1::text[])
             ) x
            WHERE g.repo = x.repo`,
          [[...prepared.recalcRatingsRepos]],
        );
      }
      if (prepared.recalcBlogHelpfulPostIds.size > 0) {
        await client.query(
          `UPDATE public.blog_posts p
              SET helpful_count = (SELECT COUNT(*)::integer FROM public.blog_helpful h WHERE h.post_id = p.id)
            WHERE p.id = ANY($1::bigint[])`,
          [[...prepared.recalcBlogHelpfulPostIds]],
        );
      }

      // Sync IDENTITY sequences for all 6 identity tables (single round-trip)
      const seqExprs = IDENTITY_TABLES.map((tbl) => {
        const [schema, table] = tbl.split(".") as [string, string];
        return `setval(pg_get_serial_sequence('${tbl}', 'id'), COALESCE((SELECT MAX(id) FROM ${schema}."${table}"), 1), (SELECT COUNT(*) > 0 FROM ${schema}."${table}"))`;
      }).join(", ");
      await client.query(`SELECT ${seqExprs}`);

      // Set-based bulk backfill of all gizlets projection columns (while triggers are still disabled
      // to avoid redundant per-row trigger execution).
      await client.query(`
        WITH proj AS (
          SELECT
            g.repo,
            gizlet_build_search_text(
              g.repo, g.app_id, g.version, g.kind, g.category,
              g.name, g.names, g.description, g.descriptions, g.tags
            ) AS search_text,
            gizlet_rank_score(g.flame, g.created_at, g.updated_at, now()) AS rank_score,
            (
              g.visibility = 'listed' AND g.publish AND g.kind <> 'runtime'
              AND sr.tag IS NOT NULL
            ) AS discover_store,
            (
              g.visibility = 'listed' AND g.publish AND g.kind <> 'runtime'
              AND lr.tag IS NOT NULL
            ) AS discover_store_dev,
            (
              (g.visibility = 'listed' OR (g.visibility = 'published' AND NOT g.private))
              AND g.publish AND g.kind <> 'runtime'
              AND lr.tag IS NOT NULL
              AND (g.visibility = 'listed' OR lr.warnings = '[]'::jsonb)
            ) AS discover_web,
            (
              (g.visibility = 'listed' OR (g.visibility = 'published' AND NOT g.private))
              AND g.publish AND g.kind <> 'runtime'
              AND sr.tag IS NOT NULL
              AND (g.visibility = 'listed' OR sr.warnings = '[]'::jsonb)
            ) AS discover_web_stable,
            gizlet_compute_install_matrix(g.repo, g.latest_tag, g.stable_tag) AS install_matrix
          FROM public.gizlets g
          LEFT JOIN public.releases lr
            ON lr.repo = g.repo AND lr.tag = g.latest_tag AND lr.status = 'ready'
          LEFT JOIN public.releases sr
            ON sr.repo = g.repo AND sr.tag = g.stable_tag AND sr.status = 'ready'
        )
        UPDATE public.gizlets g
           SET search_text         = p.search_text,
               rank_score          = p.rank_score,
               discover_store      = p.discover_store,
               discover_store_dev  = p.discover_store_dev,
               discover_web        = p.discover_web,
               discover_web_stable = p.discover_web_stable,
               install_matrix      = p.install_matrix
          FROM proj p
         WHERE g.repo = p.repo
      `);

      // Re-enable all user triggers inside the same transaction (single round-trip)
      await client.query(
        TRIGGERED_PUBLIC_TABLES.map((tbl) => `ALTER TABLE public."${tbl}" ENABLE TRIGGER USER`).join("; "),
      );

      // Refresh materialized views & update system_state watermarks
      await client.query("REFRESH MATERIALIZED VIEW public.mv_explore_facets");
      await client.query("REFRESH MATERIALIZED VIEW public.mv_fame_leaderboard");
      await client.query(`
        INSERT INTO public.system_state (key, updated_at)
        VALUES
          ('explore_facets_dirty', now()),
          ('explore_facets_refreshed', now()),
          ('fame_leaderboard_refreshed', now())
        ON CONFLICT (key) DO UPDATE SET updated_at = EXCLUDED.updated_at
      `);

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    const writeMs = Date.now() - tWriteStart;

    // 6. Automated post-load parity verification (always runs!)
    const tVerifyStart = Date.now();
    const parity = await verifyParity(pool, prepared);
    const verifyMs = Date.now() - tVerifyStart;

    const output = {
      mode: truncate ? "migrate+truncate" : "migrate",
      existingUsers: userSet.size,
      totals: {
        tables: TABLE_SPECS.length,
        sourceRows: totalSourceRows,
        droppedRows: totalDroppedRows,
        nullifiedUserIds: totalNullifiedUserIds,
        nullifiedParentIds: totalNullifiedParentIds,
        validRows: totalValidRows,
      },
      recalculatedCounters: {
        likesRepos: [...prepared.recalcLikesRepos],
        commentsRepos: [...prepared.recalcCommentsRepos],
        ratingsRepos: [...prepared.recalcRatingsRepos],
        blogHelpfulPostIds: [...prepared.recalcBlogHelpfulPostIds],
      },
      timingMs: {
        sqliteLoadMs,
        reconcileMs,
        writeMs,
        verifyMs,
        totalMs: Date.now() - startedAt,
      },
      reconciliation: [...prepared.reports.values()],
      parity,
    };

    console.log(JSON.stringify(output, null, 2));
    if (!parity.passed) {
      console.error("PARITY VERIFICATION FAILED!");
      process.exitCode = 1;
    }
  } finally {
    gizletDb.close();
    dashboardDb.close();
    await pool.end();
  }
}

await main();
