import { type Bindings, Problem } from "./env";
import { readJson } from "./request-json";
import { unlockProtected } from "./ops/protected-mail";

const headers = {
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};
async function unlock(req: Request, env: Bindings, url: URL) {
  try {
    if (req.method !== "POST") throw new Problem(404, "This message is unavailable");
    if (
      req.headers.get("Origin") !== url.origin ||
      req.headers.get("Sec-Fetch-Site") === "cross-site"
    )
      throw new Problem(403, "Same-origin request required");
    const data = await readJson(req, 1024);
    if (Object.keys(data).length !== 1) throw new Problem(400, "Invalid protected message request");
    return Response.json(await unlockProtected(env, data.key), { headers });
  } catch (error) {
    const status = error instanceof Problem ? error.status : 503;
    const message =
      error instanceof Problem ? error.message : "Protected mail is temporarily unavailable";
    return Response.json({ error: message }, { status, headers });
  }
}
async function asset(req: Request, env: Bindings, url: URL, path: string) {
  if (req.method !== "GET" && req.method !== "HEAD")
    return new Response(null, { status: 404, headers });
  const response = await env.ASSETS.fetch(
    new Request(new URL(path, url.origin), { method: req.method }),
  );
  if (
    !response.ok ||
    (path.startsWith("/assets/") && response.headers.get("Content-Type")?.includes("text/html"))
  )
    return new Response(null, { status: 404, headers });
  const result = new Response(response.body, response);
  for (const [key, value] of Object.entries(headers)) result.headers.set(key, value);
  return result;
}
export function protectedContent(req: Request, env: Bindings, url: URL) {
  if (url.pathname === "/protected/unlock") return unlock(req, env, url);
  if (url.pathname === "/protected") return asset(req, env, url, "/protected.html");
  if (
    /^\/assets\/(?:protected|password-crypto|modulepreload-polyfill)-[\w-]+\.(?:js|css)$/.test(
      url.pathname,
    )
  )
    return asset(req, env, url, url.pathname);
  return undefined;
}
