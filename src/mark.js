import { WORD, WORD_WIDTH } from "./ui/wordmark.js";

// The logo: the moon, crossed by a road that narrows as it goes. One plain shape in one colour, 48 units square.
export const MOON = [
  "M7.53 41.46A24 24 0 0 1 33.56 1.99Z",
  "M37.60 4.23A24 24 0 0 1 17.92 47.22Z",
];

/** Draws the moon on a canvas, h pixels tall, with its top left corner at x, y. */
export function drawMark(cx, x, y, h) {
  cx.save();
  cx.translate(x, y);
  cx.scale(h / 48, h / 48);
  for (const d of MOON) cx.fill(new Path2D(d));
  cx.restore();
}

/** Draws the name with capitals h pixels tall, standing on y. Returns its width. */
export function drawWord(cx, x, y, h) {
  cx.save();
  cx.translate(x, y - h);
  cx.scale(h / 80, h / 80);
  for (const d of WORD) cx.fill(new Path2D(d));
  cx.restore();
  return (WORD_WIDTH * h) / 80;
}
