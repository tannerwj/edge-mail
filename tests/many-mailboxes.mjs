import { ulid } from "ulid";
import assert from "node:assert/strict";

export async function manyMailboxes({ page, origin, json, deliver, sql }) {
  const mailboxes = [];
  for (const domain of ["retail.test", "studio-east.test", "studio-west.test", "vendors.test"]) {
    await json("/api/domains", { name: domain });
    for (const team of ["support", "billing", "orders"]) {
      const address = team + "@" + domain;
      const { id } = await json("/api/mailboxes", {
        name: team === "support" ? "Support" : team,
        address,
      });
      const alias = team + "-desk@" + domain;
      await json("/api/mailboxes/" + id + "/aliases", { address: alias });
      mailboxes.push({ id, address, alias });
    }
  }
  const target = mailboxes[6];
  const other = mailboxes[3];
  await json("/api/mailboxes/" + target.id + "/addresses", {
    address: target.alias,
    purpose: "West coast returns",
  });
  await deliver(target.alias, "West coast return authorization");
  await preloadPins(origin, json, [target, other, ...mailboxes.slice(0, 3)]);
  await searchAcrossMailboxes(page, origin, target);
  await page.goto(origin + "/settings/mailboxes");
  const directory = page.getByRole("region", { name: "Mailbox directory" });
  await directory.getByRole("searchbox").fill(target.alias);
  assert.equal(await directory.getByRole("listitem").count(), 1);
  await directory.getByRole("link", { name: "Addresses", exact: true }).click();
  await page.waitForURL("**/mailboxes/" + target.id + "/addresses");
  await page
    .getByRole("complementary", { name: "Addresses" })
    .getByText("West coast returns")
    .waitFor();
  await page.keyboard.press("Escape");
  await page.waitForURL("**/settings/mailboxes");
  await page.goto(origin + "/inboxes");
  const pins = page.getByRole("navigation", { name: "Pinned", exact: true });
  const pinToggle = pins.getByRole("button", { name: "Pinned", exact: true });
  await pinToggle.click();
  await pins.getByRole("link").first().waitFor({ state: "hidden" });
  await pinToggle.click();
  await pins.getByRole("link").first().waitFor();
  const sidebar = page.getByRole("searchbox", { name: "Find mailbox or folder in sidebar" });
  await sidebar.fill(target.alias);
  const lookup = page.getByRole("navigation", { name: "Sidebar results", exact: true });
  const resolved = lookup.getByRole("link", { name: new RegExp(target.address) });
  await resolved.waitFor();
  assert.equal(await lookup.getByRole("link").count(), 1);
  await sidebar.press("Enter");
  await page.waitForURL("**/mailboxes/" + target.id + "/inbox");
  await page.goto(origin + "/inboxes");
  const row = page.getByRole("link", { name: /West coast return authorization/ });
  const badge = row.locator(".row-mailbox");
  await badge.waitFor();
  assert.equal(await badge.textContent(), target.address);
  const trigger = row
    .locator("..")
    .getByRole("button", { name: "Conversation actions", exact: true });
  await trigger.focus();
  await trigger.press("Enter");
  await page.getByRole("group", { name: "File conversation" }).waitFor();
  await trigger.press("Escape");
  assert.equal(await trigger.getAttribute("aria-expanded"), "false");
  const context = page.getByRole("navigation", { name: "Mailbox context" });
  await context.getByLabel("Switch mailbox · Choose mailbox").click();
  await context.getByRole("searchbox", { name: "Find mailbox or alias" }).fill(target.alias);
  await context.getByRole("link", { name: new RegExp(target.alias) }).click();
  await page.waitForURL("**/mailboxes/" + target.id + "/inbox");
  await page.getByRole("link", { name: /West coast return authorization/ }).click();
  await page.getByText("Delivered to " + target.alias, { exact: true }).waitFor();

  await page.goto(origin + "/inboxes");
  await page.getByRole("link", { name: /West coast return authorization/ }).click();
  await composeFrom(page, target);
  const browser = page.context().browser();
  const phone = await browser.newContext({
    viewport: { width: 320, height: 740 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const mobile = await phone.newPage();
    await searchAcrossMailboxes(mobile, origin, target);
    await mobile.goto(origin + "/inboxes");
    const mobileContext = mobile.getByRole("navigation", { name: "Mailbox context" });
    await mobileContext.getByLabel("Switch mailbox · Choose mailbox").tap();
    await mobileContext.getByRole("searchbox").fill(target.alias);
    await mobileContext.getByRole("link", { name: new RegExp(target.alias) }).tap();
    await mobile.waitForURL("**/mailboxes/" + target.id + "/inbox");
    await mobile.getByRole("button", { name: "Open navigation" }).tap();
    const pinned = mobile.getByRole("navigation", { name: "Pinned", exact: true });
    await pinned.getByRole("link", { name: new RegExp("Archive.*" + target.address) }).waitFor();
    await mobile
      .getByRole("searchbox", { name: "Find mailbox or folder in sidebar" })
      .fill("archive " + target.address);
    const matches = mobile.getByRole("navigation", { name: "Sidebar results", exact: true });
    await matches.getByRole("link", { name: new RegExp("Archive.*" + target.address) }).tap();
    await matches.waitFor({ state: "hidden" });
    await mobile.waitForURL("**/mailboxes/" + target.id + "/archive");
    await composeFrom(mobile, target);
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally {
    await phone.close();
  }
  await recoverFromAddress(page, origin, json, target);
  const sent = sql(
    "SELECT from_addr,reply_addr FROM outbox WHERE json_extract(letter,'$.subject')='Returns desk confirmation'",
  );
  assert.deepEqual(
    sent,
    Array.from({ length: 2 }, () => ({ from_addr: target.alias, reply_addr: target.address })),
  );
  console.log(
    "PASS many mailboxes · found receiving alias, distinguished pins on a narrow phone, and verified From and Reply-To for both sends",
  );
}

async function searchAcrossMailboxes(page, origin, box) {
  await page.goto(origin + "/inboxes");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const scope = (name) => button("Search scope · " + name);
  const input = page.getByRole("searchbox", { name: "Search mailbox" });
  await scope("All inboxes").waitFor();
  await input.fill("return authorization");
  await button("Filters").click();
  const panel = page.getByRole("dialog", { name: "Search filters" });
  await panel.getByLabel("From", { exact: true }).fill("casey@vendor.test");
  await button("Apply filters").click();
  const match = page.getByRole("link", { name: /West coast return authorization/ });
  await match.waitFor();
  await button("Edit From: casey@vendor.test").click();
  await page.getByRole("textbox", { name: "Filter value" }).fill("someone-else@vendor.test");
  await button("Apply filter").click();
  await page.getByText("No messages match this search.", { exact: true }).waitFor();
  await page.getByRole("link", { name: 'Remove filter from:"someone-else@vendor.test"' }).click();
  await match.waitFor();

  await button("Filters").click();
  await panel.getByLabel("Subject", { exact: true }).fill("West coast");
  await button("Apply filters").click();
  await button("Edit Subject: West coast").waitFor();

  async function narrow(current, value, option) {
    await scope(current).click();
    const picker = page.getByRole("dialog", { name: "Search scope" });
    await picker.getByRole("searchbox").fill(value);
    await picker.getByRole("button", { name: option }).click();
  }
  await narrow("All inboxes", "retail.test", /^retail\.test/);
  await scope("retail.test").waitFor();
  await page.getByText("No messages match this search.", { exact: true }).waitFor();
  await narrow("retail.test", box.alias, new RegExp(box.address));
  await scope(box.address).waitFor();
  await match.waitFor();
  assert.equal(await input.inputValue(), "return authorization");
  await button("Edit Subject: West coast").waitFor();
  await button("Clear filters").click();
  assert.equal(await input.inputValue(), "return authorization");
  await match.waitFor();
  await button("Clear search").click();
  await page.waitForURL("**/mailboxes/" + box.id + "/inbox");
}

async function preloadPins(origin, json, boxes) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:/);
  const saved = await json("/api/sidebar-layout");
  await json("/api/sidebar-layout", {
    version: saved?.version ?? null,
    layout: {
      pinned: boxes.map((box) => "folder:" + box.id + ":archive"),
      hidden: [],
      order: [],
      collapsed: { domains: true, mailboxes: true },
    },
  });
}

async function composeFrom(page, target) {
  await page.getByRole("button", { name: "Compose", exact: true }).click();
  const draft = page.getByRole("dialog", { name: "Compose" });
  const mailbox = draft.getByLabel("Sending mailbox");
  await mailbox.waitFor();
  assert.equal(await mailbox.inputValue(), target.id);
  const from = draft.getByLabel("From address");
  await from.selectOption({ label: target.alias + " · West coast returns" });
  await draft.getByText("Replies go to " + target.address, { exact: true }).waitFor();
  await draft.getByLabel("To", { exact: true }).fill("casey@vendor.test");
  await draft.getByLabel("To", { exact: true }).press("Enter");
  await draft.getByLabel("Subject", { exact: true }).fill("Returns desk confirmation");
  await draft.getByLabel("Message", { exact: true }).fill("Your return is confirmed.");
  const submitted = page.waitForResponse(
    (response) =>
      response.url().includes("/mailboxes/" + target.id + "/outbox/") &&
      response.request().method() === "POST",
  );
  await draft.getByRole("button", { name: "Send to capture", exact: true }).click();
  assert.ok((await submitted).ok());
  await draft.waitFor({ state: "hidden" });
}

async function recoverFromAddress(page, origin, json, target) {
  const id = ulid();
  await json("/api/mailboxes/" + target.id + "/drafts", {
    id,
    content: {
      from: "retired@studio-west.test",
      to: "casey@vendor.test",
      cc: "",
      bcc: "",
      subject: "Old draft",
      body: "Still here.",
    },
  });
  await page.goto(origin + "/mailboxes/" + target.id + "/drafts/" + id);
  const draft = page.getByRole("dialog", { name: "Compose" });
  await draft
    .getByRole("alert")
    .filter({ hasText: "The saved From address is unavailable" })
    .waitFor();
  const send = draft.getByRole("button", { name: "Send to capture", exact: true });
  assert.ok(await send.isDisabled());
  await draft.getByLabel("From address").selectOption(target.alias);
  await draft.getByLabel("Message", { exact: true }).press("Control+s");
  await send.waitFor();
  await send.locator("xpath=self::button[not(@disabled)]").waitFor();
}
