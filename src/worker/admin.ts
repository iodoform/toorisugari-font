/** 管理画面のAPI。Cloudflare Accessのログインを必ず確認する */
import { createRemoteJWKSet, jwtVerify } from "jose";
import { codeToChar } from "../shared/types.ts";
import { config, type Env, HttpError, json, readJson, sha256 } from "./env.ts";
import { startBuild } from "./release.ts";

const { accessTeamDomain, accessAud } = config.cloudflare;
let keys: ReturnType<typeof createRemoteJWKSet> | undefined;

async function requireAdmin(request: Request, env: Env) {
  if (env.DEV_ADMIN === "1" && ["localhost", "127.0.0.1"].includes(new URL(request.url).hostname)) return;
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!accessTeamDomain || !accessAud || !token) throw new HttpError(403, "管理者のログインが必要です");
  const issuer = `https://${accessTeamDomain}`;
  keys ??= createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
  try {
    await jwtVerify(token, keys, { issuer, audience: accessAud });
  } catch { throw new HttpError(403, "管理者のログインが必要です"); }
}

export async function admin(request: Request, env: Env, url: URL): Promise<Response> {
  await requireAdmin(request, env);
  if (request.method !== "GET" && request.headers.get("origin") !== url.origin) throw new HttpError(403, "別のサイトからは操作できません");
  const route = `${request.method} ${url.pathname.slice("/api/admin/".length)}`;
  const now = Date.now();

  if (route === "GET overview") {
    const [reports, bans, releases, kiosks] = await env.DB.batch<any>([
      env.DB.prepare(`SELECT s.id, s.code, s.strokes, s.created_at AS createdAt, COUNT(*) AS count, MAX(r.created_at) AS reportedAt
        FROM reports r JOIN submissions s ON s.id = r.submission_id
        WHERE r.handled_at IS NULL AND s.deleted_at IS NULL GROUP BY s.id ORDER BY reportedAt DESC LIMIT 100`),
      env.DB.prepare("SELECT ip, started_at AS startedAt, ends_at AS endsAt, reason FROM bans WHERE ends_at > ? ORDER BY started_at DESC").bind(now),
      env.DB.prepare(`SELECT version, status, built_at AS builtAt,
        (SELECT COUNT(*) FROM release_glyphs g WHERE g.version = r.version) AS glyphs
        FROM releases r ORDER BY version DESC LIMIT 30`),
      env.DB.prepare("SELECT id, name, created_at AS createdAt, disabled_at AS disabledAt FROM kiosk_keys ORDER BY id"),
    ]);
    return json({
      reports: reports.results.map((r) => ({ ...r, char: codeToChar(r.code), strokes: JSON.parse(r.strokes) })),
      bans: bans.results, releases: releases.results, kiosks: kiosks.results,
    });
  }

  if (route === "GET history") {
    const { results } = await env.DB.prepare(
      `SELECT id, strokes, created_at AS createdAt, source, ip, deleted_at AS deletedAt FROM submissions
       WHERE code = ? ORDER BY created_at DESC, id DESC LIMIT 100`,
    ).bind(url.searchParams.get("code") ?? "").all<any>();
    return json({ history: results.map((r) => ({ ...r, strokes: JSON.parse(r.strokes) })) });
  }

  const body = await readJson(request);

  // keepIdの投稿まで戻す（それより後を削除）。keepIdがnullなら、その文字を未登録にする
  if (route === "POST rollback") {
    const code = String(body.code);
    const keep = body.keepId === null ? { created_at: -1, id: "" }
      : await env.DB.prepare("SELECT created_at, id FROM submissions WHERE id = ? AND code = ? AND deleted_at IS NULL")
        .bind(String(body.keepId), code).first<{ created_at: number; id: string }>();
    if (!keep) throw new HttpError(404, "戻す先の投稿がありません");
    const [deleted, , rebuilt] = await env.DB.batch([
      env.DB.prepare(`UPDATE submissions SET deleted_at = ?1 WHERE code = ?2 AND deleted_at IS NULL
        AND (created_at > ?3 OR (created_at = ?3 AND id > ?4))`).bind(now, code, keep.created_at, keep.id),
      env.DB.prepare(`UPDATE reports SET handled_at = ?1 WHERE handled_at IS NULL
        AND submission_id IN (SELECT id FROM submissions WHERE code = ?2 AND deleted_at IS NOT NULL)`).bind(now, code),
      env.DB.prepare(`UPDATE releases SET status = 'pending' WHERE version IN (
        SELECT g.version FROM release_glyphs g JOIN submissions s ON s.id = g.submission_id
        WHERE g.code = ? AND s.deleted_at IS NOT NULL)`).bind(code),
    ]);
    let warning: string | undefined;
    if (rebuilt.meta.changes) {
      // 削除は済んでいるので、起動に失敗しても成功として返し、注意だけ添える
      try { await startBuild(env); } catch (e) { console.error(e); warning = "GitHub Actionsを起動できませんでした。0時30分に自動でやり直します"; }
    }
    return json({ deleted: deleted.meta.changes, rebuilt: rebuilt.meta.changes, warning });
  }
  if (route === "POST dismiss-report") {
    await env.DB.prepare("UPDATE reports SET handled_at = ? WHERE submission_id = ? AND handled_at IS NULL").bind(now, String(body.submissionId)).run();
    return json({ ok: true });
  }
  if (route === "POST unban") {
    await env.DB.prepare("DELETE FROM bans WHERE ip = ?").bind(String(body.ip)).run();
    return json({ ok: true });
  }
  if (route === "POST rebuild") {
    await startBuild(env);
    return json({ ok: true });
  }
  if (route === "POST kiosk") {
    const name = String(body.name ?? "").trim().slice(0, 50);
    if (!name) throw new HttpError(400, "筐体の名前を入れてください");
    const key = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await env.DB.prepare("INSERT INTO kiosk_keys (name, key_hash, created_at) VALUES (?, ?, ?)").bind(name, await sha256(key), now).run();
    return json({ key });
  }
  if (route === "POST disable-kiosk") {
    await env.DB.prepare("UPDATE kiosk_keys SET disabled_at = ? WHERE id = ?").bind(now, Number(body.id)).run();
    return json({ ok: true });
  }
  throw new HttpError(404, "ありません");
}
