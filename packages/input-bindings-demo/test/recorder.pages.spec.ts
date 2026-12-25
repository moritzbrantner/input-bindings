import { expect, test, type Page } from "@playwright/test";

const row = (page: Page, action: string) => page.getByRole("row").filter({ hasText: action });
const recorder = (page: Page) => page.locator(".ib-recorder");
const captured = (page: Page) => page.locator(".ib-capture strong");
const recordKeys = (page: Page) => page.getByRole("application", { name: "Shortcut recorder" });

test("a new key replaces the old shortcut, and Escape and Tab leave the recorder", async ({
  page,
}) => {
  await page.goto("./");
  const edit = page.getByRole("button", { name: "Edit Ctrl+S for Save document" });
  await edit.click();
  await expect(recordKeys(page)).toBeFocused();

  await page.keyboard.press("j");
  await expect(captured(page)).toHaveText("J");
  await page.keyboard.press("Control+j");
  await expect(captured(page)).toHaveText("Ctrl+J");

  await page.keyboard.press("Tab");
  await expect(recordKeys(page)).not.toBeFocused();
  await expect(captured(page)).toHaveText("Ctrl+J");

  await page.keyboard.press("Escape");
  await expect(recorder(page)).toHaveCount(0);
  await expect(edit).toBeFocused();
});

test("several keys in a row are recorded only when asked for", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Edit Ctrl+S for Save document" }).click();
  await page.getByRole("checkbox", { name: /Several keys/ }).check();
  await recordKeys(page).focus();
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Control+s");
  await expect(captured(page)).toHaveText("Ctrl+K then Ctrl+S");
});

test("a taken key can be replaced, undone and reset, and survives a reload", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Edit E for Use item" }).click();
  await page.keyboard.press("Space");
  await expect(recorder(page).getByText("Jump (Gameplay)")).toBeVisible();
  await recorder(page).getByRole("button", { name: "Replace: take it from Jump" }).click();

  await expect(row(page, "Use item").getByText("Space", { exact: true })).toBeVisible();
  await expect(row(page, "Jump").getByText("No shortcut")).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(row(page, "Jump").getByText("Space", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Remove E from Use item" }).click();
  await page.reload();
  await expect(row(page, "Use item").getByText("No shortcut")).toBeVisible();

  await page.getByRole("button", { name: "Reset all", exact: true }).click();
  await page.getByRole("button", { name: "Keep my changes" }).click();
  await expect(row(page, "Use item").getByText("No shortcut")).toBeVisible();
  await page.getByRole("button", { name: "Reset all", exact: true }).click();
  await page.getByRole("button", { name: "Yes, reset every shortcut" }).click();
  await expect(page.getByRole("button", { name: "Edit E for Use item" })).toBeVisible();
});

test("the example conflict shows up when tried and can be settled", async ({ page }) => {
  await page.goto("./");
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const result = page.locator(".ib-resolution > strong");
  const pressE = async () => {
    await tab("Try shortcuts").click();
    await page.getByLabel("Part of the app").selectOption("gameplay");
    await page.getByRole("button", { name: "Start preview" }).click();
    await page.keyboard.press("e");
  };

  await pressE();
  await expect(result).toHaveText("Conflict: nothing happens");
  const metrics = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(metrics.documentWidth).toBeLessThanOrEqual(metrics.viewportWidth + 1);

  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Stop preview" })).toBeFocused();

  await tab("Conflicts").click();
  await page.getByRole("button", { name: /^Prefer Interact/ }).click();
  await expect(page.getByText("No conflicts to settle.")).toBeVisible();

  await pressE();
  await expect(result).toHaveText("Interact");
});

test("moving a touch control can be undone", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Mobile controls" }).click();
  const control = page.getByRole("button", { name: "A mobile control" });
  const x = page
    .getByLabel("Selected mobile control")
    .getByRole("spinbutton", { name: "X", exact: true });
  const undo = page.getByRole("button", { name: "Undo last change" });
  await expect(undo).toBeDisabled();
  await control.focus();
  await control.click();
  const before = await x.inputValue();
  await control.press("ArrowLeft");
  await expect(x).not.toHaveValue(before);
  await undo.click();
  await expect(x).toHaveValue(before);
});
