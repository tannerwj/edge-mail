import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { mailFixture } from "./mail-fixture.mjs";
const f = await mailFixture();
const { origin, state, token, wrangler, json, start, close } = f;
let key;
const api = (op, args) =>
  fetch(origin + "/v1/" + op, {
    method: "POST",
    headers: { authorization: "Bearer " + key, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
async function call(op, args) {
  const response = await api(op, args);
  assert.equal(response.status, 200, op + " " + (response.ok ? "" : await response.text()));
  return response.json();
}
async function until(fn) {
  for (let i = 0; i < 100; i++) {
    const value = await fn();
    if (value) return value;
    await sleep(200);
  }
  return assert.fail("Local delivery did not settle");
}
try {
  wrangler(["d1", "migrations", "apply", "DB", "--local", "--persist-to", state]);
  f.sql(
    "INSERT INTO delivery_events VALUES('legacy-event','cloudflare','sending.test','message@sending.test','member@internal.test','delivered','2026-11-30T00:00:00Z','250')",
  );
  assert.deepEqual(
    f.sql("SELECT smtp_code,reason FROM delivery_event_details WHERE event_id='legacy-event'"),
    [{ smtp_code: "250", reason: null }],
  );
  await start("owner@example.test", false, { SEND_MODE: "local" });
  await json("/api/setup", { token });
  await json("/api/domains", { name: "internal.test" });
  const sender = "from@internal.test",
    receiver = "member@internal.test";
  const from = await json("/api/mailboxes", { address: sender, name: "Sender" });
  key = (await json("/api/grants", { name: "Tester", days: 1, boxes: null, scopes: ["admin"] }))
    .token;
  const second = await call("mailbox_create", { address: receiver, name: "Member" });
  const send = {
    mailbox: sender,
    to: receiver,
    subject: "Local receipt",
    body: "Check delivery without DNS",
    idempotency_key: "local-1",
    undoSeconds: 5,
  };
  const scheduled = { ...send, scheduledFor: Date.now() + 6500 };
  const job = await call("mail_send", scheduled);
  assert.equal((await call("mail_send", scheduled)).id, job.id);
  const inbox = await until(
    async () =>
      (await call("thread_search", { mailbox: receiver, q: "Local receipt" })).messages[0],
  );
  const settled = await until(async () => {
    const record = await call("outbox_get", { mailbox: from.id, id: job.id });
    return record.state === "sent" && record;
  });
  assert.equal(settled.delivery[0].provider, "local");
  assert.equal((await call("mail_send", scheduled)).id, job.id);
  const source = await call("message_explain", { mailbox: second.id, id: inbox.id });
  assert.equal(source.deliveries[0].matched_address, receiver);
  const reply = await call("draft_create", { mailbox: receiver, message: inbox.id, body: "Reply" });
  assert.equal(reply.content.to, sender);
  const revised = await call("draft_update", {
    mailbox: receiver,
    id: reply.id,
    revision: reply.revision,
    content: { body: "Short changed body" },
  });
  assert.equal(revised.content.to, sender);
  assert.equal(revised.content.body, "Short changed body");
  const scoped = await call("draft_list", { mailbox: receiver, thread: inbox.thread_id });
  assert.deepEqual(scoped, await call("draft_list", { mailbox: receiver }));
  assert.equal(scoped.drafts[0].revision, revised.revision);

  const bad = await call("mail_send", {
    ...send,
    to: "missing@internal.test",
    idempotency_key: "local-missing",
  });
  const bounced = await until(async () => {
    const record = await call("outbox_get", { mailbox: sender, id: bad.id });
    return record.state === "delivery_failed" && record;
  });
  assert.match(bounced.delivery[0].reason, /Local address/);
  const noKey = await api("mail_send", { ...send, idempotency_key: undefined });
  assert.equal(noKey.status, 400);
  assert.match((await noKey.json()).error, /idempotency_key/);
  const rpc = await fetch(origin + "/mcp", {
    method: "POST",
    headers: { authorization: "Bearer " + key, "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "execute",
        arguments: {
          code:
            "async()=>{await mail.draft_create({mailbox:'" +
            receiver +
            "',subject:'Batch draft'}); try{await mail.thread_search(null);}catch{} await mail.thread_get({mailbox:'" +
            receiver +
            "',id:'00000000000000000000000000'});}",
        },
      },
    }),
  });
  const { result } = await rpc.json();
  assert.equal(result.isError, true);
  const receipts = result.structuredContent.results;
  assert.equal(receipts[0].ok, true);
  assert.ok(receipts[0].result.id);
  assert.match(receipts[1].error, /arguments as an object/);
  assert.match(receipts[2].error, /Conversation unavailable/);
  const labels = { mailbox: receiver, label: "Plan" };
  assert.equal((await call("label_create", labels)).changed, true);
  assert.deepEqual(await call("label_list", { mailbox: receiver }), [{ label: "Plan", count: 0 }]);
  await call("label_delete", labels);
  assert.deepEqual(await call("label_list", { mailbox: receiver }), []);
  await call("contact_group_save", { mailbox: receiver, name: "Team", addresses: sender });
  assert.deepEqual((await call("contact_group_list", { mailbox: receiver })).groups[0].addresses, [
    sender,
  ]);
  assert.equal(
    (
      await api("contact_save", {
        mailbox: receiver,
        address: sender,
        name: "Person",
        group: "Team",
      })
    ).status,
    400,
  );
  await call("signature_set", { mailbox: sender, from: sender, signature: "The test team" });
  assert.equal((await call("signature_list", { mailbox: sender }))[0].signature, "The test team");
  const temporary = await call("address_create_disposable", {
    mailbox: receiver,
    label: "Round one",
    ttl_hours: 1,
  });
  const replyJob = await call("mail_reply", {
    mailbox: sender,
    message: job.id,
    to: temporary.address,
    body: "Following up at the disposable address",
    include_signature: true,
    idempotency_key: "local-reply",
    undoSeconds: 5,
  });
  const receipt = await until(async () => {
    const list = await call("address_list_disposable", { mailbox: receiver });
    return list.addresses.find(
      (entry) => entry.first_sender && entry.canonical === temporary.address,
    );
  });
  assert.equal(receipt.first_sender, sender);
  assert.match(
    (await call("message_get", { mailbox: sender, id: replyJob.id })).body,
    /The test team/,
  );
  await call("address_disable_disposable", { mailbox: receiver, address: temporary.address });
  const disabled = await call("mail_send", {
    ...send,
    to: temporary.address,
    idempotency_key: "local-disabled",
  });
  const rejected = await until(async () => {
    const status = await call("outbox_get", { mailbox: sender, id: disabled.id });
    return status.state === "delivery_failed" && status;
  });
  assert.match(rejected.delivery[0].reason, /revoked or expired/);
  assert.equal(
    (await api("mail_send", { ...send, idempotency_key: "encrypted", require_encryption: true }))
      .status,
    422,
  );
  const vacation = await call("vacation_set", { mailbox: sender, text: "Back Monday.", days: 5 });
  assert.ok(vacation.id);
  assert.ok(
    (await call("vacation_list", { mailbox: sender })).some((rule) => rule.rule_id === vacation.id),
  );
  await call("rule_disable", { mailbox: sender, id: vacation.id, revision: vacation.revision });
  assert.ok(
    (await call("audit_list", { mailbox: sender })).some(
      (entry) => entry.op === "rule_disable" && entry.object_id === vacation.id,
    ),
  );
  assert.equal(
    (await api("address_create_disposable", { mailbox: sender, label: "Receipts" })).status,
    400,
  );
  const quota = await call("send_quota_get", {});
  assert.ok(quota.default_user_daily_limit);
  assert.ok(quota.mailboxes.some((m) => m.address === sender && m.daily_used > 0));
  assert.equal(
    (await api("token_create", { name: "Admin child", days: 1, boxes: null, scopes: ["admin"] }))
      .status,
    403,
  );
  const child = await call("token_create", {
    name: "Read child",
    days: 90,
    boxes: [from.id],
    scopes: ["mail.read"],
  });
  assert.equal(child.capped_by_parent, true);

  const domain = await call("domain_add", { name: "cleanup.invalid" });
  assert.equal(domain.status.in_account, false);
  const member = await call("user_add", {
    email: "fixture@cleanup.invalid",
    mailbox: receiver,
    member_role: "editor",
  });
  assert.ok(member.next_steps.length);
  const disposableBox = await call("mailbox_create", {
    name: "Empty fixture",
    address: "empty@cleanup.invalid",
    member: "fixture@cleanup.invalid",
  });
  const duplicateBox = await api("mailbox_create", {
    name: "Duplicate",
    address: "empty@cleanup.invalid",
  });
  assert.equal(duplicateBox.status, 409);
  assert.deepEqual(await duplicateBox.json(), { error: "Mailbox address already exists" });
  assert.equal(
    (await call("mailbox_delete", { mailbox: "empty@cleanup.invalid", dry_run: true })).id,
    disposableBox.id,
  );
  await call("mailbox_delete", { mailbox: "empty@cleanup.invalid", confirm: disposableBox.id });
  await call("domain_remove", { name: "cleanup.invalid", confirm: "cleanup.invalid" });
  await call("user_remove", {
    email: "fixture@cleanup.invalid",
    confirm: "fixture@cleanup.invalid",
  });
  assert.ok(
    (await call("audit_instance_list", {})).some(
      (entry) => entry.op === "mailbox_delete" && entry.target === "empty@cleanup.invalid",
    ),
  );
  await start("owner@example.test", false, {
    SEND_FROM: "approved@sending.test",
    SEND_MAILBOX: sender,
  });
  assert.equal(
    (await api("identity_create", { mailbox: receiver, from: "unapproved@sending.test" })).status,
    400,
  );
  const configured = await call("identity_create", {
    mailbox: receiver,
    from: "approved@sending.test",
  });
  assert.equal(configured.changed, true);
  assert.equal(configured.reply_to, receiver);
  assert.equal(
    (await call("settings_get", {})).sending_identities[0].from,
    "approved@sending.test",
  );
  assert.equal(
    f.sql("SELECT sender FROM mailbox_sending_identities WHERE mailbox_id='" + second.id + "'")[0]
      .sender,
    "approved@sending.test",
  );
  console.log(
    "PASS · MCP local delivery and bounces, address lookup, drafts, batch receipts, provisioning, audit, quota and mailbox tools",
  );
} finally {
  await close();
}
