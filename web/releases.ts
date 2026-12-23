import { $, api, el, versionLabel } from "./common.ts";

try {
  const { releases } = await api<{ releases: { version: string; url: string }[] }>("/api/releases");
  $("list").append(...releases.map((r) => el("li", {}, versionLabel(r.version), el("a", { href: r.url }, "ダウンロード"))));
  if (!releases.length) $("message").textContent = "まだフォントがありません。";
} catch (e) { $("message").textContent = (e as Error).message; }
