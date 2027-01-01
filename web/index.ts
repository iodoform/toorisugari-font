import { charToCode, codeToChar, type CharacterInfo, type Stroke } from "../src/shared/types.ts";
import { $, api, el, loadCharacters, loadLatestFont, ownFont, ownGlyphs, useFont } from "./common.ts";

const TITLE = "通りすがりフォント";
const fontData = loadLatestFont(), todayData = api<{ glyphs: { code: string; strokes: Stroke[] }[] }>("/api/waiting");
fontData.catch(() => {}); // 失敗は、下で使うときに扱う
todayData.catch(() => {});
const [characters, status] = await Promise.all([
  loadCharacters(),
  api<{ version: string | null; registered: string[]; waiting: string[] }>("/api/characters").catch(() => ({ version: null, registered: [], waiting: [] })),
]);
// リリース前の字も、一覧とタイトルにはすぐ出すので、登録済みとして扱う
const registered = new Set([...status.registered, ...status.waiting]), waiting = new Set(status.waiting);
/** 投稿された字で表示できる文字。フォントの用意ができるまでは、登録済みでも灰色の見本のままにする */
const ready = new Set<string>();

const search = $<HTMLInputElement>("search"), filter = $<HTMLSelectElement>("filter");
const isRegistered = (c: CharacterInfo) => registered.has(charToCode(c.char));
const cells = characters.map((c) => ({ c, cell: el("a", { href: `/char?c=${charToCode(c.char)}` }, c.char) }));

function paint() {
  for (const { c, cell } of cells) {
    cell.className = ready.has(charToCode(c.char)) ? "cell glyph" : "cell mincho none";
    cell.setAttribute("aria-label", `${c.name ?? c.char}${isRegistered(c) ? "" : "（未登録）"}`);
  }
}

function matches(c: CharacterInfo, query: string) {
  if (filter.value === "none" && isRegistered(c)) return false;
  if (filter.value === "done" && !isRegistered(c)) return false;
  if (!query) return true;
  return [...query].some((q) => c.codes.includes(q.codePointAt(0)!)) || (c.name?.includes(query) ?? false);
}

function render() {
  const shown = cells.filter(({ c }) => matches(c, search.value.trim()));
  const chunks: HTMLElement[] = [];
  for (let i = 0; i < shown.length; i += 100) {
    chunks.push(el("div", { className: "chunk" }, ...shown.slice(i, i + 100).map(({ cell }) => cell)));
  }
  const last = chunks.at(-1);
  if (last) last.style.containIntrinsicSize = `auto ${Math.ceil(last.childElementCount / 10) * 72}px`;
  $("grid").replaceChildren(...chunks);
  $("message").textContent = shown.length ? "" : "見つかりません";
}
search.addEventListener("input", render);
filter.addEventListener("change", render);
// あとから出すと一覧が下にずれるので、一覧と同時に出す
$("download").hidden = !status.version;
paint();
render();

$("random").addEventListener("click", () => {
  const rest = characters.filter((c) => !isRegistered(c) && !waiting.has(charToCode(c.char)));
  const from = rest.length ? rest : characters;
  location.href = `/char?c=${charToCode(from[Math.floor(Math.random() * from.length)].char)}`;
});

/** 用意できたフォントの字から、一覧に出す */
function show(codes: string[]) {
  for (const code of codes) { registered.add(code); ready.add(code); }
  paint();
}

async function showLatest() {
  const font = await fontData;
  if (!font) return;
  $("download").hidden = false;
  await useFont("Toorisugari", font);
  show(status.registered);
}

async function showToday() {
  const { glyphs } = await todayData;
  if (!glyphs.length) return;
  await useFont("Live", await ownFont(glyphs.map((g) => ({ char: codeToChar(g.code), strokes: g.strokes })), characters));
  show(glyphs.map((g) => g.code));
}

async function showMine() {
  const own = ownGlyphs().filter((g) => TITLE.includes(g.char));
  if (own.length) await useFont("Mine", await ownFont(own, characters));
}

// どれかが失敗しても、ほかの字は出す
await Promise.allSettled([showLatest(), showToday(), showMine()]);
