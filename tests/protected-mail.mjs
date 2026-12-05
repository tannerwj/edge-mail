import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import PostalMime from "postal-mime";
import { mailFixture } from "./mail-fixture.mjs";

const fixture = await mailFixture();
const { origin, token, start, state, wrangler, sql, json, request, close, logs } = fixture;
const subject = "Private Camellia Transfer";
const body = "Private Hydrangea instructions.\nSecond line.";
const password = "fictional garden checkpoint 709";
const forbidden = [subject, body.split("\n")[0], password];
const observed = [];
let browser;
let mailbox;
let base;
const mail = "outsider@outside.test";
const content = new URL(origin);
content.hostname = "localhost";

async function until(check) {
  for (let i = 0; i < 120; i++) {
    const result = await check();
    if (result) return result;
    await sleep(200);
  }
  throw Error("Timed out waiting for the protected message");
}
function noPrivateData(source, location) {
  for (const text of forbidden)
    assert.ok(!source.includes(text), "Unexpected private data in " + location);
}
async function persistedFiles(path) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) await persistedFiles(child);
    else if (entry.isFile()) {
      const contents = await readFile(child);
      for (const value of forbidden)
        assert.ok(!contents.includes(value), "Unexpected private data in persisted storage");
    }
  }
}
function unlock(url, key) {
  return fetch(new URL("/protected/unlock", url), {
    method: "POST",
    headers: { Origin: url.origin, "Content-Type": "application/json" },
    body: JSON.stringify({ key }),
  });
}
async function sendProtected(page, days) {
  await page.goto(origin + "/mailboxes/" + mailbox.id + "/inbox");
  await page.getByRole("button", { name: "Compose", exact: true }).click();
  await page.getByRole("button", { name: "Protect with a password" }).click();
  const modal = page.getByRole("dialog", { name: "Protect with a password" });
  await modal.getByLabel("To", { exact: true }).fill(mail);
  await modal.getByLabel("Private subject").fill(subject);
  await modal.getByLabel("Private message").fill(body);
  await modal.getByLabel("Password", { exact: true }).fill(password);
  await modal.getByLabel("Expires after sending").selectOption(String(days));
  await modal.getByRole("button", { name: "Encrypt draft" }).click();
  await page.getByText("Password-protected draft", { exact: true }).waitFor();
  const id = new URL(page.url()).pathname.split("/").at(-1);
  const stored = await json(base + "/drafts/" + id);
  assert.equal(stored.content.subject, "Password-protected message");
  assert.ok(stored.content.protectedId);
  noPrivateData(JSON.stringify(stored), "draft API");
  assert.equal((await unlock(content, stored.content.protectedId)).status, 404);
  const before = Date.now();
  await page.reload();
  await page.getByText("Password-protected draft", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Send later" }).count(), 0);
  const stale = await request(base + "/drafts/" + id, {
    revision: stored.revision,
    content: { to: mail, cc: "", bcc: "", subject: "Elsewhere", body: "Changed" },
  });
  assert.equal(stale.status, 409);
  await page.getByRole("button", { name: "Remind me if no reply", exact: true }).click();
  await page.getByRole("button", { name: "1 day after sending" }).click();
  await until(async () => (await json(base + "/drafts/" + id)).content.followUpDays === 1);
  await page.reload();
  await page.getByRole("button", { name: "Remind me if no reply in 1 day" }).waitFor();
  await page.getByRole("button", { name: "Send to capture" }).click();
  await until(async () => (await json(base + "/outbox/" + id)).state === "sent");
  const raw = await (await request(base + "/archive/" + id)).text();
  noPrivateData(raw, "captured R2 MIME");
  const mime = await PostalMime.parse(raw);
  noPrivateData(mime.text, "decoded notification");
  assert.equal(mime.subject, "Password-protected message");
  assert.equal(mime.to[0].address, mail);
  const match = /Open the message: (\S+)/.exec(mime.text);
  assert.ok(match);
  const link = new URL(match[1]);
  assert.equal(link.origin, content.origin);
  assert.equal(link.pathname, "/protected");
  const [row] = sql("SELECT * FROM protected_mail WHERE outbox_id='" + id + "'");
  const cipher = JSON.parse(row.payload);
  assert.deepEqual(Object.keys(cipher), ["version", "salt", "nonce", "ciphertext"]);
  assert.equal(cipher.version, 1);
  assert.equal(cipher.salt.length, 32);
  assert.equal(cipher.nonce.length, 24);
  assert.equal(row.lifetime, days);
  const elapsed = row.expires_ms - days * 86400000;
  assert.ok(elapsed >= before && elapsed <= Date.now());
  const detail = await json(base + "/messages/" + id);
  assert.equal(detail.protectedMail.state, "active");
  return { id, link, cipher };
}

try {
  wrangler(["d1", "migrations", "apply", "DB", "--local", "--persist-to", state]);
  await start("owner@example.test");
  await json("/api/setup", { token });
  await json("/api/domains", { name: "protected.test" });
  mailbox = await json("/api/mailboxes", { name: "Sender", address: "sender@protected.test" });
  base = "/api/mailboxes/" + mailbox.id;
  browser = await chromium.launch();
  const page = await browser.newPage();
  const outside = await browser.newPage({ viewport: { width: 360, height: 740 } });
  for (const tab of [page, outside])
    tab.on("request", (entry) => observed.push(entry.url() + "\n" + (entry.postData() || "")));
  const first = await sendProtected(page, 7);
  const html = await outside.goto(first.link.href);
  assert.equal(html.status(), 200);
  assert.equal(html.headers()["cache-control"], "no-store");
  assert.match(html.headers()["content-security-policy"], /form-action 'none'/);
  assert.equal((await fetch(new URL("/api/session", first.link))).status, 404);
  const open = outside.getByRole("button", { name: "Open message" });
  const input = outside.getByLabel("Password", { exact: true });
  await input.fill("incorrect garden about");
  await open.click();
  await outside
    .getByRole("status")
    .filter({ hasText: /Could not decrypt/ })
    .waitFor();
  await input.fill(password);
  await open.click();
  await outside.getByRole("heading", { name: subject }).waitFor();
  await outside.getByText(body.split("\n")[0], { exact: false }).waitFor();
  assert.ok(await outside.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await outside.getByRole("button", { name: "Close message" }).click();
  assert.equal(await outside.getByRole("heading", { name: subject }).count(), 0);
  for (let i = 0; i < 8; i++) {
    const fetched = await unlock(first.link, first.link.hash.slice(1));
    assert.equal(fetched.status, 200);
    noPrivateData(await fetched.text(), "unlock response");
  }
  assert.equal((await unlock(first.link, first.link.hash.slice(1))).status, 429);
  await input.fill(password);
  await open.click();
  await outside.getByText("Too many attempts. Try again in 15 minutes.").waitFor();

  noPrivateData(logs(), "recipient Worker logs");
  await json("/api/users", { email: "editor@example.test" });
  await json(base + "/members", { email: "editor@example.test", role: "editor" });
  await start("editor@example.test");
  assert.equal((await request(base + "/protected/" + first.id, {})).status, 404);
  await start("owner@example.test");
  await page.goto(origin + "/mailboxes/" + mailbox.id + "/sent/messages/" + first.id);
  await page.getByRole("button", { name: "Revoke link", exact: true }).click();
  await page.getByRole("button", { name: "Revoke link now", exact: true }).click();
  await page.getByText("Link revoked", { exact: true }).waitFor();
  assert.equal((await unlock(first.link, first.link.hash.slice(1))).status, 404);
  assert.equal(sql("SELECT id FROM protected_mail WHERE outbox_id='" + first.id + "'").length, 0);

  const second = await sendProtected(page, 1);
  assert.notEqual(second.cipher.salt, first.cipher.salt);
  assert.notEqual(second.cipher.nonce, first.cipher.nonce);
  assert.notEqual(second.cipher.ciphertext, first.cipher.ciphertext);
  noPrivateData(logs(), "Worker logs");
  noPrivateData(observed.join("\n"), "browser requests");
  await persistedFiles(state);
  sql("UPDATE protected_mail SET expires_ms=1 WHERE outbox_id='" + second.id + "'");
  assert.equal(
    (await unlock(second.link, second.link.hash.slice(1))).status,
    404,
    "expiry is enforced before cleanup",
  );
  assert.equal((await json(base + "/messages/" + second.id)).protectedMail.state, "expired");
  const cron = await fetch(origin + "/cdn-cgi/handler/scheduled?cron=*/5+*+*+*+*");
  assert.ok(cron.ok);
  assert.equal(sql("SELECT id FROM protected_mail WHERE outbox_id='" + second.id + "'").length, 0);
  console.log(
    "PASS · password encryption in Compose, ciphertext-only notification and storage, public browser unlock, attempt limit, sender revocation and expiry cleanup",
  );
} finally {
  await browser?.close();
  await close();
}
