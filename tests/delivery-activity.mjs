import assert from "node:assert/strict";
import { join } from "node:path";

export async function checkDeliveryActivity({ page, origin, json, box }) {
  const second = (await json("/api/mailboxes", { name: "Orders", address: "orders@sample.test" }))
    .id;
  const { token } = await json("/api/grants", {
    name: "Desk assistant",
    days: 1,
    boxes: [box, second],
    scopes: ["mail.write"],
  });
  async function writeRule(mailbox, name, prior) {
    const r = await fetch(origin + "/v1/rule_upsert", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({
        mailbox,
        id: prior?.id,
        revision: prior ? 1 : 0,
        document: {
          name,
          enabled: true,
          order: 1,
          stop: false,
          condition: { field: "from", op: "equals", value: "reader@fixture.test" },
          actions: [{ kind: "auto_reply", days: 2, text: "We'll reply on Monday." }],
        },
      }),
    });
    assert.equal(r.status, 200, r.ok ? "" : await r.text());
    return r.json();
  }
  const old = await writeRule(box, "Weekend reply");
  await writeRule(box, "Weekend coverage", old);
  await writeRule(second, "Order acknowledgement");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(origin + "/inboxes/drafts");
  const bell = page.getByRole("button", { name: "3 pending delivery changes" });
  const panel = page.getByRole("dialog", { name: "Delivery changes", exact: true });
  const shot = async (name) => {
    if (process.env.EDGE_MAIL_ACTIVITY_SCREENSHOTS)
      await page.screenshot({
        path: join(process.env.EDGE_MAIL_ACTIVITY_SCREENSHOTS, name + ".png"),
      });
  };
  for (const width of [1280, 320, 390]) {
    await page.setViewportSize({ width, height: width <= 390 ? 844 : 800 });
    await bell.waitFor();
    await page.getByRole("heading", { name: "All drafts", exact: true }).waitFor();
    assert.equal(await panel.count(), 0);
    await shot("delivery-drafts-" + width);
    await bell.click();
    await panel.getByRole("heading", { name: "orders@sample.test" }).waitFor();
    assert.equal(await panel.getByRole("heading", { name: "desk@sample.test" }).count(), 1);
    assert.equal(await panel.getByRole("listitem").count(), 3);
    assert.equal(await panel.getByRole("button", { name: "Undo change" }).count(), 2);
    const bounds = await panel.boundingBox();
    if (width <= 390) assert.equal(bounds.width, width);
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot("delivery-panel-" + width);
    await page.keyboard.press("Escape");
    assert.ok(await bell.evaluate((el) => el === document.activeElement));
  }
  await bell.click();
  await panel
    .getByRole("listitem")
    .filter({ hasText: "Weekend reply" })
    .getByRole("button", { name: "Acknowledge" })
    .click();
  await panel.getByText("2 changes to review").waitFor();
  await panel
    .getByRole("listitem")
    .filter({ hasText: "Weekend coverage" })
    .getByRole("button", { name: "Undo change" })
    .click();
  await panel.getByText("1 change to review").waitFor();
  const rules = await json("/api/mailboxes/" + box + "/rules");
  assert.equal(rules.find((r) => r.rule_id === old.id).document.name, "Weekend reply");
  await panel.getByRole("button", { name: "Acknowledge" }).click();
  await panel.getByText("No pending delivery changes").waitFor();
  await page.keyboard.press("Escape");
  await page.reload();
  await page.getByRole("button", { name: "Delivery changes", exact: true }).click();
  await panel.getByText("No pending delivery changes").waitFor();
  await panel.getByRole("button", { name: "Close delivery changes" }).click();
  await page.getByRole("button", { name: "Filters" }).click();
  const search = page.getByRole("dialog", { name: "Search filters" });
  await search.getByLabel("Search terms").fill("confirmation");
  await search.getByLabel("Subject").fill("Delivery");
  await search.getByRole("button", { name: "Apply filters" }).click();
  await page.waitForURL((url) =>
    decodeURIComponent(url.pathname).endsWith('/~confirmation subject:"Delivery"'),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  console.log(
    "PASS · three delivery changes stay behind one badge in dark desktop and phone layouts, grouped review skips superseded undo, acknowledgement and reversal persist",
  );
}
