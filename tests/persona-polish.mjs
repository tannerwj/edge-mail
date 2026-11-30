import { openBrowseMail } from "./browse-mail.mjs";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

export async function soloMailbox(page, origin, mailbox) {
  await page.goto(origin + "/inboxes");
  const context = page.getByRole("navigation", { name: "Mailbox context" });
  await context.getByLabel("Switch mailbox · " + mailbox.name).click();
  assert.equal(await context.getByRole("searchbox").count(), 0);
  await context.getByRole("link", { name: new RegExp(mailbox.address) }).click();
  await page.getByRole("heading", { name: "Inbox", exact: true }).waitFor();
  await page
    .getByRole("list", { name: "Conversations" })
    .getByRole("link", { name: /Pickup reference/ })
    .waitFor();
  await page.getByRole("button", { name: "Compose", exact: true }).click();
  const draft = page.getByRole("dialog", { name: "Compose" });
  await draft.getByLabel("From address").waitFor();
  assert.equal(await draft.getByLabel("From address").inputValue(), mailbox.address);
  await draft.getByRole("button", { name: "Discard draft", exact: true }).click();
  await draft.waitFor({ state: "hidden" });
  console.log("PASS persona 01 · solo mailbox owner, first inbox and expected compose identity");
}

export async function keyboardNavigator(page, origin, studio) {
  await page.goto(origin + "/inboxes");
  const context = page.getByRole("navigation", { name: "Mailbox context" });
  await context.getByLabel("Switch mailbox · Choose mailbox").press("Enter");
  const lookup = context.getByRole("searchbox", { name: "Find mailbox or alias" });
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Find mailbox or alias",
  );
  await lookup.pressSequentially(studio.address);
  await lookup.press("Enter");
  await page.waitForURL("**/mailboxes/" + studio.id + "/inbox");
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("combobox", { name: "Find a command" });
  await palette.pressSequentially("search");
  await palette.press("Enter");
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Search mailbox",
  );
  console.log(
    "PASS persona 10 · keyboard navigator, focus, Enter on a unique mailbox and command search",
  );
}

export async function deliveryAdmin(page, origin) {
  await page.goto(origin + "/settings");
  await page.getByLabel("Find a setting").fill("rua");
  await page.getByRole("link", { name: "DMARC aggregate reports", exact: true }).click();
  await page.waitForURL("**/settings/operations#dmarc-reports");
  await page.getByLabel("Reporting mailbox", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Start collecting reports" }).waitFor();
  assert.ok(await page.getByText("No matching reports received yet.").isVisible());
  console.log("PASS persona 09 · delivery admin locates aggregate collection from rua search");
}

export async function silentSync(page, origin, home) {
  await page.goto(origin + "/mailboxes/" + home.id + "/inbox");
  const sidebar = page.locator(".mail-sidebar");
  let failed = false;
  await page.route("**/api/sidebar-layout", async (route) => {
    if (route.request().method() !== "POST" || failed) {
      await route.continue();
      return;
    }
    failed = true;
    await sleep(250);
    await route.fulfill({ status: 503, json: { error: "Layout sync temporarily unavailable" } });
  });
  try {
    await openBrowseMail(page);
    const work = sidebar.getByRole("button", { name: "Workspace", exact: true });
    const attempted = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/sidebar-layout") && response.request().method() === "POST",
    );
    await work.click();
    assert.equal(await sidebar.getByText("Saving layout…", { exact: true }).count(), 0);
    assert.equal((await attempted).status(), 503);
    await sidebar.getByRole("alert").getByText("Layout sync temporarily unavailable").waitFor();
    await sidebar.getByRole("button", { name: "Retry layout sync" }).click();
    await sidebar
      .getByRole("navigation", { name: "Workspace", exact: true })
      .getByRole("link", { name: "All inboxes", exact: true })
      .waitFor({ state: "hidden" });
    assert.equal(await sidebar.getByRole("alert").count(), 0);
    const restored = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/sidebar-layout") &&
        response.request().method() === "POST" &&
        response.ok(),
    );
    await work.click();
    await restored;
    await sidebar
      .getByRole("navigation", { name: "Workspace", exact: true })
      .getByRole("link", { name: "All inboxes", exact: true })
      .waitFor();
  } finally {
    await page.unroute("**/api/sidebar-layout");
  }
}
