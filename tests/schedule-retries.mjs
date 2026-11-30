import assert from "node:assert/strict";
import { ulid } from "ulid";
import { mailFixture } from "./mail-fixture.mjs";

const { token, state, wrangler, start, request, json, close } = await mailFixture();
try {
  wrangler(["d1", "migrations", "apply", "DB", "--local", "--persist-to", state]);
  await start("owner@example.test");
  await json("/api/setup", { token });
  await json("/api/domains", { name: "schedule.test" });
  const box = await json("/api/mailboxes", { address: "office@schedule.test", name: "Office" });
  const drafts = "/api/mailboxes/" + box.id + "/drafts";
  const draft = await json(drafts, {
    id: ulid(),
    content: {
      to: "customer@outside.test",
      cc: "",
      bcc: "",
      subject: "Pickup",
      body: "Your order is ready.",
    },
  });
  const outbox = "/api/mailboxes/" + box.id + "/outbox/" + draft.id;
  const original = Date.now() + 3_600_000;
  const later = original + 3_600_000;
  await json(outbox, { action: "send", revision: draft.revision, scheduledFor: original });
  const first = {
    action: "reschedule",
    expectedDue: original,
    expectedRevision: 0,
    scheduledFor: later,
  };
  assert.equal((await json(outbox, first)).due_ms, later);
  assert.equal((await json(outbox, first)).due_ms, later, "a retry may recover the latest result");
  assert.equal(
    (await json(outbox, {
      ...first,
      expectedDue: later,
      expectedRevision: 1,
      scheduledFor: original,
    })).due_ms,
    original,
  );
  const retry = await request(outbox, first);
  const current = await json(outbox);
  assert.deepEqual(
    { status: retry.status, due: current.due_ms },
    { status: 409, due: original },
    "the first request must stay stale even when the user chooses the original time again",
  );
  assert.equal(current.schedule_revision, 2, "only the two accepted changes advance the revision");
  const legacy = await request(outbox, {
    action: first.action,
    expectedDue: original,
    scheduledFor: later,
  });
  assert.equal(legacy.status, 400, "a cached client must reload to use revision-guarded changes");
  assert.equal((await json(outbox)).due_ms, original);
  console.log("PASS · a delayed schedule retry cannot overwrite the user's restored send time");
} finally {
  await close();
}
