import { test, expect } from "@playwright/test";
import { createIdentity } from "./fixtures/libraryIdentity";
import { execFileSync } from "node:child_process";
test("真实会话从历史事件恢复宿舍，导出视频并复制分支", async ({
  page,
  request,
}, testInfo) => {
  const h = await createIdentity(page, request);
  const api = async (p: string, method = "GET", data?: unknown) => {
    const r = await request.fetch("/api" + p, { method, headers: h, data });
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  try {
    const world = await api("/worlds", "POST", {
      name: "录像验收",
      time_scale: 5,
    });
    const base = "/worlds/" + world.id;
    const agents = (await api(base + "/runtime")).state.agents;
    const line = "录像里的宿舍对话";
    const talk = await api(base + "/actions", "POST", {
      agent_id: agents[0].id,
      intent: { action: "talk", target: agents[1].id, speech: line },
    });
    await api(base + "/start", "POST");
    await expect
      .poll(async () => (await api(base + "/runtime")).state.tick, {
        timeout: 15000,
      })
      .toBeGreaterThan(0);
    await expect
      .poll(
        async () =>
          Date.parse((await api(base + "/runtime")).world.simulated_at) -
          Date.parse(world.simulated_at),
      )
      .toBeGreaterThan(4000);
    await api(base + "/pause", "POST");
    const timeline = await api(base + "/recording");
    const event = timeline.events.find((e: { id: string }) => e.id === talk.id);
    expect(event.frame_seq).toBeGreaterThan(0);
    await page.goto(base + "?replay=1");
    await expect(page.locator(".stage canvas")).toHaveAttribute(
      "data-residents",
      "4",
    );
    await page.getByText(/^时间轴事件（/).click();
    await page.getByRole("button", { name: new RegExp(line) }).click();
    await expect(
      page.locator(".bubble").filter({ hasText: line }).first(),
    ).toBeVisible();
    await page.getByLabel("回放速度").selectOption("0.25");
    for (const format of await page
      .getByLabel("导出格式")
      .locator("option")
      .allTextContents()) {
      await page.getByRole("button", { name: "开头", exact: true }).click();
      await page.getByLabel("导出格式").selectOption(format);
      await page.getByRole("button", { name: "导出当前回放视频" }).click();
      await page.waitForTimeout(1250);
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "结束并下载" }).click();
      const file = testInfo.outputPath("replay." + format);
      await (await download).saveAs(file);
      const probe = JSON.parse(
        execFileSync(
          "ffprobe",
          [
            "-v",
            "error",
            "-count_frames",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=codec_name,width,height,nb_read_frames",
            "-of",
            "json",
            file,
          ],
          { encoding: "utf8" },
        ),
      ).streams[0];
      expect(Number(probe.nb_read_frames)).toBeGreaterThan(1);
      expect(probe.width).toBeGreaterThan(300);
      console.log(
        format,
        probe.codec_name,
        probe.width,
        probe.height,
        probe.nb_read_frames,
      );
      if (await page.getByRole("button", { name: "暂停播放" }).count())
        await page.getByRole("button", { name: "暂停播放" }).click();
    }
    await page.getByRole("button", { name: "结尾", exact: true }).click();
    await page.getByLabel("分支条件").fill("宿舍今晚安静阅读");
    await page.getByRole("button", { name: "从此刻创建分支" }).click();
    await expect(page).toHaveURL(/\/worlds\/[\da-f-]+$/);
    const fork = await api(new URL(page.url()).pathname + "/runtime");
    expect(fork.state.rule).toBe("宿舍今晚安静阅读");
    expect(fork.world.parent_world).toBe(world.id);
  } finally {
    expect((await request.delete("/api/me", { headers: h })).status()).toBe(
      204,
    );
  }
});
