import assert from "node:assert/strict";
import { test } from "node:test";
import { localized, matchLocale, MESSAGES, negotiate, LOCALES } from "../../src/i18n.ts";
import { BLOG_MAP } from "../../public/static/app/blog-categories.js";
import { render as renderBlogMap } from "../../public/static/app/views/blog-map.js";

test("language tags map onto the site's locales", () => {
  assert.equal(matchLocale("zh"), "zh-CN");
  assert.equal(matchLocale("zh-Hant"), "zh-TW");
  assert.equal(matchLocale("zh-HK"), "zh-TW");
  assert.equal(matchLocale("zh-Hans-HK"), "zh-CN");
  assert.equal(matchLocale("ja-JP"), "ja");
  assert.equal(matchLocale("EN-gb"), "en");
  assert.equal(matchLocale("fr"), null);
});

test("Accept-Language: highest q first, unsupported tags skipped", () => {
  assert.equal(negotiate(undefined), "en");
  assert.equal(negotiate("fr, ja;q=0.9, zh-CN;q=0.95"), "zh-CN");
  assert.equal(negotiate("de-DE, zh-TW;q=0.4"), "zh-TW");
  assert.equal(negotiate("ja;q=0, en;q=0.1"), "en");
  assert.equal(negotiate("ko"), "en");
});

test("a gizlet's own names: the locale's tags, then the default", () => {
  const names = { "zh-Hans": "简", "ZH-tw": "繁", ja: "日" };
  assert.equal(localized(names, "Def", "zh-CN"), "简");
  assert.equal(localized(names, "Def", "zh-TW"), "繁");
  assert.equal(localized(names, "Def", "ja"), "日");
  assert.equal(localized(names, "Def", "en"), "Def");
  assert.equal(localized({ "zh-CN": "简" }, "Def", "zh-TW"), "Def");
});

test("every locale has every string the English one has", () => {
  const shape = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(shape) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v;
  for (const l of LOCALES) assert.deepEqual(shape(MESSAGES[l]), shape(MESSAGES.en), l);
});

test("the blog's map labels every group and post it shows, and no other", () => {
  const { groups, posts } = MESSAGES.en.blog.map as { groups: Record<string, string>; posts: Record<string, string> };
  const branches = Object.values(BLOG_MAP).flat();
  for (const { group, posts: slugs } of branches) {
    assert.ok(groups[group], group);
    for (const slug of slugs) assert.ok(posts[slug], slug);
  }
  assert.deepEqual(Object.keys(groups).sort(), [...new Set(branches.map((b) => b.group))].sort());
  assert.deepEqual(Object.keys(posts).sort(), branches.flatMap((b) => b.posts).sort());
});

test("on the blog's map, a post without a label there shows its own title, whatever its address", () => {
  const post = (slug: string) => ({ slug, title: `Title of ${slug}`, summary: "", locale: "en", category: "news", tags: [], published_at: "2026-12-06T00:00:00.000Z", revised_at: "2026-12-06T00:00:00.000Z" });
  const section = (category: string, posts: ReturnType<typeof post>[] = []) => ({ category, count: posts.length, groups: [], posts });
  const page = String(renderBlogMap({ sections: [section("news", [post("constructor"), post("tostring")]), section("users"), section("developers"), section("agents")] }, { t: MESSAGES.en, lang: "en" }));
  // Not a label inherited from Object.prototype.
  assert.match(page, /<a href="\/blog\/constructor" lang="en">Title of constructor<\/a><time/);
  assert.match(page, /<a href="\/blog\/tostring" lang="en">Title of tostring<\/a><time/);
  assert.doesNotMatch(page, /native code/);
});
