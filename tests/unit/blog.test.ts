import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePostInput, postState, type PostRow } from "../../src/blog.ts";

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

test("translations are whole editions and share one normalized category and set of tags", () => {
  const original = { slug: "notes", title: "記事", source_locale: "ja" };
  assert.deepEqual(parsePostInput({ ...original, category: "  ", tags: [" 機器 ", "", "機器", "café"], translations: { en: { title: " Journal ", body: "a\r\nb" } } }),
    { ...original, body: "", summary: "", category: "uncategorized", tags: ["機器", "café"], translations: { en: { title: "Journal", summary: "", body: "a\nb" } } });
  for (const locale of ["fr", "ja"]) assert.deepEqual(parsePostInput({ ...original, translations: { [locale]: { title: "Title" } } }),
    { code: "bad_value", field: "translations" });
  assert.deepEqual(parsePostInput({ ...original, translations: { en: { body: "Unfinished" } } }), { code: "no_title", field: "translations.en.title" });
  assert.deepEqual(parsePostInput({ ...original, tags: "one, two" }), { code: "bad_value", field: "tags" });
});
