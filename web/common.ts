import config from "../site.config.json";
import { encodeGlyph, type FontGlyph } from "../src/shared/font.ts";
import { contoursToSvgPath, strokesToContours } from "../src/shared/outline.ts";
import { AREAS } from "../src/generated/characters.ts";
import { type CharacterInfo, codeToChar, SQUARE, type Stroke } from "../src/shared/types.ts";

export { config };
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export async function api<T>(path: string, init?: { body: unknown }): Promise<T> {
  const res = await fetch(path, init && {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(init.body),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "通信に失敗しました。時間をおいて試してください");
  return data;
}

export const loadCharacters = (): Promise<CharacterInfo[]> => fetch("/characters.json").then((r) => r.json());

export async function loadLatestFont(): Promise<ArrayBuffer | null> {
  const res = await fetch("/api/fonts/latest");
  return res.ok ? res.arrayBuffer() : null;
}

/** まだリリースに入っていない、当日の字 */
export async function loadToday(): Promise<Pick<OwnGlyph, "char" | "strokes">[]> {
  const { glyphs } = await api<{ glyphs: { code: string; strokes: Stroke[] }[] }>("/api/waiting");
  return glyphs.map((g) => ({ char: codeToChar(g.code), strokes: g.strokes }));
}

/** 同じ名前の書体がすでにあれば、入れ替える */
export async function useFont(name: string, data: ArrayBuffer | Uint8Array | null) {
  if (!data) return;
  const face = await new FontFace(name, data as BufferSource).load();
  for (const old of [...document.fonts]) if (old.family === name) document.fonts.delete(old);
  document.fonts.add(face);
}

/** 自分が書いた字（または筐体のQRコードから受け取った字） */
export interface OwnGlyph { id: string; char: string; strokes: Stroke[]; createdAt: number }
const KEY = "own-glyphs";

export function ownGlyphs(): OwnGlyph[] {
  try {
    const { savedAt, items } = JSON.parse(localStorage.getItem(KEY) ?? "null") ?? {};
    if (Date.now() - savedAt < config.limits.browserKeepHours * 3_600_000) return items;
    localStorage.removeItem(KEY);
  } catch { /* 保存が使えないときは、何もない扱いにする */ }
  return [];
}

/** 同じ文字は、最後に書かれたものだけを残す */
export function saveOwnGlyph(glyph: OwnGlyph): OwnGlyph[] {
  const all = ownGlyphs(), old = all.find((g) => g.char === glyph.char);
  const items = old && old.createdAt > glyph.createdAt ? all : [...all.filter((g) => g !== old), glyph];
  try { localStorage.setItem(KEY, JSON.stringify({ savedAt: Date.now(), items })); } catch { /* 同上 */ }
  return items;
}

export function toFontGlyphs(own: OwnGlyph[], characters: CharacterInfo[]): FontGlyph[] {
  const codes = new Map(characters.map((c) => [c.char, c.codes]));
  return own.filter((g) => codes.has(g.char))
    .map((g) => ({ codes: codes.get(g.char)!, data: encodeGlyph(strokesToContours(g.strokes, config.strokeWidth)) }));
}

/** 画面に表示するためのフォントを、別スレッドで作る */
export function ownFont(own: Pick<OwnGlyph, "char" | "strokes">[], characters: CharacterInfo[]): Promise<Uint8Array> {
  const codes = new Map(characters.map((c) => [c.char, c.codes]));
  const worker = new Worker("/font-worker.js", { type: "module" });
  return new Promise<Uint8Array>((resolve, reject) => {
    worker.onmessage = (e) => resolve(e.data);
    worker.onerror = () => reject(new Error("フォントを作れませんでした"));
    worker.postMessage(own.filter((g) => codes.has(g.char)).map((g) => ({ codes: codes.get(g.char)!, strokes: g.strokes })));
  }).finally(() => worker.terminate());
}

export function strokesSvg(char: string, strokes: Stroke[], label = char): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
  const [top, bottom] = AREAS[char] ?? SQUARE;
  svg.setAttribute("viewBox", `0 ${-top} 1000 ${1000 + top + bottom}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  path.setAttribute("d", contoursToSvgPath(strokesToContours(strokes, config.strokeWidth)));
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  return svg;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export const versionLabel = (version: string) => {
  const [y, m, d] = version.split(".").map(Number);
  return `${y}年${m}月${d}日`;
};

export function saveFile(data: Uint8Array | Blob, name: string) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data as BlobPart], { type: "font/ttf" }));
  el("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
