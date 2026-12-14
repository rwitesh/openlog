import assert from "node:assert/strict";
import test from "node:test";
import { insertAtSelection } from "../src/modules/compose/utils/insertText.ts";

const LIMIT = 2000;

test("insertAtSelection", async (t) => {
  await t.test("adds to empty text", () => {
    assert.deepEqual(insertAtSelection("", " hello there ", null, LIMIT), {
      text: "hello there",
      caret: 11,
    });
  });

  await t.test("appends with a space when there is no selection", () => {
    assert.equal(insertAtSelection("Today was", "good", null, LIMIT).text, "Today was good");
  });

  await t.test("inserts at the caret with spaces on both sides", () => {
    const result = insertAtSelection("I went home", "quickly", { start: 7, end: 7 }, LIMIT);
    assert.equal(result.text, "I went quickly home");
    assert.equal(result.caret, 14);
  });

  await t.test("does not add a space after existing whitespace or before punctuation", () => {
    assert.equal(insertAtSelection("Hi ", "there", null, LIMIT).text, "Hi there");
    assert.equal(insertAtSelection("Hi.", "there", { start: 2, end: 2 }, LIMIT).text, "Hi there.");
  });

  await t.test("replaces the selected text", () => {
    assert.equal(
      insertAtSelection("a red car", "blue", { start: 2, end: 5 }, LIMIT).text,
      "a blue car"
    );
  });

  await t.test("cuts the words off at the length limit", () => {
    assert.equal(insertAtSelection("abc", "defgh", null, 7).text, "abc def");
    assert.deepEqual(insertAtSelection("abcdefg", "more", null, 7), { text: "abcdefg", caret: 7 });
  });

  await t.test("ignores empty speech and out of range selections", () => {
    assert.deepEqual(insertAtSelection("abc", "  ", null, LIMIT), { text: "abc", caret: 3 });
    assert.equal(insertAtSelection("abc", "d", { start: 50, end: 60 }, LIMIT).text, "abc d");
  });
});
