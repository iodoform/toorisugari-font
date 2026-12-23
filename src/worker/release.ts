/** 日次の締め切りと、GitHub Actionsとのやり取り */
import { bearer, config, type Env, HttpError, json, readJson, sha256 } from "./env.ts";

const DAY = 86_400_000, JST = 9 * 3_600_000;

/** その時刻の直前の、日本時間0時 */
export const lastMidnight = (now: number) => Math.floor((now + JST) / DAY) * DAY - JST;
export const versionOf = (cutoff: number) => new Date(cutoff + JST).toISOString().slice(0, 10).replaceAll("-", ".");

/** 締め時点で採用される字：文字ごとに、削除されていない最後の投稿 */
const ADOPTED = `SELECT code, id FROM (
  SELECT code, id, ROW_NUMBER() OVER (PARTITION BY code ORDER BY created_at DESC, id DESC) AS n
  FROM submissions WHERE deleted_at IS NULL AND created_at < ?1) WHERE n = 1`;

export async function closeDay(env: Env, now: number): Promise<string | null> {
  const cutoff = lastMidnight(now);
  const previous = await env.DB.prepare("SELECT version FROM releases WHERE built_at IS NOT NULL ORDER BY version DESC LIMIT 1")
    .first<{ version: string }>();
  const diff = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM (${ADOPTED}) a
     LEFT JOIN release_glyphs g ON g.version = ?2 AND g.code = a.code
     WHERE g.submission_id IS NOT a.id`,
  ).bind(cutoff, previous?.version ?? "").first<{ n: number }>();

  const { ipRetentionDays } = config.limits;
  await env.DB.batch([
    env.DB.prepare("UPDATE submissions SET ip = NULL, session = NULL WHERE created_at < ? AND (ip IS NOT NULL OR session IS NOT NULL)")
      .bind(now - ipRetentionDays * DAY),
    env.DB.prepare("DELETE FROM bans WHERE ends_at < ?").bind(now),
  ]);

  if (!diff?.n) return null;
  const version = versionOf(cutoff);
  await env.DB.prepare("INSERT OR IGNORE INTO releases (version, cutoff, status) VALUES (?, ?, 'pending')").bind(version, cutoff).run();
  await startBuild(env);
  return version;
}

/** 作成待ちのリリースが残っていれば、もう一度起動する */
export async function retryPending(env: Env) {
  if (await env.DB.prepare("SELECT 1 FROM releases WHERE status = 'pending'").first()) await startBuild(env);
}

export async function startBuild(env: Env) {
  if (!env.GITHUB_TOKEN) { console.warn("GITHUB_TOKENがないため、GitHub Actionsを起動しませんでした"); return; }
  const { owner, repo } = config.github;
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/workflows/release.yml/dispatches`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json",
      "user-agent": "toorisugari-font", "content-type": "application/json",
    },
    body: JSON.stringify({ ref: "main" }),
  });
  if (!res.ok) throw new Error(`GitHub Actionsを起動できませんでした: ${res.status} ${await res.text()}`);
}

export async function internal(request: Request, env: Env, url: URL): Promise<Response> {
  const token = bearer(request);
  if (!env.BUILD_TOKEN || !token || (await sha256(token)) !== (await sha256(env.BUILD_TOKEN))) throw new HttpError(401, "認証が必要です");
  const route = `${request.method} ${url.pathname.slice("/api/internal/".length)}`;

  if (route === "GET pending") {
    const { results } = await env.DB.prepare("SELECT version FROM releases WHERE status = 'pending' ORDER BY version").all();
    return json({ versions: results.map((r) => r.version) });
  }

  if (route === "GET build-data") {
    const release = await env.DB.prepare("SELECT cutoff FROM releases WHERE version = ?")
      .bind(url.searchParams.get("version") ?? "").first<{ cutoff: number }>();
    if (!release) throw new HttpError(404, "リリースがありません");
    const limit = 100;
    const { results } = await env.DB.prepare(
      `SELECT a.code, a.id, s.strokes FROM (${ADOPTED}) a JOIN submissions s ON s.id = a.id
       WHERE a.code > ?2 ORDER BY a.code LIMIT ?3`,
    ).bind(release.cutoff, url.searchParams.get("after") ?? "", limit).all<{ code: string; id: string; strokes: string }>();
    // 無料枠のCPU時間に収めるため、保存済みのJSONを解釈せずそのままつなぐ
    const glyphs = results.map((r) => `{"code":"${r.code}","id":"${r.id}","strokes":${r.strokes}}`).join(",");
    const next = results.length === limit ? JSON.stringify(results[limit - 1].code) : "null";
    return new Response(`{"glyphs":[${glyphs}],"next":${next}}`, { headers: { "content-type": "application/json" } });
  }

  if (route === "POST releases") {
    const body = await readJson(request);
    const version = String(body.version), glyphs = JSON.stringify(body.glyphs);
    const count = (body.glyphs as unknown[]).length;
    if (count === 0) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM release_glyphs WHERE version = ?").bind(version),
        env.DB.prepare("DELETE FROM releases WHERE version = ?").bind(version),
      ]);
    } else {
      // 作成中に管理者が字を削除していたら、待ちのまま残して次の回で作り直す
      await env.DB.batch([
        env.DB.prepare("DELETE FROM release_glyphs WHERE version = ?").bind(version),
        env.DB.prepare(`INSERT INTO release_glyphs (version, code, submission_id)
          SELECT ?1, json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?2)`).bind(version, glyphs),
        env.DB.prepare(`UPDATE releases SET built_at = ?2, status = CASE WHEN EXISTS (
            SELECT 1 FROM release_glyphs g JOIN submissions s ON s.id = g.submission_id
            WHERE g.version = ?1 AND s.deleted_at IS NOT NULL) THEN 'pending' ELSE 'published' END
          WHERE version = ?1`).bind(version, Date.now()),
      ]);
    }
    const latest = await env.DB.prepare("SELECT version FROM releases WHERE built_at IS NOT NULL ORDER BY version DESC LIMIT 1")
      .first<{ version: string }>();
    return json({ latest: latest?.version ?? null });
  }

  if (route === "PUT latest-font") {
    const version = url.searchParams.get("version") ?? "";
    await env.FONTS.put("latest.ttf", await request.arrayBuffer(), { customMetadata: { version } });
    return json({ ok: true });
  }
  if (route === "DELETE latest-font") {
    await env.FONTS.delete("latest.ttf");
    return json({ ok: true });
  }
  throw new HttpError(404, "ありません");
}
