import { Problem, type Bindings } from "../env";
import { mailboxAccess, type User } from "./access";
import { owner } from "./destinations";
import { captureMode, senders } from "./identities";

export async function mailboxAddresses(env: Bindings, user: User, box: string) {
  const mailbox = await env.DB.prepare("SELECT b.address " + mailboxAccess + " AND b.id=?")
    .bind(user.id, box)
    .first<string>("address");
  if (!mailbox) throw new Problem(404, "Mailbox unavailable");
  const incoming = await env.DB.prepare(
    "SELECT canonical,kind FROM addresses WHERE mailbox_id=? ORDER BY kind='primary' DESC,canonical",
  )
    .bind(box)
    .all<{ canonical: string; kind: string }>();
  const outgoing =
    captureMode(env) || env.SEND_MODE === "cloudflare" ? await senders(env, box, mailbox) : [];
  const purposes = await env.DB.prepare(
    "SELECT address,purpose FROM address_purposes WHERE mailbox_id=?",
  )
    .bind(box)
    .all<{ address: string; purpose: string }>();
  const notes = new Map(purposes.results.map((row) => [row.address, row.purpose]));
  const receiving = new Map(incoming.results.map((row) => [row.canonical, row.kind]));
  const sending = new Set(outgoing.map((row) => row.from.toLowerCase()));
  return [...new Set([...receiving.keys(), ...sending])].map((address) => ({
    address,
    kind: receiving.get(address) ?? null,
    sends: sending.has(address),
    purpose: notes.get(address) ?? "",
  }));
}

export async function savePurpose(
  env: Bindings,
  user: User,
  box: string,
  input: Record<string, unknown>,
) {
  await owner(env, user, box);
  if (typeof input.purpose !== "string" || input.purpose.length > 120)
    throw new Problem(400, "Use up to 120 characters for the purpose");
  const addresses = await mailboxAddresses(env, user, box);
  const row = addresses.find((candidate) => candidate.address === input.address);
  if (!row) throw new Problem(404, "Address unavailable");
  await env.DB.prepare(
    "INSERT INTO address_purposes(mailbox_id,address,purpose) VALUES(?,?,?) ON CONFLICT(mailbox_id,address) DO UPDATE SET purpose=excluded.purpose",
  )
    .bind(box, row.address, input.purpose.trim())
    .run();
  return { saved: true };
}
