import assert from "node:assert/strict";

export async function checkLargeList(page, origin, box) {
  const tab = await page
    .context()
    .browser()
    .newPage({ storageState: await page.context().storageState() });
  try {
    const count = process.env.EDGE_MAIL_SCROLL_BENCH === "1" ? 100000 : 400;
    const rows = Array.from({ length: count }, (_, i) => ({
      id: String(i + 1).padStart(26, "0"),
      sender: "fixture@example.test",
      subject: "Window fixture " + i,
      snippet: "Fictional receipt",
      received_at: "2025-01-02T00:00:00Z",
      is_read: 1,
      starred: 0,
      attachment_count: 0,
      folder: "inbox",
      message_count: 1,
      thread_id: String(i + 1).padStart(26, "0"),
      claimed_by: null,
    }));
    await tab.setViewportSize({ width: 1300, height: 860 });
    await tab.route("**/api/mailboxes/" + box + "/messages?*", (r) =>
      r.fulfill({ json: { messages: rows, next: null } }),
    );
    await tab.goto(origin + "/mailboxes/" + box + "/inbox");
    const pane = tab.getByRole("separator", { name: "Conversation list width" });
    await pane.focus();
    await pane.press("ArrowRight");
    assert.equal(await pane.getAttribute("aria-valuenow"), "44");
    await tab.reload();
    await pane.waitFor();
    assert.equal(await pane.getAttribute("aria-valuenow"), "44");
    const list = tab.getByRole("list", { name: "Conversations" });
    await list.getByText("Window fixture 0", { exact: true }).waitFor();
    const select = (i) =>
      list.getByRole("checkbox", { name: "Select message Window fixture " + i, exact: true });
    await select(1).click();
    await select(4).click({ modifiers: ["Shift"] });
    await tab.getByText("4 selected", { exact: true }).waitFor();
    await select(8).click();
    await select(6).click({ modifiers: ["Shift"] });
    await tab.getByText("7 selected", { exact: true }).waitFor();
    await tab.getByRole("button", { name: "Clear", exact: true }).click();
    await tab.setViewportSize({ width: 390, height: 844 });
    const search = tab.getByRole("searchbox", { name: "Search mailbox" });
    await list.evaluate((el) => {
      el.scrollTop = 350;
    });
    await tab.getByRole("button", { name: "Show search", exact: true }).waitFor();
    assert.equal(await search.isVisible(), false);
    await tab.getByRole("navigation", { name: "Mailbox context" }).waitFor();
    await list.evaluate((el) => {
      el.scrollTop = 180;
    });
    await search.waitFor();
    await list.evaluate(async (el) => {
      el.scrollTop = el.scrollHeight;
      for (let frame = 0; frame < 6; frame++) await new Promise(requestAnimationFrame);
    });
    assert.equal(await search.isVisible(), false, "The toolbar reopened at the end of the list");
    await list.evaluate((el) => {
      el.scrollTop -= 180;
    });
    await search.waitFor();
    await search.focus();
    await list.evaluate((el) => {
      el.scrollTop = 340;
    });
    assert.ok(await search.isVisible());
    await list.evaluate((el) => {
      el.scrollTop = 0;
    });
    await tab.setViewportSize({ width: 1300, height: 860 });
    const timing = await list.evaluate(async (host) => {
      const times = [];
      let prev = 0;
      for (let i = 0; i < 60; i++) {
        const time = await new Promise(requestAnimationFrame);
        if (prev) times.push(time - prev);
        prev = time;
        host.scrollTop = ((host.scrollHeight - host.clientHeight) * i) / 59;
      }
      return times.sort((a, b) => a - b)[Math.floor(times.length * 0.95)];
    });
    await list.getByText("Window fixture " + (count - 1), { exact: true }).waitFor();
    assert.ok(
      (await list.getByRole("listitem").count()) < 40,
      "Rendering grew beyond the visible window",
    );
    const last = list.getByRole("listitem").last();
    assert.equal(await last.getAttribute("aria-posinset"), String(count));
    assert.equal(await last.getAttribute("aria-setsize"), String(count));
    console.log(
      "PASS · owner resized and reloaded the list, then scrolled " +
        count +
        " loaded conversations with fewer than 40 mounted rows; p95 frame interval " +
        timing.toFixed(1) +
        " ms",
    );
  } finally {
    await tab.close();
  }
}
