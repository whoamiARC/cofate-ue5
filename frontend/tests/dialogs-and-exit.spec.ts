import { expect, test, type Locator, type Page } from "@playwright/test";
import { createIdentity } from "./fixtures/libraryIdentity";

async function centered(page: Page, dialog: Locator) {
  await expect(dialog).toBeVisible();
  const box = (await dialog.boundingBox())!;
  const viewport = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
  }));
  expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(4);
  expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThan(
    4,
  );
  expect(box.y).toBeGreaterThanOrEqual(4);
}

test("桌面与手机弹窗居中，工作台控件跟随主题，退出世界保持后台运行", async ({
  page,
  request,
}) => {
  page.setDefaultTimeout(12000);
  const headers = await createIdentity(page, request);
  try {
    const result = await request.post("/api/worlds", {
      headers,
      data: {
        name: "退出体验验收",
        asset_id: "compact-loft-dorm",
        start_running: true,
      },
    });
    expect(result.status()).toBe(201);
    const { id } = await result.json();
    const route = "/worlds/" + id;
    await page.reload();
    const nav = (name: string) =>
      page
        .getByRole("navigation", { name: "主导航" })
        .getByRole("button", { name, exact: true })
        .click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await nav("我的人物");
    await page.getByRole("button", { name: "创建人物", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "私人模板编辑" });
    await centered(page, editor);
    await editor
      .getByRole("textbox", { name: "名称", exact: true })
      .fill("人物窗口验收");
    const save = editor.getByRole("button", { name: "保存私人模板" });
    const before = (await save.boundingBox())!.y;
    await editor
      .locator(".app-dialog-body")
      .evaluate((el) => el.scrollTo(0, el.scrollHeight));
    expect(Math.abs((await save.boundingBox())!.y - before)).toBeLessThan(2);
    await editor
      .locator(".app-dialog-body")
      .evaluate((el) => el.scrollTo(0, 0));
    if (process.env.COFATE_CAPTURE_DIALOGS === "1")
      await page.screenshot({ path: "../docs/qa/cofate-centered-dialog.png" });
    await editor
      .getByRole("textbox", { name: "初始记忆（每行一条）" })
      .fill("在校园社团登记\n参观了图书馆");
    await save.click();
    await expect(editor).toHaveCount(0);
    await expect
      .poll(async () => {
        const saved = await (
          await request.get("/api/library", { headers })
        ).json();
        return saved.find(
          (item: { name: string }) => item.name === "人物窗口验收",
        )?.data.initial_memory;
      })
      .toEqual(["在校园社团登记", "参观了图书馆"]);

    await nav("生命实验室");
    const picker = page.getByRole("combobox", { name: "实验世界" });
    await expect(picker).toHaveCSS("background-color", "rgb(251, 252, 250)");
    expect((await picker.boundingBox())!.width).toBeLessThan(500);
    if (process.env.COFATE_CAPTURE_DIALOGS === "1")
      await page.screenshot({ path: "../docs/qa/cofate-lab-controls.png" });
    await page.getByRole("button", { name: "切换深色模式" }).click();
    await expect(picker).toHaveCSS("background-color", "rgb(33, 45, 37)");
    await nav("创建世界");
    const create = page.getByRole("dialog", { name: "创建世界" });
    await centered(page, create);
    await page.setViewportSize({ width: 390, height: 780 });
    await centered(page, create);
    await expect(
      create.getByRole("button", { name: "下一步" }),
    ).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(create).toHaveCount(0);

    await page.goto("/?section=worlds");
    const documents: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "document") documents.push(request.url());
    });
    await page.getByRole("link", { name: "退出体验验收" }).click();
    await expect(page).toHaveURL(new RegExp(route + "$"));
    await expect(page.locator(".stage canvas")).toHaveAttribute(
      "data-residents",
      "4",
    );
    await expect(page.getByRole("link", { name: "退出世界" })).toBeInViewport();
    await page.getByRole("link", { name: "退出世界" }).click();
    await expect(page).toHaveURL(/\?section=worlds$/);
    await expect(page.getByRole("heading", { name: "我的世界" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "退出体验验收" }),
    ).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(route + "$"));
    await expect(page.getByRole("link", { name: "退出世界" })).toBeVisible();
    expect(documents).toEqual([]);
    const runtime = await request.get("/api" + route + "/runtime", { headers });
    expect((await runtime.json()).world.status).toBe("RUNNING");
  } finally {
    expect((await request.delete("/api/me", { headers })).status()).toBe(204);
  }
});
