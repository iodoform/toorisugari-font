import { $, loadCharacters, loadLatestFont, loadToday, ownFont, ownGlyphs, saveFile, useFont } from "./common.ts";
import { CARD, drawChar, fit, layout } from "./tategaki.ts";

const SIGNATURE = "通りすがりフォント", SIGNATURE_SIZE = 44;
const input = $<HTMLTextAreaElement>("text"), canvas = $<HTMLCanvasElement>("card"), save = $<HTMLButtonElement>("save");
const ctx = canvas.getContext("2d")!;
const font = (size: number) => `200 ${size}px "Mine", "Live", "Toorisugari", "Noto Serif JP", serif`;
canvas.width = CARD.width;
canvas.height = CARD.height;

let text = "", latest = 0;
async function draw() {
  const turn = ++latest, placed = layout(text)!;
  // 明朝体は必要な分だけ読み込まれるので、使う字を渡して待つ。失敗したら端末の書体で描く
  await document.fonts.load(font(SIGNATURE_SIZE), text + SIGNATURE).catch(() => {});
  if (turn !== latest) return;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, CARD.width, CARD.height);
  ctx.fillStyle = "#1a1a1a";
  ctx.font = font(placed.size);
  for (const { char, x, y } of placed.cells) drawChar(ctx, char, x, y, placed.size);
  ctx.font = font(SIGNATURE_SIZE);
  ctx.textAlign = "left";
  ctx.fillText(SIGNATURE, 80, CARD.height - 90);
}

function update() {
  const { text: fitted, caret } = fit(text, input.value);
  $("message").textContent = caret < 0 ? "" : "これ以上は入りません";
  if (caret >= 0) { input.value = fitted; input.setSelectionRange(caret, caret); }
  text = fitted;
  void draw();
}
// 変換中の文字を書き換えると入力が乱れるので、確定してから調べる
input.addEventListener("input", (e) => { if (!(e as InputEvent).isComposing) update(); });
input.addEventListener("compositionend", update);
// iPadは、Macと名乗るのでタッチの有無で見分ける
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

save.addEventListener("click", async () => {
  await draw();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return;
  const name = "toorisugari.png", files = [new File([blob], name, { type: "image/png" })];
  // iOSではダウンロードすると「ファイル」に入るので、共有メニューの「画像を保存」から写真に入れてもらう
  if (isIos && navigator.canShare?.({ files })) {
    try { return await navigator.share({ files }); } catch (e) { if ((e as Error).name === "AbortError") return; }
  }
  saveFile(blob, name);
});

const characters = loadCharacters();
const use = async (name: string, glyphs: Parameters<typeof ownFont>[0]) => {
  if (glyphs.length) await useFont(name, await ownFont(glyphs, await characters));
  await draw();
};
// どれかが失敗しても、ほかの字で描く
await Promise.allSettled([
  loadLatestFont().then((f) => useFont("Toorisugari", f)).then(draw),
  loadToday().then((glyphs) => use("Live", glyphs)),
  use("Mine", ownGlyphs()),
]);
update();
save.disabled = false;
