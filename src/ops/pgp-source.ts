import { permitted } from "../content-ticket";
import { Problem, type Bindings } from "../env";
import { storedProtection } from "../mail-protection";
import { armorStart, armorEnd } from "../pgp-format";
import { MAX_RAW } from "./receipt";

export async function pgpSource(env: Bindings, user: string, box: string, message: string) {
  const item = await permitted(env, user, box, message);
  if (!item?.raw_key) throw new Problem(404, "OpenPGP message unavailable");
  const body = await env.MAIL.get(item.body_key, { range: { offset: 0, length: 131072 } });
  const protection = await storedProtection(env, item.raw_key, body?.customMetadata?.protection);
  const text = (await body?.text()) || "";
  if (protection !== "pgp" && !(armorStart(text) && armorEnd(text)))
    throw new Problem(404, "OpenPGP message unavailable");
  const raw = await env.MAIL.get(item.raw_key);
  if (!raw) throw new Problem(404, "Original message unavailable");
  if (raw.size > MAX_RAW) {
    await raw.body.cancel();
    throw new Problem(413, "Encrypted message exceeds the mail size limit");
  }
  return new Response(raw.body, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="encrypted-message.eml"',
      "Content-Length": String(raw.size),
    },
  });
}
