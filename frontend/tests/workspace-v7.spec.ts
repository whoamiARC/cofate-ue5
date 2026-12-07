import { expect, test } from "@playwright/test";
import { createIdentity } from "./fixtures/libraryIdentity";

test("V7 工作台各页可访问，并用俯视布局、面积和人物造型找到真实资产", async ({
  page,
  request,
}) => {
  page.setDefaultTimeout(10000);
  const headers = await createIdentity(page, request);
  try {
    const nav = (name: string) =>
      page
        .getByRole("navigation", { name: "主导航" })
        .getByRole("button", { name, exact: true })
        .click();
    for (const section of [
      "我的世界",
      "我的人物",
      "我的场景",
      "创建世界",
      "3D资产库",
      "生命实验室",
      "现实推演中心",
      "模拟录像",
      "研究实验室",
      "分享给我",
      "使用情况",
      "账号设置",
    ]) {
      await nav(section);
      await expect(
        page.getByRole("heading", { name: section, exact: true }).first(),
      ).toBeVisible();
      if (section === "创建世界") await page.keyboard.press("Escape");
    }
    await nav("人物模板库");
    await page
      .getByRole("combobox", { name: "人物外观筛选" })
      .selectOption("female");
    const tiles = page.locator(".asset-tile");
    await expect(tiles).toHaveCount(13);
    await expect(tiles.first()).toContainText("女性");
    await nav("场景资源库");
    await page
      .getByRole("combobox", { name: "场景面积" })
      .selectOption("small");
    await page
      .getByRole("button", { name: "预览 大学四人宿舍 · 上床下桌" })
      .click();
    const dialog = page.getByRole("dialog", { name: "三维资产预览" });
    await expect(dialog).toContainText("21.3 m²");
    await dialog.getByRole("button", { name: "俯视布局" }).click();
    const image = dialog.getByRole("img", {
      name: "大学四人宿舍 · 上床下桌俯视布局",
    });
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((e: HTMLImageElement) => e.naturalWidth))
      .toBeGreaterThan(500);
    await dialog.getByRole("button", { name: "关闭预览" }).click();
    await nav("工作空间");
    if (process.env.COFATE_CAPTURE_V7 === "1") {
      await page.setViewportSize({ width: 1440, height: 1040 });
      await page.screenshot({ path: "../docs/qa/cofate-v7-workspace.png" });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "切换导航" }).click();
    await nav("我的世界");
    await expect(page.getByRole("heading", { name: "我的世界" })).toBeVisible();
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(390);
  } finally {
    await request.delete("/api/me", { headers });
  }
});
