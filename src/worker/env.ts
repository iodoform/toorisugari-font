import config from "../../site.config.json";

export { config };
export const ORIGIN = `https://${config.domain}`;

export interface Env {
  DB: D1Database;
  FONTS: R2Bucket;
  ASSETS: Fetcher;
  /** GitHub Actionsを起動するためのトークン */
  GITHUB_TOKEN?: string;
  /** 日次処理がAPIを呼ぶための合言葉 */
  BUILD_TOKEN?: string;
  /** 手元で動かすときだけ .dev.vars で "1" にする。本番では設定しない */
  DEV_ADMIN?: string;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), {
    ...init,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...init.headers },
  });

export async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const bearer = (request: Request) =>
  request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1] ?? null;

const MAX_BODY = 200_000;

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new HttpError(415, "JSONで送ってください");
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, "データが大きすぎます");
  try {
    const value = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch { /* 下でまとめて返す */ }
  throw new HttpError(400, "JSONの形式が正しくありません");
}
