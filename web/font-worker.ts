/** 線からフォントを作る。時間がかかるので、画面が固まらないよう別スレッドで動かす（common.tsのownFontから使う） */
import config from "../site.config.json";
import { buildFont, encodeGlyph } from "../src/shared/font.ts";
import { strokesToContours } from "../src/shared/outline.ts";
import type { Stroke } from "../src/shared/types.ts";

addEventListener("message", ({ data }: MessageEvent<{ codes: number[]; strokes: Stroke[] }[]>) => {
  const glyphs = data.map((g) => ({ codes: g.codes, data: encodeGlyph(strokesToContours(g.strokes, config.strokeWidth)) }));
  const font = buildFont(glyphs, { version: "own" });
  postMessage(font, { transfer: [font.buffer as ArrayBuffer] });
});
