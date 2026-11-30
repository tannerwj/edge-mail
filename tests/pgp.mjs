import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { generateKey, decrypt, decryptKey, readMessage, readPrivateKey } from "openpgp";
import PostalMime from "postal-mime";
import { mailFixture } from "./mail-fixture.mjs";

const fixture = await mailFixture();
const { origin, token, start, state, wrangler, json, request, close } = fixture;
let browser;
const sender = "sender@pgp.test";
const receiver = "receiver@pgp.test";
const passphrase = "fictional fixture passphrase";
const subject = "Orchid schedule for Zürich";
const secret = "CranberryPrivateBodyToken";
const body = secret + "\n\nPrivate note for the release test.";
async function until(fn) {
  for (let i = 0; i < 120; i++) {
    const result = await fn();
    if (result) return result;
    await sleep(200);
  }
  throw Error("Timed out waiting for the encrypted fixture");
}
async function receive(text, to) {
  const response = await fetch(
    origin + "/cdn-cgi/local/email?" + new URLSearchParams({ from: sender, to }),
    {
      method: "POST",
      body: text,
    },
  );
  assert.ok(response.ok);
}
try {
  wrangler(["d1", "migrations", "apply", "DB", "--local", "--persist-to", state]);
  await start("owner@example.test");
  await json("/api/setup", { token });
  await json("/api/domains", { name: "pgp.test" });
  const from = await json("/api/mailboxes", { name: "Sender", address: sender });
  const to = await json("/api/mailboxes", { name: "Receiver", address: receiver });
  await json("/api/users", { email: "reader@example.test" });
  await json("/api/mailboxes/" + to.id + "/members", {
    email: "reader@example.test",
    role: "reader",
  });
  const keys = await generateKey({
    type: "rsa",
    rsaBits: 2048,
    userIDs: [{ email: receiver }],
    passphrase,
  });
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const requests = [];
  page.on("request", (entry) => requests.push(entry.url() + "\n" + (entry.postData() || "")));
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(origin + "/mailboxes/" + from.id + "/inbox");
  await button("Compose").click();
  await button("Encrypt with OpenPGP").click();
  const encryption = page.getByRole("dialog", { name: "Encrypt with OpenPGP", exact: true });
  await encryption.getByLabel("To", { exact: true }).fill(receiver);
  await encryption.getByLabel("Private subject", { exact: true }).fill(subject);
  await encryption.getByLabel("Private message", { exact: true }).fill(body);
  await encryption.getByLabel("Recipient public key", { exact: true }).fill(keys.publicKey);
  await button("Check public key").click();
  const publicFingerprint = (await readPrivateKey({ armoredKey: keys.privateKey }))
    .getFingerprint()
    .toUpperCase();
  assert.equal(
    (await encryption.locator("code").innerText()).replaceAll(" ", ""),
    publicFingerprint,
  );
  await button("Encrypt draft").click();
  await encryption.waitFor({ state: "hidden" });
  await page.getByText("Encrypted draft", { exact: true }).waitFor();
  const id = new URL(page.url()).pathname.split("/").at(-1);
  const sentPath = "/api/mailboxes/" + from.id;
  const stored = await until(async () => {
    const row = await json(sentPath + "/drafts/" + id);
    return row.content.pgp && row;
  });
  assert.equal(stored.content.subject, "Encrypted message");
  assert.match(stored.content.body, /^-----BEGIN PGP MESSAGE-----/);
  assert.ok(!JSON.stringify(stored).includes(secret));
  assert.equal(
    (
      await request(sentPath + "/drafts/" + id, {
        revision: stored.revision,
        content: { ...stored.content, body },
      })
    ).status,
    400,
    "an encrypted draft must reject a plaintext replacement",
  );
  assert.ok(!requests.join("\n").includes(secret));
  assert.ok(!requests.join("\n").includes("Orchid schedule"));

  await page.reload();
  await page.getByText("Encrypted draft", { exact: true }).waitFor();
  await button("Send to capture").click();
  await until(async () => {
    const item = await json(sentPath + "/outbox/" + id);
    if (["deferred", "uncertain", "failed", "delivery_failed"].includes(item.state))
      throw Error("PGP outbox did not deliver: " + JSON.stringify(item));
    return item.state === "sent";
  });
  const kept = await json(sentPath + "/messages/" + id);
  assert.equal(kept.protection, "pgp");
  assert.equal(kept.body, "OpenPGP-encrypted message");

  const copy = await request(sentPath + "/pgp/" + id);
  assert.equal(copy.status, 200);
  assert.equal(copy.headers.get("cache-control"), "private, no-store");
  const raw = await copy.text();
  assert.doesNotMatch(raw, /CranberryPrivateBodyToken|Orchid schedule/);
  const outer = await PostalMime.parse(raw);
  assert.equal(outer.subject, "Encrypted message");
  assert.match(
    outer.headers.find((h) => h.key === "content-type").value,
    /multipart\/encrypted.*application\/pgp-encrypted/i,
  );
  assert.equal(outer.attachments.length, 2);
  const key = await decryptKey({
    privateKey: await readPrivateKey({ armoredKey: keys.privateKey }),
    passphrase,
  });
  const armor = new TextDecoder().decode(outer.attachments[1].content);
  const opened = await decrypt({
    message: await readMessage({ armoredMessage: armor }),
    decryptionKeys: key,
    format: "binary",
  });
  const inner = await PostalMime.parse(opened.data);
  assert.equal(inner.subject, subject);
  assert.equal(inner.text.trim(), body);

  await receive(raw, receiver);
  await receive(
    [
      "From: " + sender,
      "To: " + receiver,
      "Subject: Ordinary mail",
      "Message-ID: <ordinary@pgp.test>",
      "",
      "ApricotOrdinaryBodyToken",
    ].join("\r\n"),
    receiver,
  );
  const inbox = "/api/mailboxes/" + to.id;
  const incoming = await until(
    async () => (await json(inbox + "/messages?q=subject:Encrypted")).messages[0],
  );
  await until(
    async () => (await json(inbox + "/messages?q=ApricotOrdinaryBodyToken")).messages.length,
  );
  assert.deepEqual((await json(inbox + "/messages?q=" + secret)).messages, []);
  assert.equal(
    (await request(inbox + "/pgp/" + id)).status,
    404,
    "another mailbox's message ID cannot read the original",
  );
  await page.goto(origin + "/mailboxes/" + to.id + "/inbox/messages/" + incoming.id);
  await button("Open encrypted message").click();
  const viewer = page.getByRole("dialog", { name: "Open encrypted message", exact: true });
  await viewer.getByLabel("OpenPGP private key").fill(keys.privateKey);
  await viewer.getByLabel("Key passphrase").fill("wrong");
  await button("Decrypt locally").click();
  await viewer.getByRole("alert").waitFor();
  await viewer.getByLabel("Key passphrase").fill(passphrase);
  await button("Decrypt locally").click();
  await viewer.getByRole("heading", { name: subject, exact: true }).waitFor();
  await viewer.getByText(secret, { exact: false }).waitFor();
  assert.ok(await viewer.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await button("Close open encrypted message").click();
  assert.equal(await page.getByText(secret, { exact: false }).count(), 0);
  assert.ok(!requests.join("\n").includes(secret));
  assert.ok(!requests.join("\n").includes(passphrase));
  assert.ok(!requests.join("\n").includes("BEGIN PGP PRIVATE KEY BLOCK"));

  await start("reader@example.test");
  assert.equal((await request(inbox + "/pgp/" + incoming.id)).status, 200);
  assert.equal((await request(sentPath + "/pgp/" + id)).status, 404);

  console.log(
    "PASS · browser OpenPGP encryption and local unlock, ciphertext-only drafts and delivery, PGP/MIME, mailbox isolation and ordinary search",
  );
} finally {
  await browser?.close();
  await close();
}
