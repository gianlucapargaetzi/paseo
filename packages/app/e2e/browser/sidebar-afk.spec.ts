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

    await page.getByTestId("sidebar-afk-info").filter({ visible: true }).hover();
    await expect(page.getByTestId("sidebar-afk-info-tooltip")).toContainText("3 minutes");

    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({
        path: `${process.env.AFK_SHOT_DIR ?? "test-results"}/sidebar-afk-${colorScheme}.png`,
        clip: { x: 0, y: (page.viewportSize()?.height ?? 720) - 220, width: 340, height: 220 },
      });
    }

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
  } finally {
    await seeded.cleanup();
  }
});
