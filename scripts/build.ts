/** 公開用のファイルを dist/ に作り、Cloudflareの設定（wrangler.json）を site.config.json から作る */
import { build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import config from "../site.config.json";
import type { CharacterInfo } from "../src/shared/types.ts";

const characters: CharacterInfo[] = JSON.parse(readFileSync("data/characters.json", "utf8"));
mkdirSync("src/generated", { recursive: true });
writeFileSync("src/generated/characters.ts",
  `// scripts/build.ts が data/characters.json から作る\nimport type { Area } from "../shared/types.ts";\n`
  + `export const CHARACTERS = ${JSON.stringify(characters.map((c) => c.char).join(""))};\n`
  + `/** 書く欄が上下に広い文字 */\nexport const AREAS: Record<string, Area> = ${JSON.stringify(Object.fromEntries(
    characters.filter((c) => c.top || c.bottom).map((c) => [c.char, [c.top ?? 0, c.bottom ?? 0]])))};\n`);

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/fonts/files", { recursive: true });
const pages = ["index", "char", "myfont", "releases", "try", "admin"];
for (const page of pages) cpSync(`web/${page}.html`, `dist/${page}.html`);
cpSync("web/style.css", "dist/style.css");
cpSync("web/_headers", "dist/_headers");
writeFileSync("dist/characters.json", JSON.stringify(characters));

// 見本の明朝体（Noto Serif JP ExtraLight）
const font = "node_modules/@fontsource/noto-serif-jp";
const css = readFileSync(`${font}/200.css`, "utf8").replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, "").replaceAll("./files/", "/fonts/files/");
writeFileSync("dist/fonts/mincho.css", css);
for (const [, file] of css.matchAll(/\/fonts\/files\/([^)'"]+)/g)) cpSync(`${font}/files/${file}`, `dist/fonts/files/${file}`);
cpSync(`${font}/LICENSE`, "dist/fonts/LICENSE.txt");

await build({
  entryPoints: [...pages, "font-worker", "retry"].map((p) => `web/${p}.ts`), outdir: "dist", bundle: true, splitting: true, format: "esm",
  chunkNames: "assets/[name]-[hash]", target: "es2022", minify: true, legalComments: "linked",
});

writeFileSync("wrangler.json", JSON.stringify({
  name: config.github.repo,
  main: "src/worker/index.ts",
  compatibility_date: "2026-12-01",
  workers_dev: false,
  preview_urls: false,
  routes: [{ pattern: config.domain, custom_domain: true }],
  assets: { directory: "dist", binding: "ASSETS", run_worker_first: ["/api/*"] },
  d1_databases: [{
    binding: "DB", database_name: config.github.repo,
    database_id: config.cloudflare.databaseId || "00000000-0000-0000-0000-000000000000", migrations_dir: "migrations",
  }],
  r2_buckets: [{ binding: "FONTS", bucket_name: config.github.repo }],
  // 日本時間の0:00と0:30（UTCで書く）
  triggers: { crons: ["0 15 * * *", "30 15 * * *"] },
  observability: { enabled: true },
}, null, 2) + "\n");
