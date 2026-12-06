import assert from "node:assert/strict";
import { test } from "node:test";
import { CATEGORIES, isCategory, parsePostInput, postState, type PostRow } from "../../src/blog.ts";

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
