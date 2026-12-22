import assert from "node:assert/strict";
import test from "node:test";
import { rowItemWidth } from "../src/modules/entry/utils/rowItemWidth.ts";

const GAP = 8;
const SCREENS = [320, 360, 384, 393, 412, 432, 480, 600, 768, 1024];
const ROWS = [
  { name: "timeline", sidePadding: 79, edgeInset: 0, preferred: 150 },
  { name: "entry page", sidePadding: 48, edgeInset: 24, preferred: 280 },
  { name: "edit screen", sidePadding: 48, edgeInset: 24, preferred: 80 },
];

for (const { name, sidePadding, edgeInset, preferred } of ROWS) {
  test(`${name} row shows part of the next photo on every screen`, () => {
    for (const screen of SCREENS) {
      const rowWidth = screen - sidePadding;
      const width = rowItemWidth({ rowWidth, edgeInset, gap: GAP, count: 50, preferred });
      const shown = (rowWidth + edgeInset) % (width + GAP);
      const label = `${screen}: ${width} wide, ${shown} of the next`;
      assert.ok(shown > width * 0.25 && shown < width * 0.45, label);
      assert.ok(width > preferred * 0.75 && width < preferred * 1.45, label);
    }
  });

  test(`${name} row does not scroll when its photos fit`, () => {
    for (const screen of SCREENS) {
      const rowWidth = screen - sidePadding;
      for (let count = 1; count <= 10; count++) {
        const width = rowItemWidth({ rowWidth, edgeInset, gap: GAP, count, preferred });
        const content = count * width + (count - 1) * GAP;
        const hidden = content - rowWidth;
        // Either everything fits, or enough is hidden to be worth a scroll.
        assert.ok(hidden <= 0 || hidden > width * 0.4, `${screen}, ${count} photos: ${hidden}`);
      }
    }
  });
}

test("a row uses the preferred width until it is measured", () => {
  const row = { rowWidth: 0, edgeInset: 0, gap: GAP, count: 3, preferred: 150 };
  assert.equal(rowItemWidth(row), 150);
});

test("two timeline photos sit side by side on common phones", () => {
  for (const screen of [393, 412, 432]) {
    const rowWidth = screen - 79;
    const width = rowItemWidth({ rowWidth, edgeInset: 0, gap: GAP, count: 2, preferred: 150 });
    const unused = rowWidth - (width * 2 + GAP);
    assert.ok(unused >= 0 && unused < 2, `${screen}: ${unused}`);
  }
});
