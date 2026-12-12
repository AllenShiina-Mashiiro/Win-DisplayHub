// Run with: npm test  (node --test, TypeScript stripped by Node itself)
import test from "node:test";
import assert from "node:assert/strict";
import {
  cardOffset,
  cardSize,
  displayRectangle,
  dragToDesktopPosition,
  layoutBounds,
  layoutScale,
  overlapsAny,
  rectanglesOverlap,
  scaledSize,
  STAGE_HEIGHT,
  STAGE_WIDTH,
} from "./geometry.ts";

const laptop = { x: 0, y: 0, width: 1920, height: 1080 };
const portrait = { x: 1920, y: -200, width: 1440, height: 2560 };

test("layoutBounds covers negative origins and mixed DPI sizes", () => {
  const bounds = layoutBounds([{ ...laptop, x: -1920 }, laptop, portrait]);
  assert.deepEqual(bounds, { minX: -1920, minY: -200, maxX: 3360, maxY: 2360 });
  assert.deepEqual(layoutBounds([]), { minX: 0, minY: 0, maxX: 1, maxY: 1 });
});

test("layoutScale fits the desktop into the preview box", () => {
  const bounds = layoutBounds([laptop, portrait]);
  const scale = layoutScale(bounds);
  const size = scaledSize(bounds, scale);
  assert.ok(size.width <= STAGE_WIDTH + 0.001);
  assert.ok(size.height <= STAGE_HEIGHT + 0.001);
  assert.ok(Math.abs(size.height - STAGE_HEIGHT) < 0.001, "height should be the limiting axis");
});

test("cardOffset places the second display right of the first", () => {
  const displays = [laptop, portrait];
  const bounds = layoutBounds(displays);
  const scale = layoutScale(bounds);
  const first = cardOffset(laptop, bounds, scale);
  const second = cardOffset(portrait, bounds, scale);
  assert.equal(first.x, 0);
  assert.ok(second.x > first.x);
  assert.ok(Math.abs(second.x - 1920 * scale) < 0.001);
});

test("cardSize keeps a minimum readable size", () => {
  assert.deepEqual(cardSize({ width: 3840, height: 2160 }, 0.25), { width: 960, height: 540 });
  assert.deepEqual(cardSize({ width: 640, height: 480 }, 0.01), { width: 75, height: 88 });
});

test("rectanglesOverlap ignores monitors that only touch edges", () => {
  const left = displayRectangle(laptop);
  const right = displayRectangle({ ...laptop, x: 1920 });
  const below = displayRectangle({ ...laptop, y: 1080 });
  assert.equal(rectanglesOverlap(left, right), false);
  assert.equal(rectanglesOverlap(left, below), false);
});

test("rectanglesOverlap detects a real overlap", () => {
  const left = displayRectangle(laptop);
  const shifted = displayRectangle({ ...laptop, x: 100, y: 100 });
  assert.equal(rectanglesOverlap(left, shifted), true);
  assert.equal(overlapsAny([left], shifted), true);
  assert.equal(overlapsAny([left], displayRectangle({ ...laptop, x: 1920 })), false);
});

test("dragging a card centre returns its original desktop origin", () => {
  const displays = [{ ...laptop, x: -1920 }, laptop];
  const bounds = layoutBounds(displays);
  const scale = layoutScale(bounds);
  const layoutSize = scaledSize(bounds, scale);
  const canvasRect = { left: 40, top: 20, width: 700, height: 190 };

  for (const display of displays) {
    const offset = cardOffset(display, bounds, scale);
    const centerX = canvasRect.left + (canvasRect.width - layoutSize.width) / 2 + offset.x + (display.width * scale) / 2;
    const centerY = canvasRect.top + (canvasRect.height - layoutSize.height) / 2 + offset.y + (display.height * scale) / 2;

    const position = dragToDesktopPosition({
      clientX: centerX,
      clientY: centerY,
      canvasRect,
      layoutSize,
      scale,
      bounds,
      display,
    });
    assert.deepEqual(position, { x: display.x, y: display.y });
  }
});

test("dragToDesktopPosition survives a zero scale", () => {
  const position = dragToDesktopPosition({
    clientX: 100,
    clientY: 100,
    canvasRect: { left: 0, top: 0, width: 700, height: 170 },
    layoutSize: { width: 700, height: 170 },
    scale: 0,
    bounds: { minX: 0, minY: 0, maxX: 1920, maxY: 1080 },
    display: { width: 1920, height: 1080 },
  });
  assert.deepEqual(position, { x: -860, y: -440 });
});
