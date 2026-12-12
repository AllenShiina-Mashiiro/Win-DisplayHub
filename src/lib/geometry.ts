/** Pure geometry for the draggable desktop layout editor.
 *
 * Windows works in desktop pixels; the editor renders that space into a fixed
 * preview box. Keeping the two conversions here makes the drag maths
 * testable without a browser.
 */

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Geometry = Point & Size;

export type Rectangle = { left: number; top: number; right: number; bottom: number };

export type LayoutBounds = { minX: number; minY: number; maxX: number; maxY: number };

/** Width of the preview area in CSS pixels. */
export const STAGE_WIDTH = 700;
/** Height of the preview area in CSS pixels. */
export const STAGE_HEIGHT = 170;
/** Smallest card size so a 640×480 display is still readable. */
export const MIN_CARD_WIDTH = 75;
export const MIN_CARD_HEIGHT = 88;

/** Bounding box of every display, in Windows desktop pixels. */
export function layoutBounds(items: Geometry[]): LayoutBounds {
  if (items.length === 0) {
    return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  }
  return items.reduce<LayoutBounds>(
    (bounds, item) => ({
      minX: Math.min(bounds.minX, item.x),
      minY: Math.min(bounds.minY, item.y),
      maxX: Math.max(bounds.maxX, item.x + Math.max(item.width, 1)),
      maxY: Math.max(bounds.maxY, item.y + Math.max(item.height, 1)),
    }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  );
}

/** Uniform scale that fits the whole desktop into the preview area. */
export function layoutScale(bounds: LayoutBounds): number {
  const width = Math.max(bounds.maxX - bounds.minX, 1);
  const height = Math.max(bounds.maxY - bounds.minY, 1);
  return Math.min(STAGE_WIDTH / width, STAGE_HEIGHT / height);
}

/** Size of the scaled layout inside the preview area. */
export function scaledSize(bounds: LayoutBounds, scale: number): Size {
  return {
    width: (bounds.maxX - bounds.minX) * scale,
    height: (bounds.maxY - bounds.minY) * scale,
  };
}

/** Rendered size of one monitor card. */
export function cardSize(display: Size, scale: number): Size {
  return {
    width: Math.max(display.width * scale, MIN_CARD_WIDTH),
    height: Math.max(display.height * scale, MIN_CARD_HEIGHT),
  };
}

/** Rendered position of one monitor card, relative to the preview canvas. */
export function cardOffset(display: Point, bounds: LayoutBounds, scale: number): Point {
  return {
    x: (display.x - bounds.minX) * scale,
    y: (display.y - bounds.minY) * scale,
  };
}

/** Desktop rectangle covered by a display. */
export function displayRectangle(display: Geometry): Rectangle {
  return {
    left: display.x,
    top: display.y,
    right: display.x + Math.max(display.width, 1),
    bottom: display.y + Math.max(display.height, 1),
  };
}

/** True when two desktop rectangles share at least one pixel. */
export function rectanglesOverlap(a: Rectangle, b: Rectangle): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/** True when `candidate` overlaps any rectangle in `others`. */
export function overlapsAny(others: Rectangle[], candidate: Rectangle): boolean {
  return others.some((other) => rectanglesOverlap(other, candidate));
}

export type DragInput = {
  /** Pointer position in viewport coordinates. */
  clientX: number;
  clientY: number;
  /** Bounding box of the preview canvas. */
  canvasRect: { left: number; top: number; width: number; height: number };
  /** Size of the scaled layout inside the canvas. */
  layoutSize: Size;
  scale: number;
  bounds: LayoutBounds;
  /** Pixel size of the dragged display (desktop pixels). */
  display: Size;
};

/**
 * Converts a pointer position into the desktop origin the dragged display
 * would get. The card is centred under the pointer, and the result is snapped
 * to whole desktop pixels.
 */
export function dragToDesktopPosition(input: DragInput): Point {
  const scale = input.scale > 0 ? input.scale : 1;
  const offsetX = (input.canvasRect.width - input.layoutSize.width) / 2;
  const offsetY = (input.canvasRect.height - input.layoutSize.height) / 2;
  const left = input.clientX - input.canvasRect.left - (input.display.width * scale) / 2;
  const top = input.clientY - input.canvasRect.top - (input.display.height * scale) / 2;
  return {
    x: Math.round(input.bounds.minX + (left - offsetX) / scale),
    y: Math.round(input.bounds.minY + (top - offsetY) / scale),
  };
}
