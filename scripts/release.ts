/**
 * GitHub Actionsで動く。作成待ちのリリースをすべて組み立て、GitHub Releasesに公開する。
 *   BUILD_TOKEN … Workerと同じ合言葉
 *   API_ORIGIN  … 接続先（省略すると site.config.json のドメイン）
 *   LOCAL_OUT   … 指定するとGitHubに公開せず、このフォルダに書き出す（動作確認用）
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import config from "../site.config.json";
import { buildFont, encodeGlyph } from "../src/shared/font.ts";
import { strokesToContours } from "../src/shared/outline.ts";
import { type CharacterInfo, charToCode, type Stroke } from "../src/shared/types.ts";

const origin = process.env.API_ORIGIN || `https://${config.domain}`;
const token = process.env.BUILD_TOKEN;
const localOut = process.env.LOCAL_OUT;
const FILE = "ToorisugariFont.ttf";
if (!token) throw new Error("BUILD_TOKENがありません");

const characters: CharacterInfo[] = JSON.parse(readFileSync(new URL("../data/characters.json", import.meta.url), "utf8"));
const codesOf = new Map(characters.map((c) => [charToCode(c.char), c.codes]));

async function api(method: string, path: string, body?: BodyInit, type = "application/json") {
  const res = await fetch(`${origin}/api/internal/${path}`, {
    method, body, headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": type } : {}) },
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.json() as Promise<any>;
}

const gh = (...args: string[]) => execFileSync("gh", args, { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" });
const exists = (version: string) => {
  const tags = gh("release", "list", "--limit", "10000", "--json", "tagName", "--jq", ".[].tagName").split("\n");
  return tags.includes(version);
};

async function build(version: string) {
  const adopted: [string, string][] = [], glyphs = [];
  let after: string | null = "";
  while (after !== null) {
    const page: { glyphs: { code: string; id: string; strokes: Stroke[] }[]; next: string | null } =
      await api("GET", `build-data?version=${version}&after=${after}`);
    for (const g of page.glyphs) {
      adopted.push([g.code, g.id]);
      const codes = codesOf.get(g.code);
      if (codes) glyphs.push({ codes, data: encodeGlyph(strokesToContours(g.strokes, config.strokeWidth)) });
    }
    after = page.next;
  }
  return { adopted, font: buildFont(glyphs, { version }) };
}

function publish(version: string, font: Uint8Array, count: number) {
  const dir = localOut ? join(localOut, version) : join(tmpdir(), "font", version);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, FILE);
  writeFileSync(file, font);
  if (localOut) return;
  if (exists(version)) gh("release", "upload", version, file, "--clobber");
  else {
    gh("release", "create", version, file, "--title", `通りすがりフォント ${version}`, "--notes",
      `収録文字数: ${count}字\n\nこのフォントはCC0 1.0 Universalで公開しています。\nhttps://creativecommons.org/publicdomain/zero/1.0/deed.ja`);
  }
}

function unpublish(version: string) {
  if (localOut) { if (existsSync(join(localOut, version))) rmSync(join(localOut, version), { recursive: true }); return; }
  if (exists(version)) gh("release", "delete", version, "--yes", "--cleanup-tag");
}

const { versions } = (await api("GET", "pending")) as { versions: string[] };
if (versions.length === 0) console.log("作成待ちのリリースはありません");
let latest: string | null = null;
for (const version of versions) {
  const { adopted, font } = await build(version);
  if (adopted.length === 0) unpublish(version); else publish(version, font, adopted.length);
  ({ latest } = await api("POST", "releases", JSON.stringify({ version, glyphs: adopted })));
  console.log(`${version}: ${adopted.length}字`);
}
if (versions.length > 0) {
  if (latest) await api("PUT", `latest-font?version=${latest}`, new Blob([(await build(latest)).font as BlobPart]), "font/ttf");
  else await api("DELETE", "latest-font");
}
