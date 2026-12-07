import { expect, test } from "@playwright/test";
import { createIdentity } from "./fixtures/libraryIdentity";

test("V9 工作台在正式串流不可用时需手动打开网页预览", async ({
  page,
  request,
}) => {
  const headers = await createIdentity(page, request);
  try {
    const created = await request.post("/api/worlds", {
      headers,
      data: { name: "V9 渲染验证", asset_id: "compact-loft-dorm" },
    });
    expect(created.ok()).toBe(true);
    const { id } = await created.json();
    let attempts = 0;
    const rendererOrigin = process.env.COFATE_RENDERER_TEST_API;
    await page.route(`**/api/worlds/${id}/renderer`, async (route) => {
      attempts += 1;
      if (rendererOrigin) {
        const response = await route.fetch({
          url: new URL(`/api/worlds/${id}/renderer`, rendererOrigin).href,
        });
        await route.fulfill({ response });
        return;
      }
      await route.fulfill({
        json: { engine: "unavailable", reason: "Unreal 串流尚未为此世界提供" },
      });
    });

    await page.goto("/worlds/" + id);
    await expect(page.getByText("Unreal 串流尚未为此世界提供")).toBeVisible();
    await expect(page.locator(".stage canvas")).toHaveCount(0);
    await page.getByRole("button", { name: "重试连接" }).click();
    await expect.poll(() => attempts).toBe(2);
    await expect(page.getByText("Unreal 串流尚未为此世界提供")).toBeVisible();

    await page.getByRole("button", { name: "打开网页预览" }).click();
    await expect(page.locator(".stage canvas")).toBeVisible();
    await expect(page.getByText("网页预览 · 风格化资产")).toBeVisible();
  } finally {
    expect((await request.delete("/api/me", { headers })).status()).toBe(204);
  }
});
