import { charToCode, codeToChar, type CharacterInfo, type Stroke } from "../src/shared/types.ts";
import { $, api, el, loadCharacters, loadLatestFont, ownFont, ownGlyphs, useFont } from "./common.ts";

const TITLE = "通りすがりフォント";
const [characters, status, today, font] = await Promise.all([
  loadCharacters(),
  api<{ registered: string[]; waiting: string[] }>("/api/characters").catch(() => ({ registered: [], waiting: [] })),
  api<{ glyphs: { code: string; strokes: Stroke[] }[] }>("/api/waiting").catch(() => ({ glyphs: [] })),
  loadLatestFont().catch(() => null),
]);
const live = today.glyphs.map((g) => ({ id: "", char: codeToChar(g.code), strokes: g.strokes, createdAt: 0 }));
// リリース前の字も、一覧とタイトルにはすぐ出すので、登録済みとして扱う
const registered = new Set([...status.registered, ...today.glyphs.map((g) => g.code)]), waiting = new Set(status.waiting);
$("download").hidden = !font;

const own = ownGlyphs().filter((g) => TITLE.includes(g.char));
await Promise.all([useFont("Toorisugari", font), live.length ? useFont("Live", ownFont(live, characters)) : null, own.length ? useFont("Mine", ownFont(own, characters)) : null]);

const search = $<HTMLInputElement>("search"), filter = $<HTMLSelectElement>("filter");
const isRegistered = (c: CharacterInfo) => registered.has(charToCode(c.char));

function matches(c: CharacterInfo, query: string) {
  if (filter.value === "none" && isRegistered(c)) return false;
  if (filter.value === "done" && !isRegistered(c)) return false;
  if (!query) return true;
  return [...query].some((q) => c.codes.includes(q.codePointAt(0)!)) || (c.name?.includes(query) ?? false);
}

function render() {
  const shown = characters.filter((c) => matches(c, search.value.trim()));
  const chunks: HTMLElement[] = [];
  for (let i = 0; i < shown.length; i += 100) {
    chunks.push(el("div", { className: "chunk" }, ...shown.slice(i, i + 100).map((c) => {
      const done = isRegistered(c);
      const cell = el("a", { className: done ? "cell glyph" : "cell mincho none", href: `/char?c=${charToCode(c.char)}` }, c.char);
      cell.setAttribute("aria-label", `${c.name ?? c.char}${done ? "" : "（未登録）"}`);
      return cell;
    })));
  }
  const last = chunks.at(-1);
  if (last) last.style.containIntrinsicSize = `auto ${Math.ceil(last.childElementCount / 10) * 72}px`;
  $("grid").replaceChildren(...chunks);
  $("message").textContent = shown.length ? "" : "見つかりません";
}
search.addEventListener("input", render);
filter.addEventListener("change", render);
render();

$("random").addEventListener("click", () => {
  const rest = characters.filter((c) => !isRegistered(c) && !waiting.has(charToCode(c.char)));
  const from = rest.length ? rest : characters;
  location.href = `/char?c=${charToCode(from[Math.floor(Math.random() * from.length)].char)}`;
});
