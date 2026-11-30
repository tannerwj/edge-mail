import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { ulid } from "ulid";
import { mailFixture } from "../tests/mail-fixture.mjs";

const demo = await mailFixture();
const mailboxes = [
  ["studio.test", "hello", "Studio inquiries", "projects"],
  ["studio.test", "billing", "Studio billing", "invoices"],
  ["household.test", "orders", "Household orders", "returns"],
  ["household.test", "family", "Family updates", "school"],
];
const mail = [
  ["inbox", ["Your pickup is ready", "A quick question about Friday"]],
  ["starred", ["Confirmation and reference number", "Updated itinerary"]],
  ["archive", ["October receipt", "September account summary"]],
  ["spam", ["Claim your mystery prize", "Exclusive mystery offer"]],
  ["trash", ["Old invoice copy", "Superseded reservation"]],
  ["snoozed", ["Review next month's statement", "Check the delivery window"]],
  ["follow-ups", ["Waiting on quote", "Confirm the new date"]],
];

async function waitFor(read, ready) {
  for (let i = 0; i < 90; i++) {
    const value = await read();
    if (ready(value)) return value;
    await sleep(500);
  }
  throw Error("Local demo mail did not become available");
}

async function deliver(to, subject, attachment) {
  const from = "Casey <casey@sender.test>";
  const note = "Hi, here is the latest update. Reply if you have any questions.";
  const content = attachment
    ? [
        'Content-Type: multipart/mixed; boundary="demo-mail"',
        "",
        "--demo-mail",
        "Content-Type: text/plain; charset=utf-8",
        "",
        note,
        "--demo-mail",
        'Content-Type: text/plain; name="pickup-details.txt"',
        'Content-Disposition: attachment; filename="pickup-details.txt"',
        "",
        "Pickup available on Friday from 10 AM to 5 PM.",
        "--demo-mail--",
        "",
      ]
    : ["Content-Type: text/plain; charset=utf-8", "", note, "", "Casey"];
  const response = await fetch(
    demo.origin + "/cdn-cgi/local/email?" + new URLSearchParams({ from: "casey@sender.test", to }),
    {
      method: "POST",
      body: [
        "From: " + from,
        "To: " + to,
        "Message-ID: <" + crypto.randomUUID() + "@sender.test>",
        "Subject: " + subject,
        ...content,
      ].join("\r\n"),
    },
  );
  assert.ok(response.ok, "The local email handler accepted " + subject);
}

async function arrange(path) {
  const received = await waitFor(
    () => demo.json(path + "/messages?group=thread"),
    ({ messages }) => messages.length === mail.length * 2,
  );
  for (const [folder, subjects] of mail) {
    const ids = received.messages.filter((m) => subjects.includes(m.subject));
    assert.equal(ids.length, subjects.length);
    if (folder === "inbox") continue;
    if (folder === "snoozed" || folder === "follow-ups") {
      await demo.json(path + "/reminders", {
        action: folder === "snoozed" ? "thread_snooze" : "thread_follow_up",
        at: Date.now() + 2 * 86400000,
        ids: ids.map((m) => m.thread_id),
      });
    } else {
      await demo.json(path + "/triage", {
        ids: ids.map((m) => m.id),
        ...(folder === "starred"
          ? { field: "starred", value: true }
          : { field: "folder", value: folder }),
      });
    }
  }
}

async function addWork(path) {
  const create = (subject) =>
    demo.json(path + "/drafts", {
      id: ulid(),
      content: {
        to: "casey@sender.test",
        cc: "",
        bcc: "",
        subject,
        body: "Hi Casey, here is the update we discussed. Let me know what works for you.",
      },
    });
  await create("Reply about the new estimate");
  await create("Notes for the next order");
  for (const [index, subject] of [
    "Friday reminder",
    "Next week’s check-in",
    "Thanks for the update",
    "Reservation confirmed",
  ].entries()) {
    const draft = await create(subject);
    const item = await demo.json(path + "/outbox/" + draft.id, {
      action: "send",
      revision: draft.revision,
      undoSeconds: 5,
      ...(index < 2 ? { scheduledFor: Date.now() + (index + 1) * 86400000 } : {}),
      reopen: true,
    });
    assert.equal(item.provider, "capture");
  }
}

async function populate() {
  demo.wrangler(["d1", "migrations", "apply", "DB", "--local", "--persist-to", demo.state]);
  await demo.start("owner@example.test");
  await demo.json("/api/setup", { token: demo.token });
  const domains = new Set();
  const paths = [];
  const pins = ["workspace:"];
  for (const [domain, local, name, alias] of mailboxes) {
    if (!domains.has(domain)) {
      await demo.json("/api/domains", { name: domain });
      domains.add(domain);
    }
    const address = local + "@" + domain;
    const alt = alias + "@" + domain;
    const { id } = await demo.json("/api/mailboxes", { address, name });
    const path = "/api/mailboxes/" + id;
    paths.push(path);
    if (pins.length < 4) pins.push("box:" + id);
    await demo.json(path + "/aliases", { address: alt });
    await demo.json(path + "/addresses", { address: alt, purpose: name + " routing" });
    for (const [folder, subjects] of mail)
      for (const [index, subject] of subjects.entries())
        await deliver(index ? alt : address, subject, folder === "inbox");
    await arrange(path);
    await addWork(path);
  }
  const saved = await demo.json("/api/sidebar-layout");
  await demo.json("/api/sidebar-layout", {
    version: saved?.version ?? null,
    layout: { pinned: pins, hidden: [], order: [], collapsed: {} },
  });
  for (const path of paths) {
    await waitFor(
      () => demo.json(path + "/messages?folder=sent&group=thread"),
      ({ messages }) => messages.length === 2,
    );
    for (const [folder] of mail) {
      const { messages } = await demo.json(path + "/messages?group=thread&folder=" + folder);
      assert.ok(messages.length >= 2, "The demo has at least two messages in " + folder);
    }
  }
}

try {
  await populate();
  console.log(demo.origin + "/inboxes");
  await new Promise((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
} finally {
  await demo.close();
}
