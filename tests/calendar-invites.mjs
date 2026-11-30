import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import PostalMime from "postal-mime";
import { mailFixture } from "./mail-fixture.mjs";

const fixture = await mailFixture();
const { origin, token, start, state, wrangler, sql, json, request, close } = fixture;
const recipient = "team@calendar.test";
const organizer = "calendar@organizer.test";
let browser;
async function receive(file, subject, sequence, type = "text/calendar") {
  const source = file
    ? await readFile(new URL("./fixtures/calendar/" + file + ".ics", import.meta.url), "utf8")
    : "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Missing end";
  const mime = [
    "From: " + organizer,
    "To: " + recipient,
    "Subject: " + subject,
    "Message-ID: <calendar-" + sequence + "@organizer.test>",
    "MIME-Version: 1.0",
    "Content-Type: " + type + (file === "cancel" ? "; method=CANCEL" : "; method=REQUEST"),
    ...(type === "application/ics"
      ? ['Content-Disposition: attachment; filename="invite.ics"']
      : []),
    "",
    source.trim().replace(/\r?\n/g, "\r\n"),
    "",
  ].join("\r\n");
  const response = await fetch(
    origin +
      "/cdn-cgi/local/email?" +
      new URLSearchParams({
        from: organizer,
        to: recipient,
      }),
    { method: "POST", body: mime },
  );
  assert.ok(response.ok);
  const path = base + "/messages?q=" + encodeURIComponent('subject:"' + subject + '"');
  for (let attempt = 0; attempt < 90; attempt++) {
    const message = (await json(path)).messages[0];
    if (message) return message.id;
    await sleep(150);
  }
  throw Error("Invitation was not indexed");
}
let base;
try {
  wrangler(["d1", "migrations", "apply", "DB", "--local", "--persist-to", state]);
  await start("owner@example.test");
  await json("/api/setup", { token });
  await json("/api/domains", { name: "calendar.test" });
  const { id: box } = await json("/api/mailboxes", { name: "Team", address: recipient });
  base = "/api/mailboxes/" + box;
  browser = await chromium.launch();
  const page = await browser.newPage({
    locale: "en-US",
    timezoneId: "America/Los_Angeles",
    viewport: { width: 390, height: 850 },
  });
  const google = await receive("google", "Google request", 1);
  await page.goto(origin + "/mailboxes/" + box + "/inbox/messages/" + google);
  const card = page.getByRole("article", { name: "Calendar invitation" });
  await card.getByRole("heading", { name: "Google planning series" }).waitFor();
  await card.getByText("6:00 AM", { exact: false }).waitFor();
  await card.getByText("Main campus, room 4").waitFor();
  await card.getByText("Casey Organizer · " + organizer).waitFor();
  await card.getByText("Repeats every week on Monday, Wednesday for 5 occurrences").waitFor();
  await card.getByRole("button", { name: "Accept", exact: true }).click();
  await card
    .getByRole("status")
    .filter({ hasText: /^Accepted$/ })
    .waitFor();
  await page.reload();
  await card
    .getByRole("status")
    .filter({ hasText: /^Accepted$/ })
    .waitFor();
  const [sent] = sql("SELECT id,from_addr FROM outbox WHERE parent='" + google + "'");
  assert.equal(sent.from_addr, recipient);
  const duplicate = await json(base + "/calendar/" + google, {
    part: 0,
    index: 0,
    answer: "ACCEPTED",
  });
  assert.equal(duplicate.state, "sent");
  assert.equal(sql("SELECT id FROM outbox WHERE parent='" + google + "'").length, 1);
  const raw = await (await request(base + "/archive/" + sent.id)).text();
  assert.match(raw, /Content-Type: text\/calendar; method=REPLY/);
  const mail = await PostalMime.parse(raw);
  const reply = new TextDecoder().decode(mail.attachments[0].content);
  assert.match(reply, /ATTENDEE;PARTSTAT=ACCEPTED:mailto:team@calendar.test/);
  assert.doesNotMatch(reply, /RECURRENCE-ID/);
  assert.equal(mail.to[0].address, organizer);
  const cancel = await receive("cancel", "Google cancellation", 2);
  await page.reload();
  await card
    .getByRole("status")
    .filter({ hasText: /^Cancelled$/ })
    .waitFor();
  assert.equal(await card.getByRole("button", { name: "Accept", exact: true }).count(), 0);
  assert.equal(
    (await request(base + "/calendar/" + google, { part: 0, index: 0, answer: "DECLINED" })).status,
    409,
  );
  await page.goto(origin + "/mailboxes/" + box + "/inbox/messages/" + cancel);
  await card
    .getByRole("status")
    .filter({ hasText: /^Cancelled$/ })
    .waitFor();

  const outlook = await receive("outlook", "Outlook request", 3, "application/ics");
  await page.goto(origin + "/mailboxes/" + box + "/inbox/messages/" + outlook);
  await card.getByText("This occurrence only").waitFor();
  await card.locator('time[datetime="2026-12-01T18:00:00.000Z"]').waitFor();
  await card.getByRole("button", { name: "Decline", exact: true }).click();
  await card
    .getByRole("status")
    .filter({ hasText: /^Declined$/ })
    .waitFor();
  const [instance] = sql("SELECT id FROM outbox WHERE parent='" + outlook + "'");
  const original = await PostalMime.parse(
    await (await request(base + "/archive/" + instance.id)).text(),
  );
  const instanceReply = new TextDecoder().decode(original.attachments[0].content);
  assert.match(instanceReply, /RECURRENCE-ID;TZID=Pacific Standard Time:20261201T090000/);
  assert.match(instanceReply, /BEGIN:VTIMEZONE/);

  const apple = await receive("apple", "Apple request", 4);
  await page.goto(origin + "/mailboxes/" + box + "/inbox/messages/" + apple);
  await card.getByText("Dec 2, 2026 (all day)").waitFor();
  const downloaded = page.waitForEvent("download");
  await card.getByRole("button", { name: "Add to calendar (.ics)" }).click();
  const file = await downloaded;
  const clean = await readFile(await file.path(), "utf8");
  assert.match(clean, /DTSTART;VALUE=DATE:20261202/);
  assert.doesNotMatch(clean, /VALARM|METHOD|ATTENDEE|ORGANIZER/);
  const auckland = await receive("apple-auckland", "Apple Auckland request", 5);
  await page.goto(origin + "/mailboxes/" + box + "/inbox/messages/" + auckland);
  await card.getByRole("heading", { name: "Apple site review" }).waitFor();
  await card.locator('time[datetime="2026-11-30T02:30:00.000Z"]').waitFor();
  await card.getByText("Review room", { exact: true }).waitFor();
  const broken = await receive(null, "Broken invite", 6, "application/ics");
  await page.goto(origin + "/mailboxes/" + box + "/inbox/messages/" + broken);
  await page.getByRole("button", { name: "Download invite.ics" }).waitFor();
  assert.deepEqual(await json(base + "/calendar/" + broken + "?part=0"), { events: [] });
  assert.equal(await card.count(), 0);
  console.log(
    "PASS · Google, Outlook and Apple invitations, viewer timezone, recurring and per-occurrence RSVP, cancellation, safe export and malformed attachment fallback",
  );
} finally {
  await browser?.close();
  await close();
}
