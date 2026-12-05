import { parseArgs } from "node:util";
import { readFileSync } from "node:fs";
const commands = {
  search: { operation: "thread_search", arguments: ["mailbox", "q"], optional: ["cursor"] },
  read: { operation: "message_get", arguments: ["mailbox", "id"], optional: ["offset"] },
  draft: {
    operation: "draft_create",
    arguments: ["mailbox"],
    stdin: "JSON draft fields",
    optional: ["idempotency_key", "dry_run"],
  },
  "send-status": { operation: "outbox_get", arguments: ["mailbox", "id"] },
};
function connection() {
  const url = new URL(process.env.EDGE_MAIL_URL || "");
  if (
    url.username ||
    url.password ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
  )
    throw Error("Use an HTTPS instance URL or local development host");
  const token = process.env.EDGE_MAIL_TOKEN;
  if (!token) throw Error("Set EDGE_MAIL_TOKEN to a scoped agent token");
  return { url, token };
}
function applyOptions(command, values, fields) {
  for (const key of ["offset", "cursor"]) {
    if (values[key] === undefined) continue;
    if (!command.optional?.includes(key)) throw Error("Unexpected --" + key);
    if (key === "offset" && !/^\d+$/.test(values[key]))
      throw Error("Offset must be a non-negative integer");
    fields[key] = key === "offset" ? Number(values[key]) : values[key];
  }
}
async function run() {
  const {
    positionals: [name, ...args],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean" },
      json: { type: "boolean" },
      cursor: { type: "string" },
      offset: { type: "string" },
    },
  });
  if (!name || name === "help" || name === "schema" || values.help) {
    console.log(
      name === "schema" || values.json
        ? JSON.stringify(commands, null, 2)
        : "pnpm mail search MAILBOX QUERY [--cursor CURSOR]\npnpm mail read MAILBOX ID [--offset N]\npnpm mail draft MAILBOX < draft.json\npnpm mail send-status MAILBOX ID\npnpm mail schema\nSet EDGE_MAIL_URL and EDGE_MAIL_TOKEN. Commands return JSON.",
    );
    return;
  }
  const command = Object.hasOwn(commands, name) && commands[name];
  if (!command || args.length !== command.arguments.length)
    throw Error("Unexpected arguments. Run pnpm mail help.");
  const { url, token } = connection();
  const fields = command.stdin ? JSON.parse(readFileSync(0, "utf8")) : {};
  if (!fields || typeof fields !== "object" || Array.isArray(fields))
    throw Error("Expected a JSON object on stdin");
  Object.assign(fields, Object.fromEntries(command.arguments.map((key, i) => [key, args[i]])));
  applyOptions(command, values, fields);
  const response = await fetch(new URL("/v1/" + command.operation, url), {
    method: "POST",
    redirect: "error",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(fields),
  });
  const result = await response.json();
  if (!response.ok) throw Error(response.status + " " + (result.error || "Request failed"));
  console.log(JSON.stringify(result, null, 2));
}
run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
