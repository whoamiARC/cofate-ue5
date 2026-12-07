import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("验证邮箱后创建私人世界，刷新、重置密码并注销", async ({
  page,
  request,
  context,
}) => {
  const mailbox = "http://127.0.0.1:55424";
  const email = "workspace-" + randomUUID() + "@example.test";
  const password = randomUUID() + "aA9!";
  async function openEmail(type: string) {
    let link = "";
    await expect
      .poll(
        async () => {
          const messages = await (
            await request.get(mailbox + "/api/v1/messages")
          ).json();
          for (const message of messages.messages) {
            if (
              !message.To.some(
                (to: { Address: string }) => to.Address === email,
              )
            )
              continue;
            const mail = await (
              await request.get(mailbox + "/api/v1/message/" + message.ID)
            ).json();
            const links = [...mail.HTML.matchAll(/href="([^"]+)"/g)].map(
              (match) => match[1].replaceAll("&amp;", "&"),
            );
            link = links.find((h) => h.includes("type=" + type)) || "";
            if (link) return true;
          }
          return false;
        },
        { timeout: 20000 },
      )
      .toBe(true);
    await page.goto(link);
  }
  await page.goto("/");
  await page.getByRole("button", { name: "注册", exact: true }).click();
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "创建账号" }).click();
  await expect(page.getByRole("status")).toContainText("邮箱");
  await openEmail("signup");
  await expect(
    page.getByRole("heading", { name: "Create your own world" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "切换深色模式" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "切换浅色模式" }).click();
  await page.getByRole("button", { name: "折叠导航" }).click();
  await expect(page.getByRole("button", { name: "展开导航" })).toBeVisible();
  await page.getByRole("button", { name: "展开导航" }).click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "创建世界" })
    .click();
  await page.getByLabel("世界名称").fill("宿舍生活");
  for (let step = 0; step < 5; step++)
    await page.getByRole("button", { name: "下一步" }).click();
  await page.getByRole("checkbox", { name: "创建后开始自主生活" }).uncheck();
  await page.getByRole("button", { name: "创建并进入世界" }).click();
  await expect(page.getByRole("heading", { name: "宿舍生活" })).toBeVisible();
  await expect(page).toHaveURL(/\/worlds\/[0-9a-f-]+$/);
  const roomUrl = page.url();
  const path = new URL(roomUrl).pathname;
  await page.getByRole("link", { name: "◉ COFATE" }).click();
  await page.getByRole("link", { name: "宿舍生活" }).click();
  await expect(page).toHaveURL(roomUrl);
  const canvas = page.locator(".stage canvas");
  await expect(canvas).toHaveAttribute("data-residents", "4", {
    timeout: 30000,
  });
  await expect(page.locator(".bubble:visible")).toHaveCount(4);
  const previous = await canvas.getAttribute("data-camera");
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.65);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.65, {
    steps: 6,
  });
  await page.mouse.up();
  await expect
    .poll(() => canvas.getAttribute("data-camera"))
    .not.toBe(previous);
  await page.getByRole("button", { name: "复位视角" }).click();
  await page.getByRole("button", { name: "Creator", exact: true }).click();
  await page
    .getByRole("combobox", { name: "目的地", exact: true })
    .selectOption("southwest");
  const tag = page.locator(".bubble").first();
  const before = await tag.evaluate((el) => el.style.transform);
  await page.getByRole("button", { name: "执行动作" }).click();
  await expect
    .poll(() => tag.evaluate((el) => el.style.transform))
    .not.toBe(before);
  await page
    .getByRole("combobox", { name: "动作", exact: true })
    .selectOption("talk");
  await page.getByLabel("创作者台词").fill("这是创作者输入的中文测试消息。");
  await page.getByRole("button", { name: "执行动作" }).click();
  await expect(tag).toContainText("中文测试消息");
  await tag.click();
  await expect(page.getByRole("dialog")).toContainText("中文测试消息");
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  const tokenRequest = page.waitForRequest(
    (req) => req.url().endsWith("/start") && req.method() === "POST",
  );
  await page.getByRole("button", { name: "开始运行" }).click();
  const authorizationHeader = await (
    await tokenRequest
  ).headerValue("authorization");
  const snapshot = async () =>
    (
      await request.get("/api" + path + "/runtime", {
        headers: { authorization: authorizationHeader! },
      })
    ).json();
  await expect
    .poll(async () => (await snapshot()).state.tick)
    .toBeGreaterThan(0);
  await page.close();
  const away = await snapshot();
  await expect
    .poll(async () => (await snapshot()).state.tick, { timeout: 15000 })
    .toBeGreaterThan(away.state.tick);
  const later = await snapshot();
  expect(Date.parse(later.world.simulated_at)).toBeGreaterThan(
    Date.parse(away.world.simulated_at),
  );
  expect(later.state.agents[0].position).toEqual(away.state.agents[0].position);
  page = await context.newPage();
  await page.goto(roomUrl);
  await page.getByRole("button", { name: "暂停世界" }).click();
  await page.getByRole("button", { name: "恢复运行" }).click();
  await expect(page.locator(".bubble").first()).toContainText("中文测试消息");
  await page.getByRole("button", { name: "Observer", exact: true }).click();
  await expect(page.locator(".stage canvas")).toHaveAttribute(
    "data-residents",
    "4",
    { timeout: 30000 },
  );
  await expect(page.locator(".bubble:visible")).toHaveCount(4);
  await page.screenshot({ path: "../.local/dormitory-acceptance.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".bubble:visible")).toHaveCount(4);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Participant", exact: true }).click();
  await page.getByLabel("给张明留言").fill("移动端参与者留言");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.locator(".event").first()).toContainText(
    "移动端参与者留言",
  );
  await page.setViewportSize({ width: 1280, height: 720 });
  const credentials = { authorization: authorizationHeader! };
  const created = await request.post("/api/worlds", {
    headers: credentials,
    data: { name: "V3 自主生活", time_scale: 10, start_running: true },
  });
  expect(created.status()).toBe(201);
  const autonomous = "/worlds/" + (await created.json()).id;
  const liveState = async () =>
    (
      await request.get("/api" + autonomous + "/runtime", {
        headers: credentials,
      })
    ).json();
  const feedResponse = page.waitForResponse(
    (r) =>
      r.url().endsWith(autonomous + "/runtime/stream") && r.status() === 200,
  );
  await page.goto(autonomous);
  expect((await feedResponse).headers()["content-type"]).toContain(
    "text/event-stream",
  );
  await expect(page.getByRole("button", { name: "暂停世界" })).toBeVisible();
  await expect
    .poll(
      async () =>
        (await liveState()).state.agents.filter(
          (a: { activity?: { location: string } }) => a.activity?.location,
        ).length,
      { timeout: 30000 },
    )
    .toBe(4);
  await page.getByText("生活需求", { exact: true }).click();
  await expect(page.getByText("精力", { exact: true })).toBeVisible();
  await expect(page.locator(".stage canvas")).toHaveAttribute(
    "data-residents",
    "4",
  );
  await page.close();
  const closed = await liveState();
  await expect
    .poll(async () => (await liveState()).state.tick, { timeout: 30000 })
    .toBeGreaterThan(closed.state.tick);
  page = await context.newPage();
  await page.goto(autonomous);
  await expect(page.getByText("预计结束", { exact: true })).toBeVisible();
  await expect(page.locator(".stage canvas")).toHaveAttribute(
    "data-residents",
    "4",
  );
  await page.getByRole("button", { name: "暂停世界" }).click();
  await expect(page.getByRole("button", { name: "恢复运行" })).toBeVisible();
  const paused = await liveState();
  await expect(page.locator(".bubble:visible")).toHaveCount(4);
  await page.screenshot({ path: "../.local/v3-autonomous-dorm.png" });
  await new Promise((resolve) => setTimeout(resolve, 3500));
  const again = await liveState();
  expect(again.world.simulated_at).toBe(paused.world.simulated_at);
  expect(again.state.tick).toBe(paused.state.tick);
  await page.getByRole("link", { name: "◉ COFATE" }).click();
  await page.reload();
  await expect(page.getByRole("link", { name: "宿舍生活" })).toBeVisible();
  await page.getByRole("button", { name: "退出登录" }).click();
  await page.getByRole("button", { name: "忘记密码？" }).click();
  await page.getByLabel("邮箱").fill(email);
  await page.getByRole("button", { name: "重置密码" }).click();
  await openEmail("recovery");
  await page.getByLabel("密码", { exact: true }).fill(password + "New");
  await page.getByRole("button", { name: "设置新密码" }).click();
  await page.getByRole("button", { name: "退出登录" }).click();
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password + "New");
  await page.getByRole("button", { name: "登录工作台" }).click();
  await page.getByRole("button", { name: "账号设置" }).click();
  await page.getByLabel("显示名称").fill("宿舍管理者");
  const profileRequest = page.waitForRequest(
    (req) => req.method() === "PATCH" && req.url().endsWith("/api/me"),
  );
  await page.getByRole("button", { name: "保存资料" }).click();
  const authorization = await (
    await profileRequest
  ).headerValue("authorization");
  await expect(page.getByRole("status")).toHaveText("资料已保存");
  await page.getByRole("button", { name: "注销账号" }).click();
  await page
    .getByRole("dialog", { name: "注销账号" })
    .getByRole("button", { name: "确认注销" })
    .click();
  await expect(page.getByRole("heading", { name: "登录工作台" })).toBeVisible();
  const staleSession = await request.get("/api/worlds", {
    headers: { authorization: authorization! },
  });
  expect(staleSession.status()).toBe(401);
});
