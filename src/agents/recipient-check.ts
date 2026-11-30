import { address } from "../address";
import { lookup } from "../dns";
import { Problem, type Bindings } from "../env";

async function canReceiveMail(host: string) {
  const mx = await lookup(host, "MX", 15);
  if (mx.length) return mx.some((record) => !/^0\s+\.$/.test(record));
  const records = await Promise.all([lookup(host, "A", 1), lookup(host, "AAAA", 28)]);
  return records.some((entries) => entries.length > 0);
}
export async function checkExternalRecipients(env: Bindings, recipients: string[]) {
  const hosts = [...new Set(recipients.map((recipient) => address(recipient).host))];
  const local = await env.DB.prepare(
    "SELECT name FROM domains WHERE name IN (SELECT value FROM json_each(?))",
  )
    .bind(JSON.stringify(hosts))
    .all<{ name: string }>();
  const known = new Set(local.results.map((row) => row.name));
  const unchecked: string[] = [];
  const remote = hosts.filter((host) => !known.has(host));
  for (let i = 0; i < remote.length; i += 8) {
    await Promise.all(
      remote.slice(i, i + 8).map(async (host) => {
        let accepts;
        try {
          accepts = await canReceiveMail(host);
        } catch {
          unchecked.push(host);
          return;
        }
        if (!accepts) throw new Problem(422, "Recipient domain has no mail route: " + host);
      }),
    );
  }
  return unchecked.sort();
}
