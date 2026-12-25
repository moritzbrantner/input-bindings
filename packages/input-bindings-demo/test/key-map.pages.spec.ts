import { expect, test } from "@playwright/test";

test("the key map shows Ctrl+F resolving differently per context", async ({ page }) => {
  await page.goto("./");
  await page
    .getByRole("tablist", { name: "Input settings tasks" })
    .getByRole("tab", { name: "Key map", exact: true })
    .click();

  await page.getByRole("searchbox", { name: "Find a key or action" }).fill("ctrl+f");
  const tree = page.getByRole("list", { name: "Shortcuts by context" });
  await expect(tree.getByText("Ctrl+F", { exact: true })).toBeVisible();

  const branches = page.getByRole("list", { name: "Ctrl+F by context" });
  const branch = (context: string) =>
    branches.getByRole("listitem").filter({ hasText: new RegExp(`^${context}→`) });
  await expect(branch("Anywhere")).toContainText("Open search");
  await expect(branch("Gameplay")).toContainText("Strong attack");
  await expect(branch("Gameplay")).toContainText(
    "Not here: Open search (behind the active part of the app)",
  );
  await expect(branch("Settings menu")).toContainText("Focus settings search");
  await expect(branch("Editor")).toContainText("Find in editor");
  await expect(branch("Menu over the game")).toContainText("Nothing");
  await expect(branch("Menu over the game")).toContainText("blocked by the open menu or dialog");
});
