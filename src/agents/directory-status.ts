import { availableDomains } from "../ops/domain-import";
import { inspectDomain } from "../ops/domain-status";
import { mappings } from "../ops/identities";
import { address } from "../address";
import type { Bindings } from "../env";
import type { Credential } from "./grants";
export async function domainInfo(env: Bindings, c: Credential, name: string) {
  const row = await env.DB.prepare("SELECT id FROM domains WHERE name=?")
    .bind(name)
    .first<string>("id");
  const catalog = await availableDomains(env, c.user);
  const inAccount = catalog.zones.some((zone) => zone.name === name);
  const dns = await inspectDomain(env, name, row).catch(() => null);
  const senders = mappings(env).filter((m) => address(m.mailbox).host === name);
  return {
    name,
    in_account: inAccount,
    dns: dns?.dns ?? null,
    mx: dns?.mx ?? [],
    routing: dns?.routing_verified ?? null,
    spf: dns?.spf ?? [],
    dkim: dns?.dkim ?? null,
    sending_identities: senders.map((m) => m.from),
    next_steps: !inAccount
      ? ["Verify the zone in the Cloudflare account and refresh the zone catalog."]
      : !dns?.routing_verified
        ? ["Review MX and connect Email Routing before relying on inbound mail."]
        : [],
  };
}
export async function domains(env: Bindings, c: Credential) {
  const catalog = await availableDomains(env, c.user);
  const registered = new Set(catalog.zones.map((zone) => zone.name));
  const rows = await env.DB.prepare("SELECT id,name FROM domains ORDER BY name LIMIT 1000").all<{
    id: string;
    name: string;
  }>();
  const routes = await observedRoutes(env);
  return rows.results.map((row) => {
    const route = routes.get(row.name);
    const in_account = registered.has(row.name);
    return {
      ...row,
      in_account,
      status: route ? "routing_observed" : in_account ? "registered" : "unverified",
      routing_observed_at: route?.toISOString() ?? null,
      next_step: "Use domain_status for current DNS and Email Routing observations.",
    };
  });
}

async function observedRoutes(env: Bindings) {
  const routes = new Map<string, Date>();
  const prefix = "instance/routes/";
  let cursor: string | undefined;
  do {
    const page = await env.MAIL.list({ prefix, cursor });
    for (const object of page.objects) {
      const [name, file] = object.key.slice(prefix.length).split("/");
      if (file !== "exact.json" && file !== "apex.json") continue;
      const last = routes.get(name);
      if (!last || object.uploaded > last) routes.set(name, object.uploaded);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return routes;
}
