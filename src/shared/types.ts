/** 座標はマスを 1000×1000 とした整数。左上が原点。上下にはみ出す文字（Areaを参照）では、範囲が上下に広がる。 */
export type Point = [number, number];
export type Stroke = Point[];

export interface CharacterInfo {
  /** 代表の文字。英数字は半角側 */
  char: string;
  kind: "latin" | "symbol" | "hiragana" | "katakana" | "kanji";
  /** 同じ字を割り当てる文字コード（半角・全角など） */
  codes: number[];
  /** 単語例。記号では空 */
  words: string[];
  /** 記号の名前 */
  name?: string;
  /** 「Å」のように上にはみ出す文字で、書く欄を上に広げる量 */
  top?: number;
  /** 「y」のように下にはみ出す文字で、書く欄を下に広げる量 */
  bottom?: number;
}

/** 書く欄を、マスの上と下に広げる量 */
export type Area = readonly [top: number, bottom: number];
export const SQUARE: Area = [0, 0];

export const EM = 1000;

/** 文字 → URLやDBで使うコード（例: "3042"） */
export const charToCode = (char: string) =>
  char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");
export const codeToChar = (code: string) => String.fromCodePoint(parseInt(code, 16));

const MAX_STROKES = 300;
const MAX_POINTS = 6000;

/** 投稿されたストロークの検査。問題がなければ null、あれば理由を返す */
export function validateStrokes(value: unknown, [top, bottom]: Area = SQUARE): string | null {
  if (!Array.isArray(value) || value.length === 0) return "何も書かれていません";
  if (value.length > MAX_STROKES) return "線が多すぎます";
  let points = 0;
  for (const stroke of value) {
    if (!Array.isArray(stroke) || stroke.length === 0) return "線の形式が正しくありません";
    points += stroke.length;
    if (points > MAX_POINTS) return "データが大きすぎます";
    for (const p of stroke) {
      if (!Array.isArray(p) || p.length !== 2) return "座標の形式が正しくありません";
      const [x, y] = p;
      if (!Number.isInteger(x) || !Number.isInteger(y)) return "座標の形式が正しくありません";
      if (x < 0 || x > EM || y < -top || y > EM + bottom) return "座標が範囲外です";
    }
  }
  return null;
}
