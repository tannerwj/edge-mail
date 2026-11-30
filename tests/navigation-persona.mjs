import { openBrowseMail } from "./browse-mail.mjs";
import assert from "node:assert/strict";

export async function navigationPersona(page, origin, [home, studio]) {
  await page.evaluate(() =>
    localStorage.setItem(
      "edge-mail-sidebar:owner@example.test",
      JSON.stringify({
        pinned: [],
        hidden: [],
        order: [],
        collapsed: { domains: true, mailboxes: true },
      }),
    ),
  );
  await page.goto(origin + "/mailboxes/" + home.id + "/inbox");
  const sidebar = page.locator(".mail-sidebar");
  const nav = (name) => sidebar.getByRole("navigation", { name, exact: true });
  const button = (name) => sidebar.getByRole("button", { name, exact: true });
  const context = page.getByRole("navigation", { name: "Mailbox context" });
  assert.equal(await button("Mailboxes").isVisible(), false);
  await openBrowseMail(page);
  await button("Mailboxes").waitFor();
  assert.equal(await button("Mailboxes").getAttribute("aria-expanded"), "false");
  await button("Account menu").click();
  await button("Edit sidebar").click();
  await button("Pin Drafts").click();
  await nav("Pinned")
    .getByRole("link", { name: /Drafts/ })
    .waitFor();
  await button("Move Archive up").click();
  await waitForFolderOrder(page, "Archive", "Follow-ups");
  const folders = nav("Folders");
  const archive = folders
    .locator(".sidebar-row")
    .filter({ has: page.getByRole("link", { name: "Archive", exact: true }) });
  const star = folders.getByRole("link", { name: "Snoozed", exact: true });
  const grip = archive.locator(".sidebar-grip");
  await grip.scrollIntoViewIfNeeded();
  await dragBetween(page, grip, star);
  await waitForFolderOrder(page, "Archive", "Snoozed");
  const labels = await nav("Folders").getByRole("link").allTextContents();
  assert.ok(labels.indexOf("Archive") < labels.indexOf("Snoozed"));
  await button("Hide Spam").click();
  await nav("Folders")
    .getByRole("link", { name: "Spam", exact: true })
    .waitFor({ state: "hidden" });
  await button("Done").click();
  await openBrowseMail(page);
  const collapsed = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/sidebar-layout") &&
      response.request().method() === "POST" &&
      response.ok(),
  );
  await button("Workspace").click();
  await collapsed;
  await nav("Workspace")
    .getByRole("link", { name: "All inboxes", exact: true })
    .waitFor({ state: "hidden" });
  await page.reload();
  await openBrowseMail(page);
  await nav("Pinned")
    .getByRole("link", { name: /Drafts/ })
    .waitFor();
  assert.equal(await button("Workspace").getAttribute("aria-expanded"), "false");
  const second = await page
    .context()
    .browser()
    .newContext({ viewport: { width: 320, height: 740 }, hasTouch: true, isMobile: true });
  try {
    const phone = await second.newPage();
    await phone.goto(origin + "/mailboxes/" + home.id + "/inbox");
    await phone.getByRole("button", { name: "Open navigation" }).tap();
    await openBrowseMail(phone);
    await phone
      .getByRole("navigation", { name: "Pinned" })
      .getByRole("link", { name: /Drafts/ })
      .waitFor();
    await phone.getByRole("button", { name: "Account menu" }).tap();
    await phone.getByRole("button", { name: "Hidden items" }).waitFor();
    assert.equal(
      await phone
        .getByRole("button", { name: "Workspace", exact: true })
        .getAttribute("aria-expanded"),
      "false",
    );
    const phoneLabels = await phone
      .getByRole("navigation", { name: "Folders" })
      .getByRole("link")
      .allTextContents();
    assert.ok(phoneLabels.indexOf("Archive") < phoneLabels.indexOf("Snoozed"));
    await phone.getByRole("button", { name: "Edit sidebar" }).tap();
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const workspace = phone.getByRole("navigation", { name: "Workspace", exact: true });
    await workspace.getByRole("button", { name: "Workspace", exact: true }).tap();
    const from = workspace
      .locator(".sidebar-row")
      .filter({ has: phone.getByRole("link", { name: "All drafts", exact: true }) })
      .locator(".sidebar-grip");
    const to = workspace.getByRole("link", { name: "All inboxes", exact: true });
    await dragBetween(phone, from, to, true);
    await phone.waitForFunction(
      () =>
        document.querySelector('nav[aria-label="Workspace"] .sidebar-row a')?.textContent ===
        "All drafts",
    );
  } finally {
    await second.close();
  }
  await page.bringToFront();
  await nav("Workspace")
    .getByRole("link", { name: "All drafts", exact: true })
    .waitFor({ timeout: 45000 });
  assert.equal((await nav("Workspace").getByRole("link").allTextContents())[0], "All drafts");
  await button("Account menu").click();
  await button("Hidden items").click();
  await nav("Hidden items")
    .getByRole("button", { name: /^Unhide Spam/ })
    .click();
  await nav("Hidden items").getByText("No hidden items.").waitFor();
  await button("Back to sidebar").click();
  await nav("Folders").getByRole("link", { name: "Spam" }).waitFor();
  await context.getByLabel("Switch mailbox · " + home.name).focus();
  await page.keyboard.press("Enter");
  await context.getByRole("link", { name: new RegExp(studio.name) }).click();
  await page.waitForURL("**/mailboxes/" + studio.id + "/inbox");
  await page.setViewportSize({ width: 390, height: 844 });
  await context.getByLabel("Switch workspace view · All inboxes").click();
  await context.getByRole("link", { name: "studio.test", exact: true }).click();
  await page.waitForURL("**/domains/" + studio.domain + "/inbox");
  await context.getByLabel("Switch mailbox · Choose mailbox").click();
  await page.keyboard.press("Escape");
  assert.equal(await context.locator(".crumb-trigger[aria-expanded=true]").count(), 0);
  await button("Open navigation").click();
  await nav("Pinned")
    .getByRole("link", { name: /Drafts/ })
    .click();
  await page.waitForURL("**/mailboxes/" + home.id + "/drafts");
  assert.equal(await button("Open navigation").getAttribute("aria-expanded"), "false");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.evaluate(async () => {
    const path = "/api/sidebar-layout";
    const current = await (await fetch(path)).json();
    const reset = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        version: current.version,
        layout: { pinned: [], hidden: [], order: [], collapsed: { domains: true } },
      }),
    });
    if (!reset.ok || !(await reset.json())) throw Error("Could not reset fixture sidebar");
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  console.log(
    "PASS navigation · keyboard and pointer reorder, touch drag, legacy import, two-device sync, hidden recovery and responsive navigation",
  );
}

const center = (rect) => ({
  x: Math.round(rect.x + rect.width / 2),
  y: Math.round(rect.y + rect.height / 2),
});

async function dragBetween(page, source, target, touch = false) {
  await source.scrollIntoViewIfNeeded();
  const start = await source.boundingBox(),
    end = await target.boundingBox();
  assert.ok(start && end);
  const first = center(start),
    last = center(end);
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [last] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally {
      await cdp.detach();
    }
  } else {
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    await page.mouse.move(last.x, last.y, { steps: 8 });
    await page.mouse.up();
  }
}

async function waitForFolderOrder(page, earlier, later) {
  await page.waitForFunction(
    ([before, after]) => {
      const folders = [...document.querySelectorAll('nav[aria-label="Folders"] a')].map(
        (link) => link.textContent,
      );
      return (
        folders.includes(before) &&
        folders.includes(after) &&
        folders.indexOf(before) < folders.indexOf(after)
      );
    },
    [earlier, later],
  );
}
