import { checkDraftRequestTracking } from "./draft-request-tracking.mjs";
import assert from "node:assert/strict";
import { ulid } from "ulid";

const label = "Agent reply requested";
const body = "Tuesday after 2 PM works for the studio.";

async function arrive(origin, subject) {
  const sender = "casey@external.test",
    to = "support@mail.test";
  const response = await fetch(
    origin + "/cdn-cgi/local/email?" + new URLSearchParams({ from: sender, to }),
    {
      method: "POST",
      body: [
        "From: Casey <" + sender + ">",
        "To: " + to,
        "Message-ID: <" + crypto.randomUUID() + "@external.test>",
        "Subject: " + subject,
        "Content-Type: text/plain; charset=utf-8",
        "",
        "Would Tuesday work for pickup?",
      ].join("\r\n"),
    },
  );
  assert.ok(response.ok);
}

async function createRuleAndGrant({ box, origin, page }) {
  await page.goto(origin + "/settings/mail");
  await page.getByText("Mail rules", { exact: true }).click();
  await page.getByLabel("Rules for mailbox").selectOption(box);
  await page.getByLabel("Rule name").fill("External pickup drafts");
  await page.getByLabel("Match on").selectOption("subject");
  await page.getByLabel("Match value").fill("Review fixture pickup");
  await page.getByLabel("When matched").selectOption("label");
  await page.getByLabel("Rule label").fill(label);
  await page.getByRole("button", { name: "Save rule" }).click();
  await page.getByText("Rule saved.", { exact: true }).waitFor();
  await page.goto(origin + "/settings/integrations");
  await page.getByText("Connect an MCP or HTTP client", { exact: true }).click();
  await page.getByText(origin + "/mcp", { exact: true }).waitFor();
  await page.getByText("Connected agents", { exact: true }).click();
  await page.getByLabel("Token name").fill("Fixture draft runner");
  await page.getByLabel("Save and edit drafts", { exact: true }).check();
  await page.getByLabel("All current and future mailboxes I can access").uncheck();
  await page.getByRole("checkbox", { name: "support@mail.test", exact: true }).check();
  await page.getByRole("button", { name: "Create API token" }).click();
  await page
    .getByText("support@mail.test · Read mail, Save and edit drafts", { exact: true })
    .waitFor();
  return page.getByLabel("New API token").inputValue();
}

function connector(origin, token) {
  const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  const post = (path, payload) =>
    fetch(origin + path, { method: "POST", headers, body: JSON.stringify(payload) });
  async function call(name, payload) {
    const response = await post("/v1/" + name, payload);
    assert.ok(response.ok, name + " " + (!response.ok ? await response.text() : ""));
    return response.json();
  }
  async function createViaMcp(payload) {
    const response = await post("/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "execute",
        arguments: { code: "async()=>await mail.draft_create(" + JSON.stringify(payload) + ")" },
      },
    });
    const { result } = await response.json();
    assert.equal(result.isError, false);
    return result.structuredContent.result;
  }
  return { post, call, createViaMcp };
}

export async function checkExternalDrafts(fixture) {
  const { box, privateBox, origin, start, json, request } = fixture;
  await start("owner@example.test");
  assert.equal((await request("/api/mailboxes/" + box + "/assistant")).status, 404);
  const token = await createRuleAndGrant(fixture);
  const { post, call, createViaMcp } = connector(origin, token);
  const filter = 'in:inbox label:"' + label + '"';
  const { cursor } = await call("message_wait", { mailbox: box, filter, timeout: 0 });
  await arrive(origin, "Unmatched pickup fixture");
  await arrive(origin, "Review fixture pickup");
  const { message } = await call("message_wait", { mailbox: box, filter, cursor, timeout: 25 });
  assert.equal(message.subject, "Review fixture pickup");
  const full = await call("message_get", { mailbox: box, id: message.id });
  const thread = full.thread.thread_id;
  assert.deepEqual(await call("draft_list", { mailbox: box, thread }), { drafts: [] });
  assert.equal((await post("/v1/draft_list", { mailbox: privateBox, thread })).status, 403);
  const payload = { mailbox: box, message: message.id, body, idempotency_key: "reply:" + thread };
  const draft = await createViaMcp(payload);
  assert.equal((await call("draft_create", payload)).id, draft.id);
  assert.equal(
    (await post("/v1/draft_create", { ...payload, body: "Changed request" })).status,
    409,
  );
  assert.equal(
    (
      await post("/v1/draft_send", {
        mailbox: box,
        id: draft.id,
        revision: draft.revision,
        idempotency_key: "blocked-send:" + draft.id,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await post("/v1/message_triage", {
        mailbox: box,
        ids: [message.id],
        field: "is_read",
        value: true,
      })
    ).status,
    403,
  );
  await checkReaderAndPins(fixture, message.id, thread);
  const outbox = await json("/api/mailboxes/" + box + "/outbox");
  assert.ok(outbox.items.every((item) => item.id !== draft.id));
  await checkDraftRequestTracking(fixture, token, message.id, thread);
  console.log(
    "PASS external draft runner · rule match, scoped MCP create, HTTP retry, blocked send, reader privacy and sidebar pins",
  );
}

async function checkReaderAndPins({ box, origin, page, start, json }, message, thread) {
  const target = origin + "/mailboxes/" + box + "/inbox/messages/" + message;
  await page.goto(target);
  const drafts = page.getByRole("region", { name: "Your drafts in this conversation" });
  await drafts.getByText(body, { exact: true }).waitFor();
  await drafts.getByRole("link", { name: "Continue editing" }).click();
  const compose = page.getByRole("dialog", { name: "Compose" });
  assert.equal(await compose.getByLabel("Message", { exact: true }).inputValue(), body);
  await compose.getByRole("button", { name: "Close compose" }).click();
  await page.waitForURL(target);
  const bookmarks = page.getByRole("navigation", { name: "Mail shortcuts" });
  await bookmarks.getByText("Labels", { exact: true }).click();
  await bookmarks.getByRole("button", { name: "Pin Agent reply requested", exact: true }).click();
  const pins = page.getByRole("navigation", { name: "Pinned", exact: true });
  await pins.getByRole("link", { name: /Agent reply requested/ }).waitFor();
  await pins.getByRole("link", { name: /Agent reply requested/ }).click();
  await page.waitForURL("**/search/**");
  await page.getByRole("heading", { name: "Search results", exact: true }).waitFor();
  await page.getByRole("link", { name: /Review fixture pickup/ }).waitFor();
  await checkNamedViews(page, bookmarks, pins);
  await start("box-editor@example.test");
  assert.deepEqual(await json("/api/mailboxes/" + box + "/thread-drafts/" + thread), []);
  const local = await json("/api/mailboxes/" + box + "/drafts", {
    id: ulid(),
    parent: message,
    mode: "reply",
  });
  assert.equal((await json("/api/mailboxes/" + box + "/thread-drafts/" + thread))[0].id, local.id);
  await start("owner@example.test");
  assert.ok(
    (await json("/api/mailboxes/" + box + "/thread-drafts/" + thread)).every(
      (item) => item.id !== local.id,
    ),
  );
}

async function checkNamedViews(page, bookmarks, pins) {
  const labels = bookmarks.getByText("Labels", { exact: true });
  if ((await labels.locator("..").getAttribute("open")) === null) await labels.click();
  await bookmarks.getByText("+ New label", { exact: true }).click();
  await bookmarks.getByLabel("Name for this label", { exact: true }).fill("Returns desk");
  await bookmarks.getByRole("button", { name: "Create and pin label" }).click();
  await pins.getByRole("link", { name: /Returns desk/ }).waitFor();
  await bookmarks.getByText("+ Saved view", { exact: true }).click();
  await bookmarks.getByLabel("View name").fill("Pickup follow-ups");
  await bookmarks.getByLabel("Search query").fill("pickup");
  await bookmarks.getByRole("button", { name: "Save and pin view" }).click();
  await pins.getByRole("link", { name: /Pickup follow-ups/ }).waitFor();
  await page.reload();
  await pins.getByRole("link", { name: /Pickup follow-ups/ }).waitFor();
}
