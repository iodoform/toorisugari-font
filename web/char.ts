import { AREAS } from "../src/generated/characters.ts";
import { codeToChar, SQUARE, type Stroke } from "../src/shared/types.ts";
import { $, api, config, el, loadCharacters, loadLatestFont, loadToday, ownFont, saveOwnGlyph, strokesSvg, useFont, versionLabel } from "./common.ts";
import { createPad } from "./pad.ts";

const code = new URLSearchParams(location.search).get("c") ?? "";
const message = (text: string) => { $("message").textContent = text; };
const characters = await loadCharacters();
const info = characters.find((c) => /^[0-9A-F]{4,5}$/.test(code) && c.char === codeToChar(code));

if (!info) {
  $("pad").hidden = $("send").hidden = true;
  message("この文字は対象ではありません。");
} else {
  const { char } = info;
  document.title = `${char}｜通りすがりフォント`;
  $("name").textContent = `「${char}」を書く`;
  const words = info.name ? [info.name] : info.words;
  $("words").append(...words.map((w) => el("span", {}, w)));
  $("sample").textContent = char;
  // 「y」のようにマスからはみ出す文字は、書く欄を上下に広げ、元のマスの端に線を引く
  const area = AREAS[char] ?? SQUARE, [top, bottom] = area, height = 1000 + top + bottom;
  $("pad").style.aspectRatio = `1000 / ${height}`;
  $("guide").setAttribute("viewBox", `0 ${-top} 1000 ${height}`);
  $("guide-v").setAttribute("d", `M500 ${-top}V${1000 + bottom}M0 500H1000`);
  $("guide-edge").setAttribute("d", `${top ? "M0 0H1000" : ""}${bottom ? "M0 1000H1000" : ""}`);
  loadLatestFont().then((f) => useFont("Toorisugari", f)).catch(() => {});
  // 単語例に出てくる字だけを変換する
  const used = new Set(words.join(""));
  const inWords = new Set(characters.filter((c) => c.codes.some((n) => used.has(String.fromCodePoint(n)))).map((c) => c.char));
  loadToday().then(async (today) => {
    const glyphs = today.filter((g) => inWords.has(g.char));
    if (glyphs.length) await useFont("Live", await ownFont(glyphs, characters));
  }).catch(() => {});

  const send = $<HTMLButtonElement>("send");
  const pad = createPad($<HTMLCanvasElement>("canvas"), () => config.strokeWidth, () => { send.disabled = false; }, area);
  const agree = $<HTMLDialogElement>("agree"), done = $<HTMLDialogElement>("done");
  send.addEventListener("click", () => agree.showModal());
  $("no").addEventListener("click", () => agree.close());
  $("close").addEventListener("click", () => done.close());
  $("yes").addEventListener("click", async () => {
    agree.close();
    send.disabled = true;
    message("送信しています。");
    const strokes = structuredClone(pad.strokes);
    try {
      const { id, createdAt } = await api<{ id: string; createdAt: number }>("/api/submissions", { body: { character: char, strokes, cc0Agreed: true } });
      saveOwnGlyph({ id, char, strokes, createdAt });
      ownFont([{ char, strokes }], characters).then((f) => useFont("Mine", f)).catch(() => {});
      message("");
      done.showModal();
    } catch (e) {
      send.disabled = false;
      message((e as Error).message);
    }
  });

  const { history } = await api<{ history: { id: string; version: string; strokes: Stroke[] }[] }>(`/api/characters/${code}`);
  $("past").hidden = history.length === 0;
  $("history").append(...history.map((h) => {
    const button = el("button", { type: "button", className: "text", textContent: "通報" });
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await api("/api/reports", { body: { submissionId: h.id } });
        button.textContent = "通報しました";
      } catch (e) { button.disabled = false; message((e as Error).message); }
    });
    return el("li", {}, strokesSvg(char, h.strokes, `${versionLabel(h.version)}の「${char}」`), el("small", {}, versionLabel(h.version)), button);
  }));
}
