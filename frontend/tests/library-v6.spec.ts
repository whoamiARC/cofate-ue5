import { expect, test, type Page } from "@playwright/test";
import { createIdentity } from "./fixtures/libraryIdentity";

if (process.env.COFATE_LIBRARY_TEST_URL)
  test.use({ baseURL: process.env.COFATE_LIBRARY_TEST_URL });

test("私人模型副本持久化、应用为真实世界并与其他账号隔离", async ({
  browser,
  context,
  request,
  page,
  baseURL,
}) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(12000);
  const alternate = await browser.newContext({ baseURL });
  const accounts: { authorization: string }[] = [];
  try {
    const owner = await createIdentity(page, request);
    accounts.push(owner);
    const nav = (p: Page, name: string) =>
      p
        .getByRole("navigation")
        .getByRole("button", { name, exact: true })
        .click();
    await nav(page, "人物模板库");
    await page.getByLabel("搜索资产").fill("企业创始人");
    const tile = page.locator(".asset-tile");
    await expect(tile).toHaveCount(1);
    await tile.getByRole("button", { name: "复制" }).click();
    const editor = page.getByRole("dialog", { name: "私人模板编辑" });
    const name = "周晴 · 私人创始人";
    await editor.getByRole("textbox", { name: "名称", exact: true }).fill(name);
    await editor.getByLabel("人物外观").selectOption("engineering-lead");
    await editor
      .getByRole("textbox", { name: "性格", exact: true })
      .fill("谨慎、爱做实验");
    await editor
      .getByRole("textbox", { name: "目标", exact: true })
      .fill("持续跟踪产品质量");
    await editor
      .getByLabel("初始记忆", { exact: false })
      .fill("上周讨论了新产品预算");
    await editor.getByRole("button", { name: "保存私人模板" }).click();
    await expect(page.getByRole("status")).toHaveText("私人模板已保存");
    await nav(page, "我的人物");
    await expect(tile.getByRole("heading", { name })).toBeVisible();
    await tile.getByRole("button", { name: "编辑" }).click();
    await editor
      .getByRole("textbox", { name: "目标", exact: true })
      .fill("让生产线的故障率下降");
    await editor.getByRole("button", { name: "保存私人模板" }).click();
    await expect(editor).toHaveCount(0);
    await tile.getByRole("button", { name: "收藏", exact: true }).click();
    await expect(
      tile.getByRole("button", { name: "已收藏", exact: true }),
    ).toBeVisible();
    await page.reload();
    await nav(page, "我的人物");
    await page.getByRole("button", { name: "只看收藏" }).click();
    await expect(tile.getByRole("heading", { name })).toBeVisible();
    const library = await (
      await request.get("/api/library", { headers: owner })
    ).json();
    const item = library.find((s: { name: string }) => s.name === name);
    expect(item.favorite).toBe(true);
    expect(item.asset_id).toBe("engineering-lead");
    expect(item.data.goal).toBe("让生产线的故障率下降");

    const peerPage = await alternate.newPage();
    const peer = await createIdentity(peerPage, request);
    accounts.push(peer);
    await nav(peerPage, "我的人物");
    await expect(
      peerPage.getByText("私人资源库为空", { exact: false }),
    ).toBeVisible();
    const list = await request.get("/api/library", { headers: peer });
    expect(await list.json()).toEqual([]);
    expect(
      (
        await request.put("/api/library/" + item.id, {
          headers: peer,
          data: {
            kind: item.kind,
            asset_id: item.asset_id,
            name: "越权编辑",
            data: {},
            favorite: false,
          },
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await request.delete("/api/library/" + item.id, { headers: peer })
      ).status(),
    ).toBe(404);

    await tile.getByRole("button", { name: "使用", exact: true }).click();
    await page.getByLabel("新世界名称").fill("资产副本验收");
    const assetModel = "/assets/v6/engineering-lead.glb";
    const loaded = page.waitForResponse(
      (r) => new URL(r.url()).pathname === assetModel && r.ok(),
    );
    await page.getByRole("button", { name: "从选中模板创建世界" }).click();
    await loaded;
    await expect(page.locator(".stage canvas")).toHaveAttribute(
      "data-residents",
      "1",
      { timeout: 30000 },
    );
    const worldPath = new URL(page.url()).pathname;
    const state = (
      await (
        await request.get("/api" + worldPath + "/runtime", { headers: owner })
      ).json()
    ).state;
    expect(state.agents).toHaveLength(1);
    expect(state.agents[0]).toMatchObject({
      name,
      model: assetModel,
      goal: "让生产线的故障率下降",
      personality: "谨慎、爱做实验",
      identity: "企业创始人",
      memory: expect.arrayContaining([
        expect.objectContaining({
          source: "初始设定",
          text: "上周讨论了新产品预算",
        }),
      ]),
    });
    expect(
      (
        await request.get("/api" + worldPath + "/runtime", { headers: peer })
      ).status(),
    ).toBe(404);
    expect(
      (await request.delete("/api" + worldPath, { headers: owner })).status(),
    ).toBe(204);
    await page.goto("/");
    await nav(page, "我的人物");
    await tile.getByRole("button", { name: "删除", exact: true }).click();
    await page
      .getByRole("dialog", { name: "删除私人模板" })
      .getByRole("button", { name: "确认删除" })
      .click();
    await expect(tile).toHaveCount(0);
    expect(
      await (await request.get("/api/library", { headers: owner })).json(),
    ).toEqual([]);
    await nav(page, "场景资源库");
    await page.getByLabel("搜索资产").fill("开放办公区");
    await tile.getByRole("button", { name: "复制" }).click();
    await editor
      .getByRole("textbox", { name: "名称", exact: true })
      .fill("研发社区");
    await editor
      .getByRole("textbox", { name: "场景描述", exact: true })
      .fill("供评审项目的开放办公区");
    await editor
      .getByRole("textbox", { name: "场景规则", exact: true })
      .fill("周会讨论本周项目进度");
    await editor.getByRole("button", { name: "保存私人模板" }).click();
    await expect(page.getByRole("status")).toHaveText("私人模板已保存");
    await nav(page, "我的场景");
    await tile.getByRole("button", { name: "使用", exact: true }).click();
    await page.getByLabel("新世界名称").fill("研发社区的第一次评审");
    const sceneModel = "/assets/v6/plans/open-office.glb";
    const roomLoaded = page.waitForResponse(
      (r) => new URL(r.url()).pathname === sceneModel && r.ok(),
    );
    await page.getByRole("button", { name: "从选中模板创建世界" }).click();
    await roomLoaded;
    const room = "/api" + new URL(page.url()).pathname;
    const recorded = await (
      await request.get(room + "/runtime", { headers: owner })
    ).json();
    expect(recorded.state).toMatchObject({
      asset_id: "open-office",
      scene_model: sceneModel,
      rule: "周会讨论本周项目进度",
    });
    expect(recorded.world.description).toBe("供评审项目的开放办公区");
    expect((await request.delete(room, { headers: owner })).status()).toBe(204);
  } finally {
    const results = await Promise.all(
      accounts.map(async (headers) =>
        (await request.delete("/api/me", { headers })).status(),
      ),
    );
    await alternate.close();
    expect(results.every((code) => code === 204)).toBe(true);
  }
});
