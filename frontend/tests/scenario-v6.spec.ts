import { test, expect } from "@playwright/test";
import { createIdentity } from "./fixtures/libraryIdentity";
test("真实模型把20人软件公司生成可编辑项目，比较实验并从后台恢复", async ({
  page,
  request,
  context,
}, testInfo) => {
  test.skip(process.env.COFATE_LIVE_AI_TEST !== "1", "需要已配置的真实模型");
  test.setTimeout(180000);
  const headers = await createIdentity(page, request);
  try {
    const nav = (name: string) =>
      page
        .getByRole("navigation")
        .getByRole("button", { name, exact: true })
        .click();
    await page
      .getByLabel("你想模拟什么？")
      .fill(
        "我经营一家20人的小型软件开发公司，想比较未来三年引入AI培训和维持现状对项目交付与人力需求的影响。",
      );
    const generation = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/projects") && r.request().method() === "POST",
      { timeout: 120000 },
    );
    await page.getByRole("button", { name: "生成世界", exact: true }).click();
    const generated = await generation;
    expect(generated.ok(), await generated.text()).toBe(true);
    const { id, spec } = await generated.json();
    const variable = spec.variables[0];
    expect(
      spec.actors.reduce((n: number, v: { count: number }) => n + v.count, 0),
    ).toBe(20);
    expect(spec.relationships.length).toBeGreaterThan(0);
    const calc = page.getByRole("button", { name: "计算并比较未来情景" });
    for (let i = 0; i < 2; i++) {
      if (i) {
        const field = page
          .getByLabel(
            new RegExp(variable.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
          )
          .first();
        const value =
          variable.initial === variable.maximum
            ? variable.initial - 0.01
            : variable.initial + 0.01;
        if (
          (variable.minimum == null || value >= variable.minimum) &&
          (variable.maximum == null || value <= variable.maximum)
        )
          await field.fill(String(value));
      }
      const result = page.waitForResponse(
        (r) => r.url().endsWith("/forecast") && r.request().method() === "POST",
      );
      await calc.click();
      expect((await result).ok()).toBe(true);
    }
    await nav("研究实验室");
    await page.getByLabel("推演项目").selectOption(id);
    await expect(
      page.getByRole("heading", { name: "基准情景期末对照" }),
    ).toBeVisible();
    await nav("现实推演中心");
    await page.getByLabel("已保存的项目").selectOption(id);
    await page.getByRole("button", { name: "开始推演并进入 3D" }).click();
    await expect(page.locator(".stage canvas")).toHaveAttribute(
      "data-residents",
      "20",
      { timeout: 50000 },
    );
    await page.screenshot({ path: testInfo.outputPath("company-20.png") });
    const path = new URL(page.url()).pathname;
    const runtime = async () =>
      await (await request.get("/api" + path + "/runtime", { headers })).json();
    const initial = await runtime();
    const ticks = initial.state.tick;
    await page.close();
    await expect
      .poll(async () => (await runtime()).state.tick, { timeout: 15000 })
      .toBeGreaterThan(ticks);
    const reopened = await context.newPage();
    await reopened.goto(path);
    await expect(reopened.locator(".stage canvas")).toHaveAttribute(
      "data-residents",
      "20",
    );
    const current = await runtime();
    expect(current.state.agents[0].id).toBe(initial.state.agents[0].id);
    console.log(
      "company",
      spec.environment.scene_type,
      "actors",
      current.state.agents.length,
      "variables",
      spec.variables.length,
      "tick",
      ticks,
      current.state.tick,
    );
  } finally {
    expect((await request.delete("/api/me", { headers })).status()).toBe(204);
  }
});
