/**
 * TrueTypeフォント（.ttf）の書き出しと、自分で書き出したフォントの読み込み。
 * 全角幅・輪郭のみという単純なフォントなので、必要な表だけを直接組み立てる。
 */
import { ASCENT, DESCENT, type Contour } from "./outline.ts";
import { EM } from "./types.ts";

export interface FontGlyph { codes: number[]; data: Uint8Array }
export interface FontOptions { version: string; familyName?: string; familyNameJa?: string }

class Writer {
  private bytes: number[] = [];
  get length() { return this.bytes.length; }
  u8(v: number) { this.bytes.push(v & 255); return this; }
  u16(v: number) { this.bytes.push((v >> 8) & 255, v & 255); return this; }
  i16(v: number) { return this.u16(v & 0xffff); }
  u32(v: number) { return this.u16(Math.floor(v / 65536) & 0xffff).u16(v % 65536); }
  tag(s: string) { for (const c of s) this.u8(c.charCodeAt(0)); return this; }
  raw(b: ArrayLike<number>) { for (let i = 0; i < b.length; i++) this.bytes.push(b[i]); return this; }
  done() { return Uint8Array.from(this.bytes); }
}

/** 輪郭をglyf表の1文字分のデータにする */
export function encodeGlyph(contours: Contour[]): Uint8Array {
  const points = contours.flat();
  if (points.length === 0) return new Uint8Array(0);
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const w = new Writer();
  w.i16(contours.length).i16(Math.min(...xs)).i16(Math.min(...ys)).i16(Math.max(...xs)).i16(Math.max(...ys));
  let end = -1;
  for (const c of contours) w.u16((end += c.length));
  w.u16(0); // ヒント命令なし
  const flags: number[] = [], bx = new Writer(), by = new Writer();
  let px = 0, py = 0;
  for (const p of points) {
    let flag = p.on ? 1 : 0;
    const dx = p.x - px, dy = p.y - py;
    if (dx === 0) flag |= 0x10;
    else if (Math.abs(dx) < 256) { flag |= 2 | (dx > 0 ? 0x10 : 0); bx.u8(Math.abs(dx)); }
    else bx.i16(dx);
    if (dy === 0) flag |= 0x20;
    else if (Math.abs(dy) < 256) { flag |= 4 | (dy > 0 ? 0x20 : 0); by.u8(Math.abs(dy)); }
    else by.i16(dy);
    flags.push(flag);
    px = p.x; py = p.y;
  }
  for (let i = 0; i < flags.length;) {
    let run = 1;
    while (i + run < flags.length && flags[i + run] === flags[i] && run < 256) run++;
    if (run > 1) w.u8(flags[i] | 8).u8(run - 1); else w.u8(flags[i]);
    i += run;
  }
  w.raw(bx.done()).raw(by.done());
  while (w.length % 4) w.u8(0);
  return w.done();
}

const checksum = (b: Uint8Array) => {
  let sum = 0;
  for (let i = 0; i < b.length; i += 4) {
    sum = (sum + (((b[i] << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0)) >>> 0)) >>> 0;
  }
  return sum;
};

const BLANKS = [0x20, 0xa0, 0x3000];

export function buildFont(input: FontGlyph[], options: FontOptions): Uint8Array {
  const family = options.familyName ?? "Toorisugari Font";
  const familyJa = options.familyNameJa ?? "通りすがりフォント";

  // 0番は「字がない」印の四角、1番は空白
  const box = (a: number, b: number, reverse: boolean): Contour => {
    const c = [[a, a - 120], [a, 1000 - a - 120], [b, 1000 - a - 120], [b, a - 120]]
      .map(([x, y]) => ({ x, y, on: true }));
    return reverse ? c.reverse() : c;
  };
  const glyphs: Uint8Array[] = [encodeGlyph([box(80, 920, false), box(120, 880, true)]), new Uint8Array(0)];
  const cmap = new Map<number, number>(BLANKS.map((c) => [c, 1]));
  const sorted = [...input].filter((g) => g.data.length > 0).sort((a, b) => a.codes[0] - b.codes[0]);
  for (const g of sorted) {
    for (const code of g.codes) cmap.set(code, glyphs.length);
    glyphs.push(g.data);
  }
  const n = glyphs.length;

  let maxPoints = 0, maxContours = 0, xMin = 0, yMin = 0, xMax = 0, yMax = 0, minLsb = EM, minRsb = EM, maxExtent = 0;
  const lsbs = glyphs.map((g) => {
    if (g.length === 0) return 0;
    const v = new DataView(g.buffer, g.byteOffset, g.byteLength);
    const contours = v.getInt16(0), x0 = v.getInt16(2), x1 = v.getInt16(6);
    maxContours = Math.max(maxContours, contours);
    maxPoints = Math.max(maxPoints, v.getUint16(10 + (contours - 1) * 2) + 1);
    xMin = Math.min(xMin, x0); yMin = Math.min(yMin, v.getInt16(4));
    xMax = Math.max(xMax, x1); yMax = Math.max(yMax, v.getInt16(8));
    minLsb = Math.min(minLsb, x0); minRsb = Math.min(minRsb, EM - x1); maxExtent = Math.max(maxExtent, x1);
    return x0;
  });

  const tables: Record<string, Uint8Array> = {};
  const revision = 1;
  const seconds = 2082844800 + Math.floor(Date.UTC(2026, 11, 23) / 1000);

  tables.head = new Writer().u32(0x10000).u32(revision * 65536).u32(0).u32(0x5f0f3cf5).u16(0x000b).u16(EM)
    .u32(0).u32(seconds).u32(0).u32(seconds).i16(xMin).i16(yMin).i16(xMax).i16(yMax)
    .u16(0).u16(8).i16(2).i16(1).i16(0).done();
  tables.hhea = new Writer().u32(0x10000).i16(ASCENT).i16(DESCENT).i16(0).u16(EM).i16(minLsb).i16(minRsb)
    .i16(maxExtent).i16(1).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).u16(n).done();
  tables.maxp = new Writer().u32(0x10000).u16(n).u16(maxPoints).u16(maxContours).u16(0).u16(0).u16(2)
    .u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).done();
  const hmtx = new Writer();
  for (const lsb of lsbs) hmtx.u16(EM).i16(lsb);
  tables.hmtx = hmtx.done();

  const loca = new Writer();
  let at = 0;
  for (const g of glyphs) { loca.u32(at); at += g.length; }
  loca.u32(at);
  tables.loca = loca.done();
  const glyf = new Uint8Array(at);
  at = 0;
  for (const g of glyphs) { glyf.set(g, at); at += g.length; }
  tables.glyf = glyf;

  tables.cmap = encodeCmap([...cmap].sort((a, b) => a[0] - b[0]));

  // 行の高さは常に1文字分（typoの値を使う印を付ける）。「y」などマスの外に出る字がWindowsで
  // 切れないよう、描画範囲を表すwinの値だけを実際の字に合わせて広げる
  const codes = [...cmap.keys()].sort((a, b) => a - b);
  tables["OS/2"] = new Writer().u16(4).i16(EM).u16(400).u16(5).u16(0)
    .i16(650).i16(600).i16(0).i16(75).i16(650).i16(600).i16(0).i16(350).i16(50).i16(280).i16(0)
    .raw([3, 0, 5, 9, 0, 0, 0, 0, 0, 0])
    .u32(0b11).u32((1 << 16) | (1 << 17) | (1 << 27)).u32(0).u32(0).tag("NONE").u16(0xc0)
    .u16(Math.min(codes[0], 0xffff)).u16(Math.min(codes[codes.length - 1], 0xffff))
    .i16(ASCENT).i16(DESCENT).i16(0).u16(Math.max(ASCENT, yMax)).u16(Math.max(-DESCENT, -yMin))
    .u32(1 | (1 << 17)).u32(0).i16(500).i16(740).u16(0).u16(0x20).u16(1).done();

  const ps = family.replace(/\s/g, "");
  tables.name = encodeNames(
    [[0, "CC0 1.0 Universal"], [1, family], [2, "Regular"], [3, `${ps}-Regular ${options.version}`],
     [4, family], [5, `Version ${revision}.000; ${options.version}`], [6, `${ps}-Regular`],
     [13, "This font is dedicated to the public domain under CC0 1.0 Universal."],
     [14, "https://creativecommons.org/publicdomain/zero/1.0/"]],
    [[1, familyJa], [2, "Regular"], [4, familyJa]],
  );
  tables.post = new Writer().u32(0x30000).u32(0).i16(-75).i16(50).u32(1).u32(0).u32(0).u32(0).u32(0).done();

  const tags = Object.keys(tables).sort();
  const count = tags.length, log = Math.floor(Math.log2(count));
  const header = new Writer().u32(0x10000).u16(count).u16(16 << log).u16(log).u16(count * 16 - (16 << log));
  let offset = 12 + count * 16;
  for (const tag of tags) {
    header.tag(tag).u32(checksum(tables[tag])).u32(offset).u32(tables[tag].length);
    offset += (tables[tag].length + 3) & ~3;
  }
  const out = new Uint8Array(offset);
  out.set(header.done());
  offset = 12 + count * 16;
  let headAt = 0;
  for (const tag of tags) {
    if (tag === "head") headAt = offset;
    out.set(tables[tag], offset);
    offset += (tables[tag].length + 3) & ~3;
  }
  new DataView(out.buffer).setUint32(headAt + 8, (0xb1b0afba - checksum(out)) >>> 0);
  return out;
}

/** 対象文字はすべてU+FFFF以下なので、互換性の高い形式4を使う */
function encodeCmap(entries: [number, number][]): Uint8Array {
  const segs: { start: number; end: number; delta: number }[] = [];
  for (const [code, gid] of entries) {
    if (code >= 0xffff) throw new Error(`対応していない文字コードです: U+${code.toString(16)}`);
    const last = segs[segs.length - 1];
    if (last && code === last.end + 1 && gid - code === last.delta) last.end = code;
    else segs.push({ start: code, end: code, delta: gid - code });
  }
  segs.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const n = segs.length, log = Math.floor(Math.log2(n));
  const sub = new Writer().u16(4).u16(16 + n * 8).u16(0).u16(n * 2).u16(2 << log).u16(log).u16(n * 2 - (2 << log));
  for (const s of segs) sub.u16(s.end);
  sub.u16(0);
  for (const s of segs) sub.u16(s.start);
  for (const s of segs) sub.i16(s.delta);
  for (let i = 0; i < n; i++) sub.u16(0);
  return new Writer().u16(0).u16(2).u16(0).u16(3).u32(20).u16(3).u16(1).u32(20).raw(sub.done()).done();
}

function encodeNames(en: [number, string][], ja: [number, string][]): Uint8Array {
  const records = [...en.map((r) => [0x409, ...r] as const), ...ja.map((r) => [0x411, ...r] as const)]
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const strings = new Writer(), w = new Writer().u16(0).u16(records.length).u16(6 + records.length * 12);
  for (const [lang, id, text] of records) {
    w.u16(3).u16(1).u16(lang).u16(id).u16(text.length * 2).u16(strings.length);
    for (let i = 0; i < text.length; i++) strings.u16(text.charCodeAt(i));
  }
  return w.raw(strings.done()).done();
}

/** buildFontが書き出したフォントを読み、文字ごとのデータに戻す */
export function readFont(buffer: ArrayBuffer): FontGlyph[] {
  const v = new DataView(buffer);
  const at: Record<string, number> = {};
  for (let i = 0; i < v.getUint16(4); i++) {
    const r = 12 + i * 16;
    at[String.fromCharCode(v.getUint8(r), v.getUint8(r + 1), v.getUint8(r + 2), v.getUint8(r + 3))] = v.getUint32(r + 8);
  }
  const sub = at.cmap + v.getUint32(at.cmap + 8);
  if (v.getUint16(sub) !== 4) throw new Error("読み込めないフォントです");
  const n2 = v.getUint16(sub + 6);
  const byGlyph = new Map<number, number[]>();
  for (let i = 0; i < n2; i += 2) {
    const end = v.getUint16(sub + 14 + i), start = v.getUint16(sub + 16 + n2 + i), delta = v.getUint16(sub + 16 + n2 * 2 + i);
    if (start === 0xffff) break;
    for (let code = start; code <= end; code++) {
      const gid = (code + delta) & 0xffff;
      byGlyph.set(gid, [...(byGlyph.get(gid) ?? []), code]);
    }
  }
  const out: FontGlyph[] = [];
  for (const [gid, codes] of byGlyph) {
    const from = v.getUint32(at.loca + gid * 4), to = v.getUint32(at.loca + gid * 4 + 4);
    if (to > from) out.push({ codes, data: new Uint8Array(buffer.slice(at.glyf + from, at.glyf + to)) });
  }
  return out;
}

/** 元のフォントに字を重ねる。同じ文字コードは後から渡した字が勝つ */
export function mergeGlyphs(base: FontGlyph[], own: FontGlyph[]): FontGlyph[] {
  const taken = new Set(own.flatMap((g) => g.codes));
  return [...base.filter((g) => !g.codes.some((c) => taken.has(c))), ...own];
}
