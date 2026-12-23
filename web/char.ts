import { codeToChar, type Stroke } from "../src/shared/types.ts";
import { $, api, config, el, loadCharacters, loadLatestFont, saveOwnGlyph, strokesSvg, useFont, versionLabel } from "./common.ts";
import { createPad } from "./pad.ts";

const code = new URLSearchParams(location.search).get("c") ?? "";
const message = (text: string) => { $("message").textContent = text; };
const info = (await loadCharacters()).find((c) => /^[0-9A-F]{4,5}$/.test(code) && c.char === codeToChar(code));

if (!info) {
  $("pad").hidden = $("send").hidden = true;
  message("この文字は対象ではありません。");
} else {
  const { char } = info;
  document.title = `${char}｜通りすがりフォント`;
  $("name").textContent = `「${char}」を書く`;
  $("words").append(...(info.name ? [info.name] : info.words).map((w) => el("span", {}, w)));
  $("sample").textContent = char;
  loadLatestFont().then((f) => useFont("Toorisugari", f)).catch(() => {});

  const send = $<HTMLButtonElement>("send");
  const pad = createPad($<HTMLCanvasElement>("canvas"), () => config.strokeWidth, () => { send.disabled = false; });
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
    return el("li", {}, strokesSvg(h.strokes, `${versionLabel(h.version)}の「${char}」`), el("small", {}, versionLabel(h.version)), button);
  }));
}
