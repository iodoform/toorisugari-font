import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildFont, encodeGlyph, mergeGlyphs, readFont } from "../src/shared/font.ts";
import { contoursToSvgPath, strokesToContours } from "../src/shared/outline.ts";
import { CARD, fit, layout, splitChars, wrap } from "../web/tategaki.ts";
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
  it("点を間引いても、線の太さと曲がりが保たれる", () => {
    const arc: Stroke = Array.from({ length: 200 }, (_, i) => [Math.round(500 + 300 * Math.cos(i * Math.PI / 199)), Math.round(500 + 300 * Math.sin(i * Math.PI / 199))]);
    for (const p of strokesToContours([arc], 46).flat()) {
      const y = 880 - p.y;
      const d = y >= 500 ? Math.abs(Math.hypot(p.x - 500, y - 500) - 300) : Math.min(Math.hypot(p.x - 200, y - 500), Math.hypot(p.x - 800, y - 500));
      expect(Math.abs(d - 23)).toBeLessThan(3);
    }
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

describe("試し書き", () => {
  const columns = (text: string, rows: number) => wrap(splitChars(text), rows).map((c) => c.join(""));
  it("句読点と閉じかっこは行頭に、開きかっこは行末に来ない", () => {
    expect(columns("あいうえ。お", 4)).toEqual(["あいう", "え。お"]);
    expect(columns("あいう「え」", 4)).toEqual(["あいう", "「え」"]);
    expect(columns("。。。。。。", 4)).toEqual(["。。。。", "。。"]);
  });
  it("改行したとおりに、中央に置く", () => {
    const { size, cells } = layout("あい\nうえ")!;
    expect(cells.map((c) => c.char).join("")).toBe("あいうえ");
    expect(cells[0].x).toBeGreaterThan(cells[2].x);
    expect(cells[0].y).toBe(cells[2].y);
    expect(cells[0].x + size + cells[2].x).toBeCloseTo(CARD.width);
    expect(cells[0].y + cells[1].y + size).toBeCloseTo(CARD.height);
  });
  it("入りきらない分だけを、書き足したところから削る", () => {
    const { text } = fit("", "あ".repeat(5000));
    expect(text.length).toBeGreaterThan(300);
    expect(layout(text + "あ")).toBeNull();
    const middle = fit(text, text.slice(0, 5) + "い".repeat(9) + text.slice(5));
    expect(middle).toEqual({ text, caret: 5 });
    expect(layout("")).toBeTruthy();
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

it("下にはみ出す字も、行の高さを変えずに入る", () => {
  const tail: Stroke[] = [[[500, 400], [400, 1190]]];
  expect(validateStrokes(tail)).toBeTruthy();
  expect(validateStrokes(tail, [0, 200])).toBeNull();
  expect(validateStrokes([[[500, -100]]], [120, 0])).toBeNull();
  const font = buildFont([glyph([0x79], tail)], { version: "test" });
  const v = new DataView(font.buffer as ArrayBuffer);
  const table = (tag: string) => { for (let i = 0; ; i++) { const r = 12 + i * 16; if (String.fromCharCode(...font.slice(r, r + 4)) === tag) return v.getUint32(r + 8); } };
  const os2 = table("OS/2"), hhea = table("hhea");
  expect([v.getInt16(hhea + 4), v.getInt16(hhea + 6), v.getInt16(os2 + 68), v.getInt16(os2 + 70)]).toEqual([880, -120, 880, -120]);
  expect(v.getUint16(os2 + 76)).toBeGreaterThan(320);
  expect(v.getUint16(os2 + 62) & 0x80).toBeTruthy();
  expect(readFont(font.buffer as ArrayBuffer)).toEqual([glyph([0x79], tail)]);
});

it("おかしな投稿を断る", () => {
  expect(validateStrokes(cross)).toBeNull();
  for (const bad of [[], null, [[]], [[[1, 2, 3]]], [[[0, 1001]]], [[[0.5, 1]]], [[["1", 2]]], Array(301).fill([[1, 1]])]) expect(validateStrokes(bad)).toBeTruthy();
});
