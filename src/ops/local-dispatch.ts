import { createHash } from "node:crypto";
import { address } from "../address";
import type { Bindings } from "../env";
import { reserveReceipt } from "../inbound-capacity";
import type { Item, Outgoing } from "./outbox";
import type { Receipt } from "./receipt";
import { resolveRecipient } from "./recipient-routing";

type LocalResult = {
  recipient: string;
  kind: "delivered" | "bounced" | "failed";
  reason: string | null;
};
const deliveryId = (message: string, recipient: string) =>
  createHash("sha256")
    .update(message + "\0" + recipient)
    .digest("hex")
    .slice(0, 26)
    .toUpperCase();

async function transfer(
  env: Bindings,
  item: Item,
  copy: Blob,
  recipient: string,
  route: Exclude<Awaited<ReturnType<typeof resolveRecipient>>, "drop" | null>,
) {
  const id = deliveryId(item.id, recipient);
  const at = new Date(item.created_at).toISOString();
  const key = `raw/${route.mailbox_id}/${at.slice(0, 4)}/${at.slice(5, 7)}/${id}.eml`;
  if (!(await env.MAIL.head(key))) {
    const reserved = await reserveReceipt(env, route.mailbox_id, {
      id,
      key,
      size: copy.size,
      from: item.from_addr,
      to: recipient,
    });
    if (
      !reserved &&
      !(await env.DB.prepare("SELECT 1 FROM quota_reservations WHERE id=? AND box=? AND raw_key=?")
        .bind(id, route.mailbox_id, key)
        .first())
    )
      return false;
    const receipt: Receipt = {
      id,
      mailbox: route.mailbox_id,
      from: item.from_addr,
      to: recipient,
      matched: route.address,
      kind: route.kind,
      tag: route.tag,
      at,
      auth: {},
    };
    try {
      await env.MAIL.put(key, copy, {
        onlyIf: { etagDoesNotMatch: "*" },
        customMetadata: { receipt: JSON.stringify(receipt) },
        httpMetadata: { contentType: "message/rfc822" },
      });
    } catch (error) {
      await env.DB.prepare("DELETE FROM quota_reservations WHERE id=?").bind(id).run();
      throw error;
    }
  }
  await env.INGEST.send(key).catch(() =>
    console.warn('{"event":"local_receipt_awaiting_reconciliation"}'),
  );
  return true;
}

async function deliverOne(
  env: Bindings,
  item: Item,
  copy: Blob,
  recipient: string,
): Promise<LocalResult | null> {
  const host = address(recipient).host;
  const owned = await env.DB.prepare("SELECT 1 FROM domains WHERE name=?").bind(host).first();
  if (!owned) return null;
  const route = await resolveRecipient(env, recipient);
  if (!route || route === "drop") {
    const inactive = await env.DB.prepare("SELECT 1 FROM temporary_addresses WHERE canonical=?")
      .bind(recipient)
      .first();
    return {
      recipient,
      kind: "bounced",
      reason: inactive
        ? "Local disposable address is revoked or expired"
        : "Local address is unavailable",
    };
  }
  const delivered = await transfer(env, item, copy, recipient, route);
  return delivered
    ? { recipient, kind: "delivered", reason: null }
    : { recipient, kind: "failed", reason: "Local mailbox storage or inbound rate limit reached" };
}
export async function splitDelivery(env: Bindings, item: Item, letter: Outgoing, copy: Blob) {
  const local: LocalResult[] = [];
  // Only the standard submission path routes locally. Relay/redirect rules keep their own transport.
  if (item.provider !== "capture" && !letter.forwardedFrom && !letter.replyForward) {
    for (const recipient of [...letter.to, ...letter.cc, ...letter.bcc]) {
      const result = await deliverOne(env, item, copy, recipient);
      if (result) local.push(result);
    }
  }
  if (local.length) {
    const at = new Date().toISOString();
    await env.DB.batch(
      local.map((entry) =>
        env.DB.prepare(`INSERT INTO delivery_event_details
      (event_id,provider,domain,provider_id,recipient,kind,at,reason)
      VALUES(?,'local','',?,?,?,?,?)`).bind(
          "local-" + deliveryId(item.id, entry.recipient),
          item.id,
          entry.recipient,
          entry.kind,
          at,
          entry.reason,
        ),
      ),
    );
  }
  const inside = new Set(local.map((entry) => entry.recipient));
  const outside = (recipient: string) => !inside.has(recipient);
  return {
    to: letter.to.filter(outside),
    cc: letter.cc.filter(outside),
    bcc: letter.bcc.filter(outside),
  };
}
