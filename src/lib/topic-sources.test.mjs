import assert from "node:assert/strict";
import test from "node:test";
import { readTopicSources } from "./topic-sources.ts";

test("normalizes, sorts and deduplicates outlets without inflating counts", () => {
  assert.deepEqual(readTopicSources({ sources: [
    { name: "Reuters", article_count: 2 },
    { name: " Agência Brasil ", article_count: "1" },
    { name: "reuters", article_count: 2 },
  ] }), [{ name: "Agência Brasil", articleCount: 1 }, { name: "Reuters", articleCount: 2 }]);
});

test("supports source names without invented article counts", () => {
  assert.deepEqual(readTopicSources(["Folha", { name: "G1", article_count: -1 }, { name: "UOL", article_count: "" }]), [
    { name: "Folha", articleCount: null }, { name: "G1", articleCount: null }, { name: "UOL", articleCount: null },
  ]);
});

test("accepts empty coverage but rejects invalid API responses", () => {
  assert.deepEqual(readTopicSources({ sources: [] }), []);
  for (const payload of [null, {}, { sources: {} }, [null], [{}], [" "]]) {
    assert.throws(() => readTopicSources(payload));
  }
});