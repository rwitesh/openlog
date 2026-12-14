import assert from "node:assert/strict";
import test from "node:test";
import { insertAtSelection } from "../src/modules/compose/utils/insertText.ts";

test("insertAtSelection", async (t) => {
  await t.test("adds to empty text", () => {
    assert.deepEqual(insertAtSelection("", " hello there ", null), {
      text: "hello there",
      caret: 11,
    });
  });

  await t.test("appends with a space when there is no selection", () => {
    assert.equal(insertAtSelection("Today was", "good", null).text, "Today was good");
  });

  await t.test("inserts at the caret with spaces on both sides", () => {
    const result = insertAtSelection("I went home", "quickly", { start: 7, end: 7 });
    assert.equal(result.text, "I went quickly home");
    assert.equal(result.caret, 14);
  });

  await t.test("does not add a space after existing whitespace or before punctuation", () => {
    assert.equal(insertAtSelection("Hi ", "there", null).text, "Hi there");
    assert.equal(insertAtSelection("Hi.", "there", { start: 2, end: 2 }).text, "Hi there.");
  });

  await t.test("replaces the selected text", () => {
    assert.equal(insertAtSelection("a red car", "blue", { start: 2, end: 5 }).text, "a blue car");
  });

  await t.test("cuts the words off at the length limit", () => {
    assert.equal(insertAtSelection("abc", "defgh", null, 7).text, "abc def");
    assert.deepEqual(insertAtSelection("abcdefg", "more", null, 7), { text: "abcdefg", caret: 7 });
  });

  await t.test("ignores empty speech and out of range selections", () => {
    assert.deepEqual(insertAtSelection("abc", "  ", null), { text: "abc", caret: 3 });
    assert.equal(insertAtSelection("abc", "d", { start: 50, end: 60 }).text, "abc d");
  });
});
