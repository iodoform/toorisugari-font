import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildFont, encodeGlyph, mergeGlyphs, readFont } from "../src/shared/font.ts";
import { contoursToSvgPath, strokesToContours } from "../src/shared/outline.ts";
import { type CharacterInfo, type Stroke, validateStrokes } from "../src/shared/types.ts";

const characters: CharacterInfo[] = JSON.parse(readFileSync("data/characters.json", "utf8"));
const cross: Stroke[] = [[[100, 500], [500, 505], [900, 500]], [[500, 100], [500, 900]]];
const glyph = (codes: number[], strokes = cross) => ({ codes, data: encodeGlyph(strokesToContours(strokes, 46)) });

describe("輪郭", () => {
  it("交差する線は1つの輪郭にまとまる", () => expect(strokesToContours(cross, 46)).toHaveLength(1));
  it("閉じた線には内側の輪郭ができる", () => {
    const ring: Stroke[] = [Array.from({ length: 41 }, (_, i) => [Math.round(500 + 300 * Math.cos(i * Math.PI / 20)), Math.round(500 + 300 * Math.sin(i * Math.PI / 20))])];
    expect(strokesToContours(ring, 46)).toHaveLength(2);
  });
  it("点だけでも丸になる", () => expect(contoursToSvgPath(strokesToContours([[[500, 500]]], 46))).toMatch(/^M.*Z$/));
});

describe("フォント", () => {
  it("書き出して読み戻せる", () => {
    const a = glyph([0x41, 0xff21]), b = glyph([0x3042]);
    const back = readFont(buildFont([b, a], { version: "test" }).buffer as ArrayBuffer);
    expect(back).toEqual([a, b]);
  });
  it("重ねると自分の字が優先される", () => {
    const other = glyph([0x3042], [[[1, 1], [900, 900]]]);
    const merged = mergeGlyphs([glyph([0x3042]), glyph([0x3044])], [other]);
    expect(merged).toHaveLength(2);
    expect(merged.find((g) => g.codes[0] === 0x3042)).toBe(other);
  });
  it("全文字が埋まっても作れる", () => {
    const font = buildFont(characters.map((c) => glyph(c.codes)), { version: "test" });
    expect(readFont(font.buffer as ArrayBuffer)).toHaveLength(characters.length);
  });
});

describe("文字一覧", () => {
  it("文字コードが重複しない", () => {
    const codes = characters.flatMap((c) => c.codes);
    expect(new Set(codes).size).toBe(codes.length);
  });
  it("単語例にその文字が入っている", () => {
    for (const c of characters) {
      if (c.kind === "symbol") expect(c.name, c.char).toBeTruthy();
      else { expect(c.words.length, c.char).toBeGreaterThan(0); for (const w of c.words) expect(w).toContain(c.char); }
    }
  });
});

it("おかしな投稿を断る", () => {
  expect(validateStrokes(cross)).toBeNull();
  for (const bad of [[], null, [[]], [[[1, 2, 3]]], [[[0, 1001]]], [[[0.5, 1]]], [[["1", 2]]], Array(301).fill([[1, 1]])]) expect(validateStrokes(bad)).toBeTruthy();
});
