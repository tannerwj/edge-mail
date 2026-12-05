import assert from "node:assert/strict";

async function connected(fixture, token) {
  const { page, box, origin } = fixture;
  const client = page.getByRole("button", { name: "Test connection" });
  await page.getByText("Connect an MCP or HTTP client", { exact: true }).click();
  await page.getByLabel("Connection token").fill(token);
  await client.click();
  await page.getByText("Connected · 1 mailbox", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Connection token").inputValue(), "");
  const call = async (op, data = {}) => {
    const response = await fetch(origin + "/v1/" + op, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ mailbox: box, ...data }),
    });
    return { status: response.status, value: await response.json() };
  };
  return call;
}

export async function checkDraftRequestTracking(fixture, token, message, thread) {
  const { page, origin, box, json, sql } = fixture;
  await page.goto(origin + "/settings/integrations");
  const first = await connected(fixture, token);
  const base = "/api/mailboxes/" + box;
  const path = base + "/draft-request/" + thread;
  assert.equal((await json(path)).state, "waiting");
  const { value: initial } = await first("draft_request_claim");
  assert.equal(initial.message_id, message);
  assert.equal((await first("draft_request_claim")).value, null);
  sql("UPDATE draft_requests SET lease_until=0 WHERE id='" + initial.id + "'");
  const replacement = await json("/api/grants", {
    name: "Replacement draft runner",
    scopes: ["mail.read", "mail.draft"],
    boxes: [box],
    days: 1,
  });
  await page.goto(origin + "/settings/integrations");
  const second = await connected(fixture, replacement.token);
  const { value: reclaimed } = await second("draft_request_claim");
  assert.equal(reclaimed.id, initial.id);
  assert.notEqual(reclaimed.lease, initial.lease);
  assert.equal(
    (await first("draft_request_finish", { ...initial, outcome: "ready", body: "Stale result" }))
      .status,
    409,
  );
  const skip = await second("draft_request_finish", {
    id: reclaimed.id,
    lease: reclaimed.lease,
    outcome: "skipped",
  });
  assert.equal(skip.value.state, "skipped");
  assert.ok(
    (await json(base + "/thread-drafts/" + thread)).every((draft) => draft.id !== initial.id),
  );
  await page.goto(origin + "/mailboxes/" + box + "/inbox/messages/" + message);
  await page.getByRole("button", { name: "Reply", exact: true }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: /request a draft|retry request/i }).count(),
    0,
  );
  assert.equal((await json(path, { action: "retry" })).state, "waiting");
  await page.reload();
  await page.getByRole("button", { name: "Reply", exact: true }).waitFor();
  assert.equal(await page.getByText("Waiting for an agent", { exact: true }).count(), 0);
  const { value: retry } = await second("draft_request_claim");
  const proposed = {
    id: retry.id,
    lease: retry.lease,
    outcome: "ready",
    body: "Fictional tracked draft for review.",
  };
  assert.equal((await second("draft_request_finish", proposed)).value.state, "ready");
  assert.equal((await second("draft_request_finish", proposed)).value.id, initial.id);
  await checkInlineReview(fixture, retry.id);
  console.log(
    "PASS draft request tracking · scoped connection, re-lease, no reply, one stored draft, stale review and undo",
  );
}

async function checkInlineReview({ page, box, json }, id) {
  const card = page
    .locator(".thread-drafts > div")
    .filter({ hasText: "Fictional tracked draft for review." });
  await card.getByRole("button", { name: "Review draft" }).click();
  const dialog = page.getByRole("dialog", { name: "Review draft", exact: true });
  await dialog.getByText("Fictional tracked draft for review.", { exact: true }).waitFor();
  const path = "/api/mailboxes/" + box + "/drafts/" + id;
  const current = await json(path);
  await json(path, {
    revision: current.revision,
    content: { ...current.content, body: "Updated while reviewing." },
  });
  await dialog.getByRole("button", { name: "Discard", exact: true }).click();
  await dialog.getByRole("button", { name: "Review latest draft" }).click();
  await dialog.getByText("Updated while reviewing.", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Discard", exact: true }).click();
  await page.getByRole("button", { name: "Undo discard" }).click();
  await page
    .getByRole("dialog", { name: "Compose", exact: true })
    .getByLabel("Message", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Close compose" }).click();
}
