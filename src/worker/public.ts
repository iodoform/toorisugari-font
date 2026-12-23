/** サイトと筐体が使うAPI */
import { AREAS, CHARACTERS } from "../generated/characters.ts";
import { charToCode, codeToChar, validateStrokes } from "../shared/types.ts";
import { bearer, config, type Env, HttpError, json, ORIGIN, readJson, sha256 } from "./env.ts";
import { versionOf } from "./release.ts";

const known = new Set(CHARACTERS);
const HOUR = 3_600_000;

/** IPv6は1契約に大量のアドレスが割り当てられるので、先頭64ビットでまとめる */
export function clientIp(request: Request): string {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [], right = tail ? tail.split(":") : [];
  const full = ip.includes("::")
    ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return full.slice(0, 4).map((p) => p.toLowerCase().replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

function session(request: Request): { id: string; cookie: string } {
  const old = request.headers.get("cookie")?.match(/(?:^|;\s*)sid=([0-9a-f-]{36})(?:;|$)/)?.[1];
  const id = old ?? crypto.randomUUID();
  return { id, cookie: `sid=${id}; Path=/; Max-Age=${config.limits.browserKeepHours * 3600}; HttpOnly; Secure; SameSite=Lax` };
}

const codeParam = (code: string) => {
  if (!/^[0-9A-F]{4,5}$/.test(code) || !known.has(codeToChar(code))) throw new HttpError(404, "対象の文字ではありません");
  return code;
};

const latestRelease = (env: Env) => env.DB.prepare(
  "SELECT version, cutoff FROM releases WHERE built_at IS NOT NULL ORDER BY version DESC LIMIT 1",
).first<{ version: string; cutoff: number }>();

/** 登録済みの文字と、投稿済みでリリース待ちの文字 */
export async function listCharacters(env: Env): Promise<Response> {
  const latest = await latestRelease(env);
  const [registered, waiting] = await env.DB.batch<{ code: string }>([
    env.DB.prepare(`SELECT g.code FROM release_glyphs g JOIN submissions s ON s.id = g.submission_id
      WHERE g.version = ? AND s.deleted_at IS NULL`).bind(latest?.version ?? ""),
    env.DB.prepare("SELECT DISTINCT code FROM submissions WHERE created_at >= ? AND deleted_at IS NULL").bind(latest?.cutoff ?? 0),
  ]);
  return json({
    version: latest?.version ?? null,
    registered: registered.results.map((r) => r.code),
    waiting: waiting.results.map((r) => r.code),
  });
}

/** まだリリースに入っていない字。文字ごとに最後の投稿だけを返す */
export async function waitingGlyphs(env: Env): Promise<Response> {
  const latest = await latestRelease(env);
  const { results } = await env.DB.prepare(
    `SELECT s.code, s.strokes FROM (
       SELECT id, ROW_NUMBER() OVER (PARTITION BY code ORDER BY created_at DESC, id DESC) AS n
       FROM submissions WHERE created_at >= ? AND deleted_at IS NULL) w
     JOIN submissions s ON s.id = w.id WHERE w.n = 1 ORDER BY s.created_at DESC LIMIT 500`,
  ).bind(latest?.cutoff ?? 0).all<{ code: string; strokes: string }>();
  // 無料枠のCPU時間に収めるため、保存済みのJSONを解釈せずそのままつなぐ
  const glyphs = results.map((r) => `{"code":"${r.code}","strokes":${r.strokes}}`).join(",");
  return new Response(`{"glyphs":[${glyphs}]}`, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

/** その文字で採用された字の履歴（新しい順）。先頭に、リリース待ちの字があれば加える */
export async function characterHistory(env: Env, code: string): Promise<Response> {
  const latest = await latestRelease(env);
  const waiting = await env.DB.prepare(
    `SELECT id, strokes, created_at FROM submissions WHERE code = ? AND created_at >= ? AND deleted_at IS NULL
     ORDER BY created_at DESC, id DESC LIMIT 1`,
  ).bind(codeParam(code), latest?.cutoff ?? 0).first<{ id: string; strokes: string; created_at: number }>();
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.strokes, MIN(g.version) AS version
     FROM release_glyphs g JOIN submissions s ON s.id = g.submission_id
     WHERE g.code = ? AND s.deleted_at IS NULL
     GROUP BY s.id ORDER BY version DESC LIMIT 100`,
  ).bind(codeParam(code)).all<{ id: string; strokes: string; version: string }>();
  const history = results.map((r) => ({ id: r.id, version: r.version, strokes: JSON.parse(r.strokes) }));
  if (waiting) history.unshift({ id: waiting.id, version: versionOf(waiting.created_at), strokes: JSON.parse(waiting.strokes) });
  return json({ history });
}

export async function submit(request: Request, env: Env): Promise<Response> {
  const key = bearer(request);
  let source = "site";
  if (key) {
    const kiosk = await env.DB.prepare("SELECT id FROM kiosk_keys WHERE key_hash = ? AND disabled_at IS NULL")
      .bind(await sha256(key)).first<{ id: number }>();
    if (!kiosk) throw new HttpError(401, "APIキーが無効です");
    source = `kiosk:${kiosk.id}`;
  }
  const now = Date.now();
  const ip = clientIp(request), sid = session(request);
  if (!key) {
    const ban = await env.DB.prepare("SELECT 1 FROM bans WHERE ip = ? AND ends_at > ?").bind(ip, now).first();
    if (ban) throw new HttpError(403, "現在は投稿できません");
  }

  const body = await readJson(request);
  const char = body.character;
  if (typeof char !== "string" || !known.has(char)) throw new HttpError(400, "対象の文字ではありません");
  if (body.cc0Agreed !== true) throw new HttpError(400, "CC0での公開への同意が必要です");
  const problem = validateStrokes(body.strokes, AREAS[char]);
  if (problem) throw new HttpError(400, problem);

  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO submissions (id, code, strokes, created_at, source, session, ip) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).bind(id, charToCode(char), JSON.stringify(body.strokes), now, source, key ? null : sid.id, key ? null : ip).run();
  if (!key) await banIfFlooding(env, ip, sid.id, now);

  return json({ id, createdAt: now, downloadUrl: `${ORIGIN}/myfont?s=${id}` },
    { status: 201, headers: key ? {} : { "set-cookie": sid.cookie } });
}

async function banIfFlooding(env: Env, ip: string, sid: string, now: number) {
  const { sessionPostsPerMinute, ipPostsPerMinute, banHours } = config.limits;
  const since = now - 60_000;
  const [bySession, byIp] = await env.DB.batch<{ n: number }>([
    env.DB.prepare("SELECT COUNT(*) AS n FROM submissions WHERE session = ? AND created_at > ?").bind(sid, since),
    env.DB.prepare("SELECT COUNT(*) AS n FROM submissions WHERE ip = ? AND created_at > ?").bind(ip, since),
  ]);
  const reason = bySession.results[0].n > sessionPostsPerMinute ? "1セッションからの大量投稿"
    : byIp.results[0].n > ipPostsPerMinute ? "1つのIPからの大量投稿" : null;
  if (!reason) return;
  await env.DB.prepare("INSERT OR REPLACE INTO bans (ip, started_at, ends_at, reason) VALUES (?, ?, ?, ?)")
    .bind(ip, now, now + banHours * HOUR, reason).run();
}

export async function getSubmission(env: Env, id: string): Promise<Response> {
  const row = await env.DB.prepare("SELECT code, strokes, created_at FROM submissions WHERE id = ? AND deleted_at IS NULL")
    .bind(id).first<{ code: string; strokes: string; created_at: number }>();
  if (!row) throw new HttpError(404, "この字は見つかりません");
  return json({ id, character: codeToChar(row.code), createdAt: row.created_at, strokes: JSON.parse(row.strokes) });
}

export const releaseUrl = (version: string) =>
  `https://github.com/${config.github.owner}/${config.github.repo}/releases/download/${version}/ToorisugariFont.ttf`;

export async function listReleases(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare("SELECT version FROM releases WHERE built_at IS NOT NULL ORDER BY version DESC")
    .all<{ version: string }>();
  return json({ releases: results.map((r) => ({ version: r.version, url: releaseUrl(r.version) })) });
}

export async function latestFont(request: Request, env: Env): Promise<Response> {
  const object = await env.FONTS.get("latest.ttf", { onlyIf: request.headers });
  if (!object) throw new HttpError(404, "まだフォントがありません");
  const headers = new Headers({ "content-type": "font/ttf", "cache-control": "no-cache", etag: object.httpEtag });
  if (!("body" in object)) return new Response(null, { status: 304, headers });
  headers.set("x-font-version", object.customMetadata?.version ?? "");
  return new Response(object.body as ReadableStream, { headers });
}

export async function report(request: Request, env: Env): Promise<Response> {
  const { submissionId } = await readJson(request);
  if (typeof submissionId !== "string") throw new HttpError(400, "通報する字が指定されていません");
  const sid = session(request);
  const { meta } = await env.DB.prepare(
    `INSERT OR IGNORE INTO reports (submission_id, session, created_at)
     SELECT id, ?, ? FROM submissions WHERE id = ? AND deleted_at IS NULL
       AND (SELECT COUNT(*) FROM reports WHERE submission_id = ?3 AND handled_at IS NULL) < 20`,
  ).bind(sid.id, Date.now(), submissionId).run();
  return json({ ok: true, added: meta.changes > 0 }, { headers: { "set-cookie": sid.cookie } });
}
