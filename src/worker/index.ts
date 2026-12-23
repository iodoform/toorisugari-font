import { admin } from "./admin.ts";
import { type Env, HttpError, json } from "./env.ts";
import { characterHistory, getSubmission, latestFont, listCharacters, listReleases, report, submit, waitingGlyphs } from "./public.ts";
import { closeDay, internal, retryPending } from "./release.ts";

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url), path = url.pathname;
  if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
  if (path.startsWith("/api/internal/")) return internal(request, env, url);
  if (path.startsWith("/api/admin/")) return admin(request, env, url);
  const [, , resource, id, ...rest] = path.split("/");
  if (rest.length === 0) {
    switch (`${request.method} ${resource}${id ? "/:id" : ""}`) {
      case "GET characters": return listCharacters(env);
      case "GET waiting": return waitingGlyphs(env);
      case "GET characters/:id": return characterHistory(env, id);
      case "POST submissions": return submit(request, env);
      case "GET submissions/:id": return getSubmission(env, id);
      case "GET releases": return listReleases(env);
      case "GET fonts/:id": if (id === "latest") return latestFont(request, env); break;
      case "POST reports": return report(request, env);
    }
  }
  throw new HttpError(404, "ありません");
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, { status: e.status });
      console.error(e);
      return json({ error: "うまくいきませんでした。時間をおいて試してください" }, { status: 500 });
    }
  },
  async scheduled(event, env) {
    // 1本目（0:00）が締め切り。2本目（0:30）は、失敗して残ったリリースのやり直し
    if (event.cron === "0 15 * * *") await closeDay(env, event.scheduledTime);
    else await retryPending(env);
  },
} satisfies ExportedHandler<Env>;
