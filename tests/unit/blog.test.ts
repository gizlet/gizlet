import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CATEGORIES,
  createPost,
  isCategory,
  myHelpfulPosts,
  parsePostInput,
  postHelpfulState,
  postState,
  publishPost,
  setPostHelpful,
  updatePost,
  withdrawPost,
  type PostRow,
} from "../../src/blog.ts";
import type { Env } from "../../src/env.ts";
import { createTestPg, seedUser, testEnv } from "./pg-test.ts";

test("posts: fields are trimmed and checked", () => {
  assert.deepEqual(parsePostInput({ slug: " Hello-World ", title: " Hello ", summary: " s ", body: "a\r\nb" }), { slug: "hello-world", title: "Hello", summary: "s", body: "a\nb" });
  assert.deepEqual(parsePostInput({ slug: "hello", title: "Hi" }), { slug: "hello", title: "Hi", summary: "", body: "" });
  for (const slug of ["", "-a", "a-", "a--b", "a_b", "a/b", "../x", "日本"]) assert.deepEqual(parsePostInput({ slug, title: "x" }), { code: "bad_slug", field: "slug" }, slug);
  assert.deepEqual(parsePostInput({ slug: "a", title: "  " }), { code: "no_title", field: "title" });
  assert.deepEqual(parsePostInput({ slug: "a".repeat(81), title: "x" }), { code: "too_long", field: "slug" });
  assert.deepEqual(parsePostInput({ slug: "a", title: "x", body: "b".repeat(200_001) }), { code: "too_long", field: "body" });
  assert.deepEqual(parsePostInput(null), { code: "bad_slug", field: "slug" });
});

test("posts: draft, published, or published with changes", () => {
  const draft = { slug: "a", title: "A", summary: "", body: "x", published_slug: null, published_title: null, published_summary: null, published_body: null } as PostRow;
  assert.equal(postState(draft), "draft");
  const published = { ...draft, published_slug: "a", published_title: "A", published_summary: "", published_body: "x" };
  assert.equal(postState(published), "published");
  assert.equal(postState({ ...published, body: "y" }), "changed");
  assert.equal(postState({ ...published, slug: "b" }), "changed");
});

test("translations are whole editions and share one section and set of tags", () => {
  const original = { slug: "notes", title: "記事", source_locale: "ja" };
  assert.deepEqual(parsePostInput({ ...original, category: "users", tags: [" 機器 ", "", "機器", "café"], translations: { en: { title: " Journal ", body: "a\r\nb" } } }),
    { ...original, body: "", summary: "", category: "users", tags: ["機器", "café"], translations: { en: { title: "Journal", summary: "", body: "a\nb" } } });
  for (const locale of ["fr", "ja"]) assert.deepEqual(parsePostInput({ ...original, translations: { [locale]: { title: "Title" } } }),
    { code: "bad_value", field: "translations" });
  assert.deepEqual(parsePostInput({ ...original, translations: { en: { body: "Unfinished" } } }), { code: "no_title", field: "translations.en.title" });
  assert.deepEqual(parsePostInput({ ...original, tags: "one, two" }), { code: "bad_value", field: "tags" });
});

test("a post is in one of the blog's four sections, whose names no post may take as its address", () => {
  assert.deepEqual([...CATEGORIES], ["news", "users", "developers", "agents"]);
  for (const category of CATEGORIES) {
    assert.equal((parsePostInput({ slug: "a", title: "x", category }) as { category: string }).category, category);
    assert.deepEqual(parsePostInput({ slug: category, title: "x", category: "news" }), { code: "bad_slug", field: "slug" }, category);
  }
  // Only those four: not the old free-text categories, nor another case, nor nothing at all.
  for (const category of ["", "  ", "Guides", "uncategorized", "News", 3, null]) {
    assert.deepEqual(parsePostInput({ slug: "a", title: "x", category }), { code: "bad_value", field: "category" }, String(category));
  }
  // Left out, the post keeps its section: the API asks for one only when a post is made (no_category).
  assert.equal("category" in parsePostInput({ slug: "a", title: "x" }), false);
  assert.ok(isCategory("agents") && !isCategory("agent") && !isCategory(undefined));
  // Nor the map's (/blog/map), beside the sections.
  assert.deepEqual(parsePostInput({ slug: "map", title: "x", category: "news" }), { code: "bad_slug", field: "slug" });
  assert.equal((parsePostInput({ slug: "map-of-the-store", title: "x", category: "news" }) as { slug: string }).slug, "map-of-the-store");
  // A longer address that only starts with a section's name is a post's.
  assert.equal((parsePostInput({ slug: "news-from-the-store", title: "x", category: "news" }) as { slug: string }).slug, "news-from-the-store");
});

test("helpful marks: one per account and post, idempotent, survives slug renames, hidden while withdrawn", async () => {
  const pg = await createTestPg();
  try {
    await seedUser(pg.pool, "u1");
    await seedUser(pg.pool, "u2");
    await seedUser(pg.pool, "editor");
    const env = testEnv(pg.pool, { SITE_ORIGIN: "https://gizlet.io" }) as unknown as Env;
    const created = await createPost(env, { slug: "helpful-guide", title: "Helpful Guide", summary: "", body: "Body", category: "users" }, "editor");
    assert.ok("post" in created);
    const id = created.post.id;

    // Drafts cannot be marked helpful and never reveal their slug.
    assert.equal(await postHelpfulState(env, "helpful-guide", "u1"), null);
    assert.equal(await setPostHelpful(env, "helpful-guide", "u1", true), null);

    // Publish: count starts at 0.
    const pub = await publishPost(env, id, created.post.revision, "editor");
    assert.ok("post" in pub);
    assert.deepEqual(await postHelpfulState(env, "helpful-guide", "u1"), { slug: "helpful-guide", helpful: false, helpful_count: 0 });

    // Mark twice: idempotent, count stays 1.
    const first = await setPostHelpful(env, "helpful-guide", "u1", true);
    assert.deepEqual(first, { slug: "helpful-guide", helpful: true, helpful_count: 1, changed: true });
    const dup = await setPostHelpful(env, "helpful-guide", "u1", true);
    assert.deepEqual(dup, { slug: "helpful-guide", helpful: true, helpful_count: 1, changed: false });

    // Second user increments to 2.
    const second = await setPostHelpful(env, "helpful-guide", "u2", true);
    assert.deepEqual(second, { slug: "helpful-guide", helpful: true, helpful_count: 2, changed: true });
    assert.deepEqual(await myHelpfulPosts(env, "u1"), ["helpful-guide"]);
    assert.deepEqual(await postHelpfulState(env, "helpful-guide", "u1"), { slug: "helpful-guide", helpful: true, helpful_count: 2 });

    // Renaming the post slug preserves existing marks because blog_helpful references post_id.
    const renamed = await updatePost(env, id, pub.post.revision, { slug: "renamed-guide", title: "Helpful Guide", summary: "", body: "Body" }, "editor");
    assert.ok("post" in renamed);
    const repub = await publishPost(env, id, renamed.post.revision, "editor");
    assert.ok("post" in repub);
    assert.equal(await postHelpfulState(env, "helpful-guide", "u1"), null);
    assert.deepEqual(await postHelpfulState(env, "renamed-guide", "u1"), { slug: "renamed-guide", helpful: true, helpful_count: 2 });
    assert.deepEqual(await myHelpfulPosts(env, "u1"), ["renamed-guide"]);

    // Withdrawing hides the post from reader endpoints and myHelpfulPosts, while preserving marks when republished.
    await withdrawPost(env, id);
    assert.equal(await postHelpfulState(env, "renamed-guide", "u1"), null);
    assert.equal(await setPostHelpful(env, "renamed-guide", "u1", false), null);
    assert.deepEqual(await myHelpfulPosts(env, "u1"), []);
    const back = await publishPost(env, id, repub.post.revision, "editor");
    assert.ok("post" in back);
    assert.equal(back.post.helpful_count, 2);

    // Unmarking decrements cleanly and is idempotent.
    assert.deepEqual(await setPostHelpful(env, "renamed-guide", "u1", false), { slug: "renamed-guide", helpful: false, helpful_count: 1, changed: true });
    assert.deepEqual(await setPostHelpful(env, "renamed-guide", "u1", false), { slug: "renamed-guide", helpful: false, helpful_count: 1, changed: false });
    assert.deepEqual(await myHelpfulPosts(env, "u1"), []);
    assert.deepEqual(await postHelpfulState(env, "renamed-guide", "u2"), { slug: "renamed-guide", helpful: true, helpful_count: 1 });
  } finally {
    await pg.close();
  }
});
