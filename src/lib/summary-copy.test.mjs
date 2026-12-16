import assert from "node:assert/strict";
import test from "node:test";
import { createSummaryCopy } from "./summary-copy.ts";

test("prepends a short opening without changing the summary, footer or hashtags", () => {
  const summary = "Primeira linha.\nSegunda linha.";
  const footer = "♦️Via Prisma News - Baixe agora no link da bio";
  const hashtags = "#noticias #brasil";
  const copy = createSummaryCopy(summary, footer, hashtags, null);

  assert.ok(copy.opening.length <= 80);
  assert.doesNotMatch(copy.opening, /[\r\n]/);
  assert.equal(copy.text, `${copy.opening}\n\n${summary}\n\n${footer}\n\n${hashtags}`);
});

test("successive summaries use different openings", () => {
  let previous = null;
  for (let i = 0; i < 100; i++) {
    const copy = createSummaryCopy("Resumo", "Rodapé", "#noticias", previous);
    assert.notEqual(copy.opening, previous);
    assert.ok(copy.opening.length <= 80);
    assert.doesNotMatch(copy.opening, /[\r\n]/);
    previous = copy.opening;
  }
});
