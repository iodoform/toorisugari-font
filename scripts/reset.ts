/**
 * 投稿・履歴・リリースをすべて消す。テストを終えて本番を公開する前に、一度だけ使う。
 * 筐体のAPIキーは残る。--local を付けると、手元のデータだけを消す。
 */
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import config from "../site.config.json";

const local = process.argv.includes("--local");
const place = local ? "--local" : "--remote";
const { owner, repo } = config.github;
const run = (command: string, args: string[]) => execFileSync(command, args, { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" });

if (!local) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    `${config.domain} の投稿と、${owner}/${repo} のリリースをすべて消します。元には戻せません。\n続けるには ${config.domain} と入力してください: `);
  rl.close();
  if (answer.trim() !== config.domain) { console.log("中止しました"); process.exit(1); }
}

const tables = ["reports", "release_glyphs", "releases", "submissions", "bans"];
run("npx", ["wrangler", "d1", "execute", "DB", place, "--yes", "--command", tables.map((t) => `DELETE FROM ${t};`).join(" ")]);
run("npx", ["wrangler", "r2", "object", "delete", `${repo}/latest.ttf`, place]);
if (!local) {
  const tags = run("gh", ["release", "list", "-R", `${owner}/${repo}`, "--limit", "10000", "--json", "tagName", "--jq", ".[].tagName"]);
  for (const tag of tags.split("\n").filter((t) => /^\d{4}\.\d{2}\.\d{2}$/.test(t))) {
    run("gh", ["release", "delete", tag, "-R", `${owner}/${repo}`, "--yes", "--cleanup-tag"]);
  }
}
console.log("消しました");
