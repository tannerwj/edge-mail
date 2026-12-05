import assert from "node:assert/strict";
export async function checkMailViews(page, origin, box, json) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const link = (name) => page.getByRole("link", { name, exact: true });
  const domain = (await json("/api/workspace")).mailboxes.find((b) => b.id === box).domain_id;
  const path = "/domains/" + domain + "/inbox/search/~receipt";
  await page.goto(origin + path);
  await link("Workspace settings").click();
  await link("Mail workspace").click();
  await page.waitForURL("**" + path);
  await page.goto(origin + "/");
  await page.waitForURL("**" + path);
  await page.goto(origin + "/mailboxes/" + box + "/drafts");
  await link("Workspace settings").click();
  await page.reload();
  await link("Mail workspace").click();
  await page.waitForURL("**/mailboxes/" + box + "/drafts");
  await json("/api/searches", {
    box,
    query: "subject:confirmation",
    name: "Confirmations",
    action: "save",
  });
  await page.goto(origin + "/mailboxes/" + box + "/search/~subject:confirmation");
  const views = page.getByRole("navigation", { name: "Inbox views", exact: true });
  assert.equal(await views.count(), 0);
  const show = button("Show in inbox: Confirmations");
  await show.click();
  await views.getByRole("link", { name: "Confirmations", exact: true }).waitFor();
  await views.getByRole("link", { name: "Inbox", exact: true }).click();
  await page.reload();
  await views.getByRole("link", { name: "Confirmations", exact: true }).click();
  await page.waitForURL((url) =>
    decodeURIComponent(url.pathname).endsWith("/~subject:confirmation"),
  );
  await show.click();
  await views.waitFor({ state: "hidden" });
  await json("/api/searches", { box, query: "subject:confirmation", action: "remove" });
  console.log(
    "PASS · Mail restores the folder and domain search after Settings and relaunch; an explicitly pinned inbox view survives reload and can be removed",
  );
}
