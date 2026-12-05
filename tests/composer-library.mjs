import assert from "node:assert/strict";
export async function checkLibrary({ start, page, origin, box, json, request }) {
  await start("box-editor@example.test");
  const path = "/api/mailboxes/" + box;
  await page.goto(origin + "/mailboxes/" + box + "/drafts");
  await page
    .getByRole("heading", { name: "Drafts", exact: true })
    .waitFor()
    .catch(async (error) => {
      throw new Error(
        "Draft listing showed: " +
          (await page.locator("h1, [role=alert], [role=status]").allTextContents()).join(" | "),
        { cause: error },
      );
    });
  await page.getByRole("button", { name: "Compose", exact: true }).click();
  const body = "Pickup is ready.\n\nBring the confirmation number.";
  await page.getByLabel("Subject", { exact: true }).fill("Pickup notice");
  await page.getByLabel("Message", { exact: true }).fill(body);
  const open = (name) => page.getByRole("button", { name, exact: true }).click();
  await open("Templates");
  await open("Save draft as template");
  await page.getByLabel("Template name").fill("Pickup");
  await open("Save template");
  await page.getByRole("button", { name: /Pickup Pickup notice/ }).waitFor();
  await open("Close templates");
  await open("Contacts");
  await open("Add contact");
  await page.getByLabel("Contact name").fill("Order desk");
  await page.getByLabel("Contact email").fill("orders@fiction.test");
  await open("Save contact");
  await page.getByRole("button", { name: "Remove contact orders@fiction.test" }).waitFor();
  await page.getByRole("button", { name: /Order desk orders@fiction.test/ }).click();
  await page.getByRole("button", { name: "Options for orders@fiction.test in To" }).waitFor();
  assert.ok(
    (await json(path + "/contacts?q=order")).contacts.some(
      (r) => r.address === "orders@fiction.test",
    ),
  );
  await open("Contacts");
  await page
    .getByRole("dialog", { name: "Contacts", exact: true })
    .getByRole("button", { name: "Groups", exact: true })
    .click();
  await open("New group");
  await page.getByLabel("Group name").fill("Pickup crew");
  await page
    .getByLabel("Addresses")
    .fill("dispatch@fiction.test\nrunner@fiction.test\ndispatch@fiction.test");
  await open("Save group");
  await open("Add to Bcc");
  for (const addr of ["dispatch@fiction.test", "runner@fiction.test"])
    await page
      .getByRole("button", { name: "Options for " + addr + " in Bcc", exact: true })
      .waitFor();
  await page.getByLabel("Message", { exact: true }).fill("");
  await open("Templates");
  await page.getByRole("button", { name: /Pickup Pickup notice/ }).click();
  await open("Use template");
  assert.equal(await page.getByLabel("Message", { exact: true }).inputValue(), body);
  const message = page.getByLabel("Message", { exact: true });
  const subject = page.getByLabel("Subject", { exact: true });
  await subject.fill("Subject to keep");
  for (const rich of [false, true]) {
    if (rich) {
      await open("Formatting");
      await page.getByRole("group", { name: "Text formatting" }).waitFor();
    }
    await message.fill("Before  After");
    for (let i = 0; i < " After".length; i++) await message.press("ArrowLeft");
    await message.pressSequentially(";pick");
    const option = page.getByRole("option", { name: /Pickup is ready/ });
    await option.waitFor();
    if (rich) await option.click();
    else await message.press("Enter");
    const expected = "Before " + body + " After";
    if (rich) assert.equal((await message.locator("p").allTextContents()).join("\n"), expected);
    else assert.equal(await message.inputValue(), expected);
    assert.equal(await subject.inputValue(), "Subject to keep");
    await page.getByRole("button", { name: "Options for orders@fiction.test in To" }).waitFor();
  }
  await page.getByText("Saved", { exact: true }).last().waitFor();
  await start("box-owner@example.test");
  assert.deepEqual((await json(path + "/contact-groups")).groups, [
    {
      name: "Pickup crew",
      addresses: ["dispatch@fiction.test", "runner@fiction.test"],
    },
  ]);
  const shared = await json(path + "/library");
  assert.equal(
    shared.templates.some((t) => t.name === "Pickup"),
    false,
  );
  assert.ok(shared.contacts.some((c) => c.address === "orders@fiction.test"));
  await start("reader@example.test");
  assert.equal(
    (await request(path + "/library", { action: "group_remove", name: "Pickup crew" })).status,
    403,
  );
  assert.equal(
    (await request(path + "/library", { action: "contact_remove", address: "orders@fiction.test" }))
      .status,
    403,
  );
  console.log(
    "PASS · editor saves a multiline template, reuses it in a draft and shares a contact with the mailbox while keeping the template private",
  );
}
