import assert from "node:assert/strict";
import test from "node:test";
import { readTopicSources } from "./topic-sources.ts";

function detail(groups = {}) {
  return { articles_left: [], articles_center_left: [], articles_center: [], articles_center_right: [], articles_right: [], ...groups };
}
function article(id, outletId, name) {
  return { id, outlet: { id: outletId, name } };
}

test("collects all five political groups, sorting and aggregating outlets by ID", () => {
  assert.deepEqual(readTopicSources(detail({
    articles_left: [article("a", "brasil", " Agência Brasil ")],
    articles_center_left: [article("b", "brasil", "Agência Brasil")],
    articles_center: [article("c", "reuters", "Reuters")],
    articles_center_right: [article("d", "reuters", "Reuters")],
    articles_right: [article("e", "outro", "Outro veículo")],
  })), [
    { id: "brasil", name: "Agência Brasil", articleCount: 2 },
    { id: "outro", name: "Outro veículo", articleCount: 1 },
    { id: "reuters", name: "Reuters", articleCount: 2 },
  ]);
});

test("does not merge different outlets with the same name", () => {
  const sources = readTopicSources(detail({ articles_center: [article("a", "one", "Jornal"), article("b", "two", "Jornal")] }));
  assert.equal(sources.length, 2);
  assert.deepEqual(new Set(sources.map((source) => source.id)), new Set(["one", "two"]));
});

test("does not inflate counts for repeated articles across groups", () => {
  const same = article("a", "reuters", "Reuters");
  assert.deepEqual(readTopicSources(detail({ articles_left: [same, same], articles_right: [same] })), [
    { id: "reuters", name: "Reuters", articleCount: 1 },
  ]);
});

test("keeps outlet identity when name spelling changes", () => {
  assert.deepEqual(readTopicSources(detail({ articles_center: [article("a", "g1", "G1"), article("b", "g1", "g1")] })), [
    { id: "g1", name: "G1", articleCount: 2 },
  ]);
});

test("does not treat article totals, blindspots or official URLs as outlets", () => {
  assert.deepEqual(readTopicSources(detail({ article_count: 12, blindspot: { left_count: 5 }, official_source: { sources: ["https://example.com"] } })), []);
});

test("rejects incomplete payloads and the obsolete proposed sources contract", () => {
  for (const payload of [null, [], {}, { sources: [] }, { articles_left: [] }, detail({ articles_right: null })]) {
    assert.throws(() => readTopicSources(payload));
  }
});

test("rejects public previews even when all five groups are present", () => {
  assert.throws(() => readTopicSources(detail({ paywall: { locked_article_count: 10 } })), /prévia/);
});

test("rejects malformed article or outlet identifiers rather than showing partial coverage", () => {
  for (const row of [null, {}, article("", "g1", "G1"), article("a", "", "G1"), article("a", "g1", " "), { id: "a", outlet: null }]) {
    assert.throws(() => readTopicSources(detail({ articles_center: [row] })));
  }
});