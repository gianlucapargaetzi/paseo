import { expect, test } from "../support/fixtures";
import { seedWorkspace } from "../support/helpers/seed-client";
import { gotoWorkspace } from "../support/helpers/launcher";

test("the sidebar switch turns AFK mode on, and it stays on after a reload", async ({ page }) => {
  const seeded = await seedWorkspace({ repoPrefix: "sidebar-afk-" });
  try {
    await gotoWorkspace(page, seeded.workspaceId);
    const toggle = page.getByTestId("sidebar-afk-switch").filter({ visible: true });
    await expect(toggle).toHaveAttribute("aria-checked", "false");

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");

    await page.reload();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await page
      .getByTestId("sidebar-footer")
      .filter({ visible: true })
      .screenshot({ path: process.env.AFK_SHOT ?? "test-results/sidebar-afk.png" });

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
  } finally {
    await seeded.cleanup();
  }
});
