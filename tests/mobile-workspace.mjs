import { openBrowseMail } from "./browse-mail.mjs";
import assert from "node:assert/strict";

const tap = (page, name) => page.getByRole("button", { name, exact: true }).tap();

export async function mobileWorkspace(browser, origin, [home, studio]) {
  for (const width of [320, 390, 430]) {
    const page = await browser.newPage({
      viewport: { width, height: 780 },
      isMobile: true,
      hasTouch: true,
    });
    try {
      await page.goto(origin + "/inboxes");
      await page.getByRole("heading", { name: "All inboxes", exact: true }).waitFor();
      await drawerJourney(page, width);
      await inboxJourney(page, studio);
      if (width === 390) {
        await composeJourney(page, home);
        await settingsJourney(page, origin, home, studio);
      }
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        "No horizontal overflow at " + width,
      );
    } finally {
      await page.close();
    }
  }
  console.log(
    "PASS mobile workspace · " +
      browser.browserType().name() +
      " touch at 320/390/430px, drawer, pickers, folder and Settings breadcrumbs, search, reader and compose",
  );
}

async function drawerJourney(page, width) {
  const bounds = await page.locator("main").boundingBox();
  assert.ok(
    bounds && Math.abs(bounds.width - width) < 1 && bounds.x === 0,
    "Mail spans the phone width",
  );
  const top = bounds.y;
  await tap(page, "Open navigation");
  const drawer = page.getByRole("dialog", { name: "Navigation", exact: true });
  await drawer.waitFor();
  await openBrowseMail(page);
  assert.ok(
    await drawer.evaluate(
      (element) => element.matches(":modal") && element.contains(document.activeElement),
    ),
  );
  if (width === 390) await instantSection(page, drawer);
  assert.equal(
    await page.locator("main").evaluate((element) => element.getBoundingClientRect().top),
    top,
  );
  await drawer
    .getByRole("navigation", { name: "Workspace", exact: true })
    .getByRole("link", { name: "Attachments", exact: true })
    .tap();
  await page.getByRole("heading", { name: "Attachments", exact: true }).waitFor();
  await drawer.waitFor({ state: "hidden" });
  await tap(page, "Open navigation");
  await drawer
    .getByRole("navigation", { name: "Workspace", exact: true })
    .getByRole("link", { name: "All inboxes", exact: true })
    .tap();
  await page.getByRole("heading", { name: "All inboxes", exact: true }).waitFor();
  await drawer.waitFor({ state: "hidden" });
}

async function inboxJourney(page, studio) {
  const context = page.getByRole("navigation", { name: "Mailbox context" });
  const switcher = context.getByRole("button", {
    name: "Switch mailbox · Choose mailbox",
    exact: true,
  });
  await switcher.tap();
  const search = context.getByRole("searchbox");
  await search.fill(studio.address);
  await context.getByRole("link", { name: new RegExp(studio.address) }).tap();
  await page.waitForURL("**/mailboxes/" + studio.id + "/inbox");
  assert.equal(await page.getByRole("navigation", { name: "Quick mail views" }).count(), 0);
  await context.getByRole("button", { name: "Switch folder · Inbox", exact: true }).tap();
  await context.getByRole("link", { name: "Drafts", exact: true }).tap();
  await page.getByRole("heading", { name: "Drafts", exact: true }).waitFor();
  await context.getByRole("button", { name: "Switch folder · Drafts", exact: true }).tap();
  await context.getByRole("link", { name: "Inbox", exact: true }).tap();
  await context.getByRole("link", { name: "Addresses", exact: true }).tap();
  const addresses = page.getByRole("complementary", { name: "Addresses", exact: true });
  await addresses.locator(".mailbox-address").getByText(studio.address, { exact: true }).waitFor();
  await addresses.getByRole("button", { name: "Close addresses" }).tap();
  await page.waitForURL("**/mailboxes/" + studio.id + "/inbox");
  await page.getByLabel("Search mailbox").fill("Pickup");
  await tap(page, "Filters");
  await page
    .getByRole("dialog", { name: "Search filters" })
    .getByLabel("Has attachment", { exact: true })
    .check();
  await tap(page, "Apply filters");
  await page.getByRole("heading", { name: "Search results", exact: true }).waitFor();
  const searchQuery = await page.getByLabel("Search mailbox").inputValue();
  assert.match(searchQuery, /Pickup/);
  await page.getByRole("button", { name: "Edit Has attachment", exact: true }).waitFor();
  assert.match(decodeURIComponent(page.url()), /has:attachment/);
  await tap(page, "Filters");
  assert.ok(
    await page
      .getByRole("dialog", { name: "Search filters" })
      .getByLabel("Has attachment", { exact: true })
      .isChecked(),
  );
  await tap(page, "Apply filters");
  assert.equal(await page.getByLabel("Search mailbox").inputValue(), searchQuery);
  await page
    .getByRole("checkbox", { name: "Select message Pickup reference", exact: true })
    .check();
  await page.getByText("1 selected", { exact: true }).waitFor();
  await tap(page, "Clear");
  await page
    .getByRole("list", { name: "Conversations" })
    .getByRole("link", { name: /Pickup reference/ })
    .tap();
  await page.getByRole("heading", { name: "Pickup reference", exact: true }).waitFor();
  await page.locator(".reading-toolbar").getByRole("link", { name: "Search", exact: true }).tap();
  await page.getByRole("heading", { name: "Search results", exact: true }).waitFor();
}

async function composeJourney(page, home) {
  await page.goto(new URL("/mailboxes/" + home.id + "/inbox", page.url()).href);
  await tap(page, "Compose");
  const compose = page.getByRole("dialog", { name: "Compose", exact: true });
  await compose.getByLabel("Subject", { exact: true }).waitFor();
  assert.equal(await compose.evaluate((element) => element.matches(":modal")), false);
  assert.equal((await compose.boundingBox()).width, 390);
  await page.setViewportSize({ width: 390, height: 460 });
  await compose.getByLabel("Subject", { exact: true }).fill("Draft from phone");
  assert.equal(await page.getByRole("button", { name: "Feedback", exact: true }).count(), 1);
  await tap(page, "Feedback");
  const feedback = page.getByRole("dialog", { name: "Feedback", exact: true });
  await feedback.getByLabel("Summary", { exact: true }).fill("Fictional compose feedback");
  await feedback.getByRole("button", { name: "Review feedback", exact: true }).tap();
  await feedback.getByText(/^Page: Inbox/).waitFor();
  await feedback.getByText(/Open panel: Compose/).waitFor();
  await feedback.getByRole("button", { name: "Close feedback", exact: true }).tap();
  assert.equal(
    await compose.getByLabel("Subject", { exact: true }).inputValue(),
    "Draft from phone",
  );
  await compose.getByRole("button", { name: "Minimize compose", exact: true }).tap();
  await tap(page, "Restore draft: Draft from phone");
  await compose.getByRole("button", { name: "Discard draft", exact: true }).tap();
  await compose.waitFor({ state: "hidden" });
}

async function instantSection(page, drawer) {
  const hold = Promise.withResolvers();
  const request = Promise.withResolvers();
  const path = "**/api/sidebar-layout";
  await page.route(path, async (route) => {
    if (route.request().method() === "POST") {
      request.resolve();
      await hold.promise;
    }
    await route.continue();
  });
  const button = drawer.getByRole("button", { name: "By domain", exact: true });
  const saved = () =>
    page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/sidebar-layout") && response.request().method() === "POST",
    );
  const before = await button.getAttribute("aria-expanded");
  const response = saved();
  try {
    await button.tap();
    await request.promise;
    assert.notEqual(
      await button.getAttribute("aria-expanded"),
      before,
      "The disclosure opens before layout storage returns",
    );
  } finally {
    hold.resolve();
  }
  assert.ok((await response).ok());
  await page.unroute(path);
  const restored = saved();
  await button.tap();
  assert.ok((await restored).ok());
}

async function settingsJourney(page, origin, home, studio) {
  await tap(page, "Open navigation");
  const drawer = page.getByRole("dialog", { name: "Navigation", exact: true });
  await drawer.getByRole("button", { name: "Account menu", exact: true }).tap();
  await drawer.getByRole("link", { name: "Settings", exact: true }).tap();
  await drawer.waitFor({ state: "hidden" });
  const breadcrumb = page.getByRole("navigation", { name: "Settings breadcrumb", exact: true });
  await breadcrumb
    .getByRole("button", { name: "Switch settings section · Settings", exact: true })
    .tap();
  await breadcrumb.getByRole("link", { name: "Mailboxes & domains", exact: true }).tap();
  await page.getByRole("heading", { name: "Mailboxes & domains", exact: true }).waitFor();
  const jumps = page.getByRole("navigation", { name: "On this page", exact: true });
  await jumps.getByRole("link", { name: "Add mailboxes & domains", exact: true }).tap();
  await page.waitForURL("**/settings/mailboxes#new-mailboxes");
  const add = page.getByRole("region", { name: "Add mailboxes & domains", exact: true });
  assert.ok(await add.getByRole("heading", { name: "Add mailbox", exact: true }).isVisible());
  await breadcrumb.scrollIntoViewIfNeeded();
  await breadcrumb
    .getByRole("button", { name: "Switch settings section · Mailboxes & domains", exact: true })
    .tap();
  await breadcrumb.getByRole("link", { name: "Preferences", exact: true }).tap();
  await page.getByRole("heading", { name: "Preferences", exact: true }).waitFor();
  await page.goto(origin + "/domains/" + home.domain + "/setup");
  await breadcrumb
    .getByRole("button", { name: "Switch domain setup · home.test", exact: true })
    .tap();
  await breadcrumb.getByRole("link", { name: "studio.test", exact: true }).tap();
  await page.waitForURL("**/domains/" + studio.domain + "/setup");
  await breadcrumb.getByRole("link", { name: "All settings", exact: true }).tap();
  await page.getByRole("heading", { name: "Settings", exact: true }).waitFor();
}
