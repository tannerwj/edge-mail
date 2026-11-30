import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const { EDGE_MAIL_URL, EDGE_MAIL_TOKEN, EDGE_MAIL_MAILBOX } = process.env;
const [command, ...args] = process.argv.slice(2);
if (!EDGE_MAIL_URL || !EDGE_MAIL_TOKEN || !EDGE_MAIL_MAILBOX || !command)
  throw Error(
    "Set EDGE_MAIL_URL, EDGE_MAIL_TOKEN, EDGE_MAIL_MAILBOX and pass --check or an adapter executable",
  );

async function call(operation, data = {}) {
  const response = await fetch(new URL("/v1/" + operation, EDGE_MAIL_URL), {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + EDGE_MAIL_TOKEN },
    body: JSON.stringify({ mailbox: EDGE_MAIL_MAILBOX, ...data }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error(operation + " returned HTTP " + response.status);
  return response.json();
}

function prepare(context) {
  return new Promise((resolve, reject) => {
    const { EDGE_MAIL_TOKEN: _token, ...environment } = process.env;
    const child = spawn(command, args, {
      env: environment,
      stdio: ["pipe", "pipe", "ignore"],
      timeout: 240000,
      killSignal: "SIGKILL",
    });
    let output = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      output += chunk;
      if (output.length > 500000) child.kill();
    });
    child.stdin.on("error", reject);
    child.on("error", reject);
    child.on("close", (code) => {
      try {
        if (code !== 0) throw Error("Adapter failed");
        const result = JSON.parse(output);
        if (
          result.outcome !== "skipped" &&
          !(result.outcome === "ready" && typeof result.body === "string" && result.body.trim())
        )
          throw Error("Adapter returned an invalid result");
        resolve(result);
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(JSON.stringify(context));
  });
}

const mailboxes = await call("mailbox_list");
if (!mailboxes.some(({ id }) => id === EDGE_MAIL_MAILBOX))
  throw Error("The selected mailbox is outside this credential’s scope");
if (command === "--check") {
  await call("draft_request_claim", { dry_run: true });
  console.log("Connection verified for the selected mailbox");
} else {
  for (;;) {
    try {
      const request = await call("draft_request_claim");
      if (!request) {
        await sleep(5000);
        continue;
      }
      const input = { id: request.id, lease: request.lease };
      let result;
      try {
        const message = await call("message_get", { id: request.message_id });
        const thread = await call("thread_get", { id: request.thread_id });
        result = await prepare({ message, thread });
      } catch {
        result = { outcome: "failed" };
      }
      await call("draft_request_finish", { ...input, ...result });
    } catch {
      // An abandoned lease is available again after expiry.
      console.error("Draft runner could not complete a request. Retrying shortly.");
      await sleep(5000);
    }
  }
}
