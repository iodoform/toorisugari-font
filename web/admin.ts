import { charToCode, codeToChar, type Stroke } from "../src/shared/types.ts";
import { $, api, el, strokesSvg } from "./common.ts";

interface Overview {
  reports: { id: string; char: string; strokes: Stroke[]; count: number; createdAt: number }[];
  bans: { ip: string; endsAt: number; reason: string }[];
  releases: { version: string; status: string; builtAt: number | null; glyphs: number }[];
  kiosks: { id: number; name: string; disabledAt: number | null }[];
}
interface Submission { id: string; strokes: Stroke[]; createdAt: number; source: string; ip: string | null; deletedAt: number | null }

const message = (text: string) => { $("message").textContent = text; };
const time = (ms: number) => new Date(ms).toLocaleString("ja-JP", { dateStyle: "short", timeStyle: "short" });
const button = (text: string, action: () => Promise<unknown>) => {
  const b = el("button", { type: "button", className: "plain small", textContent: text });
  b.addEventListener("click", () => run(action));
  return b;
};
async function run(action: () => Promise<unknown>) {
  try { message(""); await action(); await refresh(); } catch (e) { message((e as Error).message); }
}
const empty = (id: string, items: HTMLElement[], text = "ありません") => $(id).replaceChildren(...(items.length ? items : [el("li", {}, text)]));

async function refresh() {
  const o = await api<Overview>("/api/admin/overview");
  empty("reports", o.reports.map((r) => el("li", {}, strokesSvg(r.strokes, r.char), el("small", {}, `「${r.char}」 ${r.count}件`),
    button("履歴を見る", () => showHistory(r.char)), button("問題なし", () => api("/api/admin/dismiss-report", { body: { submissionId: r.id } })))));
  empty("bans", o.bans.map((b) => el("li", {}, `${b.ip}　${b.reason}　${time(b.endsAt)}まで`, button("解除", () => api("/api/admin/unban", { body: { ip: b.ip } })))));
  empty("releases", o.releases.map((r) => el("li", {}, `${r.version}　${r.glyphs}字`, r.status === "published" ? "公開済み" : r.builtAt ? "作り直し待ち" : "作成待ち")));
  empty("kiosks", o.kiosks.map((k) => el("li", {}, k.name, k.disabledAt ? "無効" : button("無効にする", async () => {
    if (confirm(`「${k.name}」のAPIキーを無効にしますか？ 元には戻せません。`)) await api("/api/admin/disable-kiosk", { body: { id: k.id } });
  }))));
}

let shown = "";
async function rollback(char: string, keepId: string | null, question: string) {
  if (!confirm(question)) return;
  const r = await api<{ deleted: number; rebuilt: number; warning?: string }>("/api/admin/rollback", { body: { code: charToCode(char), keepId } });
  await showHistory(char);
  message(r.warning ?? `${r.deleted}件の投稿を削除し、${r.rebuilt}個のリリースを作り直します。`);
}
async function showHistory(char: string) {
  shown = char;
  $<HTMLInputElement>("char").value = char;
  const { history } = await api<{ history: Submission[] }>(`/api/admin/history?code=${charToCode(char)}`);
  const alive = history.filter((h) => !h.deletedAt);
  $("clear").hidden = alive.length === 0;
  empty("history", history.map((h) => {
    const li = el("li", {}, strokesSvg(h.strokes, char), el("small", {}, time(h.createdAt)), el("small", {}, h.source === "site" ? h.ip ?? "" : "筐体"));
    if (h.deletedAt) { li.style.opacity = ".4"; li.append(el("small", {}, "削除済み")); }
    else if (h !== alive[0]) li.append(button("ここまで戻す", () => rollback(char, h.id, `この字より後の「${char}」の投稿を、すべて削除しますか？`)));
    else li.append(el("small", {}, "最新"));
    return li;
  }), "投稿がありません");
  $("lookup").scrollIntoView({ block: "start" });
}

$("lookup").addEventListener("submit", (e) => {
  e.preventDefault();
  const char = [...$<HTMLInputElement>("char").value.trim()][0];
  if (char) run(() => showHistory(codeToChar(charToCode(char))));
});
$("clear").addEventListener("click", () => run(() => rollback(shown, null, `「${shown}」の投稿をすべて削除して、未登録に戻しますか？`)));
$("rebuild").addEventListener("click", () => run(() => api("/api/admin/rebuild", { body: {} })));
$("kiosk").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $<HTMLInputElement>("kiosk-name");
  run(async () => {
    const { key } = await api<{ key: string }>("/api/admin/kiosk", { body: { name: name.value } });
    name.value = "";
    prompt("APIキーです。この画面でしか表示しないので、控えてください。", key);
  });
});
run(async () => {});
