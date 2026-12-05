import { checkMailViews } from "./mail-views.mjs";
import { checkDeliveryActivity } from "./delivery-activity.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { mailFixture } from "./mail-fixture.mjs";

const f = await mailFixture(),
  { json, origin, sql } = f;
let browser;
async function until(read) {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (value) return value;
    await sleep(200);
  }
  return assert.fail("Local job did not finish");
}
try {
  f.wrangler(["d1", "migrations", "apply", "DB", "--local", "--persist-to", f.state]);
  await f.start("owner@example.test");
  await json("/api/setup", { token: f.token });
  await json("/api/domains", { name: "sample.test" });
  const box = (await json("/api/mailboxes", { name: "Service desk", address: "desk@sample.test" }))
    .id;
  const { token } = await json("/api/grants", {
    name: "Desk agent",
    days: 1,
    boxes: [box],
    scopes: ["admin"],
    policy: { mode: "hold_all" },
  });
  const cli = (args, input) =>
    JSON.parse(
      execFileSync(process.execPath, ["scripts/mail.mjs", ...args], {
        input,
        encoding: "utf8",
        env: { ...process.env, EDGE_MAIL_URL: origin, EDGE_MAIL_TOKEN: token },
      }),
    );
  assert.equal(cli(["schema"]).read.operation, "message_get");
  assert.ok(
    cli(["draft", box], JSON.stringify({ subject: "Private note", body: "Prepare a reply." })).id,
  );
  const response = await fetch(origin + "/v1/mail_send", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({
      mailbox: box,
      to: "buyer@fiction.test",
      subject: "Delivery confirmation",
      body: "Monday.",
      idempotency_key: "review",
      undoSeconds: 5,
    }),
  });
  const held = await response.json();
  assert.ok(held.awaiting_approval, JSON.stringify(held));
  const executable = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || (existsSync(executable) ? executable : undefined),
  });
  const a = await browser.newPage(),
    b = await browser.newPage();
  for (const page of [a, b]) {
    await page.goto(origin + "/attention");
    await page.getByText("Delivery confirmation · Desk agent", { exact: true }).click();
    await page.getByText("Monday.", { exact: true }).waitFor();
  }
  await a.getByRole("button", { name: "Edit message" }).click();
  await a.getByLabel("Message", { exact: true }).fill("Tuesday.");
  await a.getByRole("button", { name: "Save for review" }).click();
  await a.getByText("Tuesday.", { exact: true }).waitFor();
  await b.getByRole("button", { name: "Approve request" }).click();
  await b.getByRole("button", { name: "Reload review" }).waitFor();
  assert.equal(cli(["send-status", box, held.id]).awaiting_approval, 1);
  await a.getByRole("button", { name: "Approve request" }).click();
  const sent = await until(async () => {
    const j = cli(["send-status", box, held.id]);
    return j.state === "sent" && j;
  });
  assert.equal(sent.attempts, 1);
  assert.equal(sent.provider_id, "capture-" + held.id);
  const [hit] = cli(["search", box, "in:sent subject:confirmation"]).messages;
  assert.ok(JSON.stringify(cli(["read", box, hit.id])).includes("Tuesday."));
  await json("/api/mailboxes/" + box + "/reminders", {
    action: "thread_follow_up",
    ids: [hit.thread_id],
    at: Date.now() + 3600000,
    if_no_reply: true,
  });
  await b.reload();
  await b.getByRole("link", { name: /Delivery confirmation/ }).click();
  // An open tab can outlive the release that supplied its hashed JavaScript files.
  const documentStart = await b.evaluate(() => performance.timeOrigin);
  const missingScripts = [];
  const retired = "**/assets/*.js";
  await b.route(retired, (route) => {
    missingScripts.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 404, body: "Retired build" });
  });
  await b.getByRole("link", { name: "Workspace settings" }).click();
  await b
    .getByLabel("Find a setting")
    .waitFor({ timeout: 5000 })
    .catch((error) => {
      throw Error("Settings failed after retiring scripts: " + missingScripts.join(", "), {
        cause: error,
      });
    });
  await b.getByRole("link", { name: /Preferences/ }).click();
  await b.getByRole("heading", { name: "Preferences", exact: true }).waitFor();
  await b.goBack();
  await b.getByLabel("Find a setting").waitFor();
  assert.equal(await b.evaluate(() => performance.timeOrigin), documentStart);
  assert.deepEqual(missingScripts, []);
  await b.unroute(retired);
  console.log(
    "PASS · an open tab enters Settings and Preferences after its build assets retire, without reloading",
  );
  if (process.env.EDGE_MAIL_SETTINGS_SCREENSHOT)
    await b.screenshot({ path: process.env.EDGE_MAIL_SETTINGS_SCREENSHOT });
  await b.getByLabel("Find a setting").fill("archive");
  await b.getByRole("button", { name: "Filters" }).click();
  const filters = b.getByRole("dialog", { name: "Search filters" });
  await filters.getByLabel("Subject").fill("Delivery confirmation");
  await filters.getByRole("button", { name: "Apply filters" }).click();
  await b.waitForURL("**/inboxes/search/**");
  await b.getByRole("button", { name: "Edit Subject: Delivery confirmation" }).waitFor();
  const search = b.getByRole("searchbox", { name: "Search mailbox" });
  assert.equal(await search.count(), 1);
  await search.fill("subject:confirmation");
  await search.press("Enter");
  await b.waitForURL("**/inboxes/search/**");
  await b.waitForURL((url) => decodeURIComponent(url.pathname).endsWith("/~subject:confirmation"));
  const quick = b.getByRole("group", { name: "Quick filters" });
  for (const label of ["Unread", "Starred", "Has attachments"]) {
    await quick.getByRole("button", { name: label }).click();
    await quick.getByRole("button", { name: label, pressed: true }).waitFor();
  }
  assert.match(
    decodeURIComponent(new URL(b.url()).pathname),
    /subject:confirmation is:unread is:starred has:attachment/,
  );
  for (const width of [320, 390]) {
    await b.setViewportSize({ width, height: 844 });
    const labels = b
      .getByRole("group", { name: "Active search filters" })
      .getByRole("button", { name: /^Edit (Unread|Starred|Has attachment)$/ });
    assert.equal(await labels.count(), 3);
    assert.ok(
      await labels.evaluateAll((nodes) =>
        nodes.every((node) => node.scrollWidth <= node.clientWidth),
      ),
    );
    assert.ok(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await b.setViewportSize({ width: 1280, height: 800 });
  await quick.getByRole("button", { name: "Unread" }).click();
  await quick.getByRole("button", { name: "Unread", pressed: false }).waitFor();
  assert.match(
    decodeURIComponent(new URL(b.url()).pathname),
    /subject:confirmation is:starred has:attachment/,
  );
  await b.goto(origin + "/mailboxes/" + box + "/inbox");
  await quick.getByRole("button", { name: "Unread" }).click();
  await b.waitForURL((url) => decodeURIComponent(url.pathname).endsWith("/~in:inbox is:unread"));
  await quick.getByRole("button", { name: "Unread", pressed: true }).click();
  await b.waitForURL("**/mailboxes/" + box + "/inbox");
  await b.goto(origin + "/settings");
  async function command(term) {
    await b.keyboard.press("Control+k");
    const field = b.getByLabel("Find a command");
    await field.fill(term);
    await field.press("Enter");
  }
  await b.getByLabel("Find a setting").waitFor();
  await command("desk drafts");
  await b.waitForURL("**/mailboxes/" + box + "/drafts");
  await command("vacation reply");
  await b.waitForURL("**/settings/mail#vacation-reply");
  await b.goto(origin + "/mailboxes/" + box + "/sent/messages/" + hit.id);
  await b.locator(".recipient-details summary").click();
  await b.getByRole("link", { name: "Mail with buyer@fiction.test", exact: true }).click();
  await b
    .getByRole("list", { name: "Conversations" })
    .getByRole("link", { name: /Delivery confirmation/ })
    .waitFor();
  assert.deepEqual((await json("/api/inbox?q=with:uyer@fiction.test")).messages, []);
  console.log(
    "PASS · combined quick filters preserve the query, workspace commands reach mailbox folders and settings, exact correspondent history includes sent mail",
  );
  await checkDeliveryActivity({ page: b, origin, json, box });
  await checkMailViews(b, origin, box, json);
  const base = "/api/mailboxes/" + box + "/imports";
  const sep = "From user@fiction.test Thu May  7 12:00:00 2020\n";
  const big = Buffer.from(
    sep +
      "From: user@fiction.test\nSubject: Historical parcel\n\n" +
      "x".repeat(4 * 1024 * 1024) +
      "\n\n" +
      sep +
      "Subject: Second parcel\nFrom: reader@fiction.test\n\nSmall\n\n",
  );
  const info = {
    size: big.length,
    name: "History.mbox",
    kind: "mbox",
    digest: createHash("sha256").update(big).digest("hex"),
  };
  const job = await json(base, info),
    part = 4 * 1024 * 1024;
  const put = (at, body) =>
    fetch(origin + base + "/" + job.id + "/" + at, { method: "PUT", headers: { origin }, body });
  assert.equal((await put(0, big.subarray(0, part))).status, 200);
  const resumed = await json(base, info);
  assert.equal(resumed.id, job.id);
  assert.equal(resumed.uploaded, part);
  assert.equal((await put(part, big.subarray(part))).status, 200);
  await json(base + "/" + job.id + "/finish", {});
  await a.close();
  await b.close();
  const complete = await until(async () => {
    const j = (await json(base)).find((x) => x.id === job.id);
    if (j.state === "failed") assert.fail(j.error);
    return j.state === "complete" && j;
  });
  assert.equal(complete.imported, 2);
  assert.equal(complete.failed, 0);
  const next = await json(base, info);
  await json(base + "/" + next.id + "/cancel", {});
  assert.equal((await json(base)).find((x) => x.id === next.id).state, "cancelled");
  assert.equal(sql("SELECT count(*) n FROM messages WHERE subject LIKE '%parcel'")[0].n, 2);
  console.log(
    "PASS · two-tab review releases exactly one corrected capture, CLI reads/searches/drafts/reports status, attention links and global search navigate, multipart import resumes and finishes with both tabs closed",
  );
} finally {
  await browser?.close();
  await f.close();
}
