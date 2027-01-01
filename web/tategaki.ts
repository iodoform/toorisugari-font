/** 縦書きの文章を、はがきの中央に配置する。フォントに縦書き用の字形がないので、字の向きと位置も自分で決める */

export const CARD = { width: 1181, height: 1748 }; // はがきを300dpiで印刷する大きさ
/** 本文を置ける範囲（はがきの中央）。下の余白には「通りすがりフォント」を入れる */
const AREA = { left: 110, top: 174, width: 961, height: 1400 };
const MAX_SIZE = 130, MIN_SIZE = 44, COMFORTABLE = 72;
const PITCH = 1.6; // 行の間隔（字の大きさに対する比）

const SMALL_KANA = "ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ";
const OPENING = "「『（(【〈《〔［[｛{｟“‘〝«‹≪";
const CLOSING = "」』）)】〉》〕］]｝}｠”’〟»›≫";
const COMMA = "、。，．,.";
const LINES = "ー〜～―—–‐‑‒−－-…‥＝=~_＿|｜‖";
/** 90度回す字 */
export const ROTATED = new Set(OPENING + CLOSING + LINES + "：:");
/** 右上へ寄せる量（字の大きさに対する比） */
export const shiftOf = (char: string) => COMMA.includes(char) ? 0.62 : SMALL_KANA.includes(char) ? 0.12 : 0;

const NOT_FIRST = new Set(COMMA + CLOSING + SMALL_KANA + "ー〜～…‥ゝゞヽヾ々！？!?・：；:;゛゜");
const NOT_LAST = new Set(OPENING);
const TOGETHER = new Set("…‥―—");

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
export const splitChars = (text: string) => [...segmenter.segment(text.normalize("NFC"))].map((s) => s.segment);

/** 1行を、rows字ずつの行に折り返す。行頭と行末に来てはいけない字は、前の字ごと次の行へ送る */
export function wrap(chars: string[], rows: number): string[][] {
  const out: string[][] = [];
  let from = 0;
  while (chars.length - from > rows) {
    const bad = (i: number) => NOT_FIRST.has(chars[i]) || NOT_LAST.has(chars[i - 1]) || (TOGETHER.has(chars[i]) && chars[i] === chars[i - 1]);
    let to = from + rows;
    while (to > from + 1 && bad(to)) to--;
    if (bad(to)) to = from + rows; // 送りきれないときは、そのまま折り返す
    out.push(chars.slice(from, to));
    from = to;
  }
  out.push(chars.slice(from));
  return out;
}

export interface Layout { size: number; cells: { char: string; x: number; y: number }[] }

/** 字の大きさを決めて中央に置く。いちばん小さくしても入らなければnull */
export function layout(text: string): Layout | null {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\s+$/, "").split("\n").map(splitChars);
  const longest = Math.max(...lines.map((l) => l.length));
  const at = (size: number, allowWrap: boolean): string[][] | null => {
    const rows = Math.floor(AREA.height / size), most = Math.floor((AREA.width / size - 1) / PITCH) + 1;
    if ((!allowWrap && longest > rows) || lines.length > most) return null;
    const columns = lines.flatMap((l) => wrap(l, rows));
    return columns.length <= most ? columns : null;
  };
  // 読みやすい大きさで済むなら、書いた人の改行だけで収める。だめなら折り返して、なるべく大きくする
  for (const [smallest, allowWrap] of [[COMFORTABLE, false], [MIN_SIZE, true]] as const) {
    for (let size = MAX_SIZE; size >= smallest; size--) {
      const columns = at(size, allowWrap);
      if (!columns) continue;
      const width = size * (1 + (columns.length - 1) * PITCH), height = size * Math.max(...columns.map((c) => c.length));
      const right = AREA.left + (AREA.width + width) / 2, top = AREA.top + (AREA.height - height) / 2;
      return { size, cells: columns.flatMap((column, i) => column.map((char, j) => ({ char, x: right - size - i * size * PITCH, y: top + j * size }))) };
    }
  }
  return null;
}

/** oldをnextに変えたとき、入りきらない分を、書き足したところの終わりから削る */
export function fit(old: string, next: string): { text: string; caret: number } {
  if (layout(next)) return { text: next, caret: -1 };
  let head = 0, tail = 0;
  while (head < old.length && head < next.length && old[head] === next[head]) head++;
  while (tail < old.length - head && tail < next.length - head && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const added = splitChars(next.slice(head, next.length - tail)), rest = next.slice(next.length - tail);
  const make = (n: number) => next.slice(0, head) + added.slice(0, n).join("") + rest;
  let low = 0, high = added.length;
  while (low < high) { const mid = (low + high + 1) >> 1; if (layout(make(mid))) low = mid; else high = mid - 1; }
  return layout(make(low)) ? { text: make(low), caret: make(low).length - rest.length } : { text: old, caret: head };
}

/** 1字を、左上が(x, y)で1辺がsizeのマスに描く。書体は先にctx.fontで指定しておく */
export function drawChar(ctx: CanvasRenderingContext2D, char: string, x: number, y: number, size: number) {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.translate(x + size / 2, y + size / 2);
  if (ROTATED.has(char)) ctx.rotate(Math.PI / 2);
  let dx = 0, dy = 0;
  const shift = shiftOf(char) * size;
  if (shift) {
    // 手書きの句読点は大きさも位置もまちまちなので、マスから出ないところまで寄せる
    const m = ctx.measureText(char), edge = size * 0.46;
    dx = Math.max(0, Math.min(shift, edge - m.actualBoundingBoxRight));
    dy = -Math.max(0, Math.min(shift, edge + size * 0.38 - m.actualBoundingBoxAscent));
  }
  ctx.fillText(char, dx, size * 0.38 + dy);
  ctx.restore();
}
