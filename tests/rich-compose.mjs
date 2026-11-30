import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import PostalMime from "postal-mime";
export async function checkRichCompose({ page, box, origin, json, start, sql }) {
  await start("owner@example.test");
  await page.goto(origin + "/mailboxes/" + box + "/inbox");
  await page.getByRole("button", { name: "Compose", exact: true }).click();
  await page.getByLabel("To", { exact: true }).fill("fictional@example.test");
  await page.getByLabel("Subject", { exact: true }).fill("Collection diagram");
  await page.getByRole("button", { name: "Formatting", exact: true }).click();
  await page.getByRole("group", { name: "Text formatting" }).waitFor();
  const editor = page.getByRole("textbox", { name: "Message", exact: true });
  await editor.fill("Please collect today.");
  await editor.press("Enter");
  await page.keyboard.insertText("Thank you.");
  const chooseText = (line, from, end) =>
    editor
      .locator("p")
      .nth(line)
      .evaluate(
        (p, offsets) => {
          const text = p.firstChild;
          window.getSelection().setBaseAndExtent(text, offsets.start, text, offsets.end);
        },
        { start: from, end },
      );
  await chooseText(0, 15, 20);
  await page.getByRole("button", { name: "Bold", exact: true }).click();
  await editor.locator("strong", { hasText: "today" }).waitFor();
  await chooseText(1, 0, 10);
  await page.getByRole("button", { name: "Link", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Link URL", exact: true })
    .fill("https://example.test/receipt");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  assert.equal(
    await editor.getByText("Thank you.").getAttribute("href"),
    "https://example.test/receipt",
  );
  const png = await readFile("public/install/icon-192.png");
  const files = await page.evaluateHandle((bytes) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)], "collection.png", { type: "image/png" }));
    return transfer;
  }, Array.from(png));
  await editor.dispatchEvent("drop", { dataTransfer: files });
  await page.getByRole("button", { name: "Remove collection.png" }).click();
  await editor.evaluate((node, clipboardData) => {
    node.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
    );
  }, files);
  assert.ok(await page.getByLabel("Embed collection.png in the message").isChecked());
  await files.dispose();
  await page.getByLabel("Embed collection.png in the message").check();
  await editor.press("Control+s");
  const originalSize = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 680 });
  await page.getByRole("button", { name: "Send later", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Compose" });
  const schedule = page.getByRole("dialog", { name: "Send later", exact: true });
  await schedule.waitFor();
  assert.ok(
    await schedule.evaluate((el) => el.scrollWidth <= el.clientWidth),
    "The schedule controls must fit inside the composer on a small phone",
  );
  await page.getByLabel("Undo window").selectOption("5");
  await page.getByRole("button", { name: "Close send later", exact: true }).click();
  await page.setViewportSize(originalSize);
  await editor.press("Control+Enter");
  await page.waitForURL("**/inbox");
  await page.getByRole("button", { name: "Undo send" }).click();
  await dialog.getByRole("button", { name: "Remove collection.png" }).waitFor();
  await editor.locator("strong", { hasText: "today" }).waitFor();
  await editor.locator('a[href="https://example.test/receipt"]').waitFor();
  await editor.press("Control+Enter");
  await page.waitForURL("**/inbox");
  const [item] = sql(
    "SELECT id FROM outbox WHERE json_extract(letter,'$.subject')='Collection diagram' AND state!='cancelled'",
  );
  assert.ok(item?.id);
  const path = "/api/mailboxes/" + box + "/outbox/" + item.id;
  for (let i = 0; i < 60 && (await json(path)).state === "held"; i++)
    await new Promise((r) => setTimeout(r, 250));
  assert.equal((await json(path)).state, "sent");
  const raw = await fetch(origin + "/api/mailboxes/" + box + "/archive/" + item.id);
  assert.equal(raw.status, 200);
  const parsed = await PostalMime.parse(await raw.arrayBuffer());
  assert.equal(parsed.text.trim(), "Please collect today.\nThank you.");
  assert.ok(parsed.html.includes("<strong>today</strong>"));
  assert.ok(parsed.html.includes('<a href="https://example.test/receipt">Thank you.</a>'));
  const [file] = parsed.attachments;
  assert.equal(file.disposition, "inline");
  assert.equal(file.mimeType, "image/png");
  assert.ok(parsed.html.includes("cid:" + file.contentId.slice(1, -1)));
  assert.deepEqual(Buffer.from(file.content), png);
  console.log(
    "PASS · formatted composer, plain alternative, matching inline Content-ID and identical PNG bytes in captured Sent MIME",
  );
}
