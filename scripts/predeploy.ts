/** 設定の書き忘れがあれば、デプロイ前に止める */
import config from "../site.config.json";

const { databaseId, accessTeamDomain, accessAud } = config.cloudflare;
const missing = [
  !databaseId && "cloudflare.databaseId（D1のID）",
  !accessTeamDomain && "cloudflare.accessTeamDomain（例: example.cloudflareaccess.com）",
  !accessAud && "cloudflare.accessAud（Accessアプリの対象ユーザータグ）",
].filter(Boolean);
if (missing.length) {
  console.error(`site.config.json に次の値がありません:\n- ${missing.join("\n- ")}\nREADME.md の「デプロイ」を見て入れてください。`);
  process.exit(1);
}
