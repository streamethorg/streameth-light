import { test } from "node:test";
import assert from "node:assert/strict";
import { bestQuote, quoteScore } from "./transcriptQuote.mjs";

const PAD = "Short line. ".repeat(30);

test("a claim of 12–35 words qualifies", () => {
  assert.ok(quoteScore("The biggest problem in scaling Ethereum is not the technology but the decision not to scale.") > 0);
});

test("stage talk, filler and questions never qualify", () => {
  for (const s of [
    "I don't know if anyone saw that and my computer shut down on me.",
    "Um the reason this works is that every validator will check the same proof.",
    "Thank you all so much for coming, this is going to be a really fun session.",
    "Can you see my screen now, because the demo is going to be on the left side.",
    "What is the reason that every validator will check the same proof today?",
    "So the reason this works is that every validator will check the same proof.",
    "The second is state, so every time the bot performs a transaction, it updates the state.",
  ]) {
    assert.equal(quoteScore(s), -1, s);
  }
});

test("too short or too long never qualifies", () => {
  assert.equal(quoteScore("Privacy is a right."), -1);
  assert.equal(quoteScore(`Privacy is ${"very ".repeat(40)}important.`), -1);
});

test("picks from the body of the talk, not its first or last 5%", () => {
  const claim = "The reason rollups matter is that they move execution off chain while keeping Ethereum's security.";
  assert.equal(bestQuote(`${claim} ${PAD}`), null);
  assert.equal(bestQuote(`${PAD}${claim} ${PAD}`), claim);
});

test("no qualifying sentence gives null", () => {
  assert.equal(bestQuote(PAD), null);
  assert.equal(bestQuote("no punctuation in auto captions so nothing is a sentence here at all ".repeat(20)), null);
  assert.equal(bestQuote(null), null);
});
