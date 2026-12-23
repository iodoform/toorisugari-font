import { mergeGlyphs, readFont, buildFont } from "../src/shared/font.ts";
import type { Stroke } from "../src/shared/types.ts";
import { $, api, el, loadCharacters, loadLatestFont, ownGlyphs, saveOwnGlyph, saveFile, strokesSvg, toFontGlyphs } from "./common.ts";

const message = (text: string) => { $("message").textContent = text; };
let own = ownGlyphs();

// 筐体のQRコードから開かれたときは、その字を加える
const id = new URLSearchParams(location.search).get("s");
if (id) {
  try {
    const s = await api<{ id: string; character: string; createdAt: number; strokes: Stroke[] }>(`/api/submissions/${encodeURIComponent(id)}`);
    own = saveOwnGlyph({ id: s.id, char: s.character, strokes: s.strokes, createdAt: s.createdAt });
  } catch (e) { message((e as Error).message); }
}

$("lead").textContent = own.length ? "最新のフォントに、次の字を入れてダウンロードできます。" : "まだ自分の字がありません。文字を選んで書くと、ここに入ります。";
$("mine").append(...own.map((g) => el("li", {}, strokesSvg(g.char, g.strokes))));

const button = $<HTMLButtonElement>("download");
button.disabled = own.length === 0;
button.addEventListener("click", async () => {
  button.disabled = true;
  message("フォントを作っています。");
  try {
    const [latest, characters] = await Promise.all([loadLatestFont(), loadCharacters()]);
    const date = new Date().toLocaleDateString("sv-SE").replaceAll("-", ".");
    saveFile(buildFont(mergeGlyphs(latest ? readFont(latest) : [], toFontGlyphs(own, characters)), { version: `${date}+own` }), "ToorisugariFont.ttf");
    message("");
  } catch { message("フォントを作れませんでした。時間をおいて試してください。"); }
  button.disabled = false;
});
