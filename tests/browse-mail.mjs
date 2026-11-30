export async function openBrowseMail(page) {
  const browse = page.locator(".sidebar-browse");
  await browse.waitFor();
  if ((await browse.getAttribute("open")) === null) await browse.locator("summary").first().click();
}
