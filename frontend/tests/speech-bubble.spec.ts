import { expect, test, type Locator } from "@playwright/test";
import { createIdentity } from "./fixtures/libraryIdentity";

async function lastLineIsVisible(quote: Locator) {
  return quote.evaluate((el) => {
    const content = el.getBoundingClientRect();
    const stage = el.closest(".speech-layer")!.getBoundingClientRect();
    const text = el.firstChild!;
    const range = document.createRange();
    range.setStart(text, text.textContent!.length - 1);
    range.setEnd(text, text.textContent!.length);
    const tail = range.getBoundingClientRect();
    return (
      tail.height > 0 &&
      tail.bottom <= Math.min(content.bottom, stage.bottom) + 1 &&
      tail.top >= Math.max(content.top, stage.top) - 1 &&
      tail.right <= Math.min(content.right, stage.right) + 1
    );
  });
}

test("长中文对话正常换行，手机和回放也显示最后一句", async ({
  page,
  request,
}) => {
  const headers = await createIdentity(page, request);
  try {
    const response = await request.post("/api/worlds", {
      headers,
      data: { name: "完整对话验收", asset_id: "compact-loft-dorm" },
    });
    expect(response.ok()).toBeTruthy();
    const { id } = await response.json();
    const route = "/worlds/" + id;
    const { state } = await (
      await request.get("/api" + route + "/runtime", { headers })
    ).json();
    const [speaker, partner] = state.agents;
    async function speak(speech: string) {
      const sent = await request.post("/api" + route + "/actions", {
        headers,
        data: {
          agent_id: speaker.id,
          intent: { action: "talk", target: partner.id, speech },
        },
      });
      expect(sent.ok(), await sent.text()).toBeTruthy();
    }
    const speech =
      "今天我们先把书架左边的课本整理好，再看看桌上的借阅记录。" +
      "周末实验课要用的材料可以先放在窗边，等大家回来再一起检查。" +
      "\n把借来的书按归还时间排好，有空的话也可以顺手擦一下公用桌。" +
      "下次活动的海报我会带过去，请帮我在名单上加一位新成员。" +
      "最后一件事，明天记得把蓝色文件夹带来。";
    await speak(speech);
    await page.goto(route);
    const bubble = page.locator(
      '.speech-layer .bubble[data-agent="' + speaker.id + '"]',
    );
    const quote = bubble.locator("q");
    await expect(quote).toHaveText(speech);
    await expect.poll(() => lastLineIsVisible(quote)).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => lastLineIsVisible(quote)).toBe(true);
    const tall =
      Array.from({ length: 26 }, (_, i) => "待确认事项 " + (i + 1)).join("\n") +
      "\n这里是最后一行。";
    await speak(tall);
    await expect(quote).toHaveText(tall);
    expect(
      await quote.evaluate((el) => el.scrollHeight > el.clientHeight),
    ).toBe(true);
    await quote.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect.poll(() => lastLineIsVisible(quote)).toBe(true);
    await bubble.click();
    await expect(page.getByRole("dialog", { name: "人物对话" })).toContainText(
      "这里是最后一行。",
    );

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(route + "?replay=1");
    await page.getByText(/^时间轴事件（/).click();
    await page
      .getByRole("button", { name: /明天记得把蓝色文件夹带来/ })
      .click();
    await expect(quote).toHaveText(speech);
    await expect.poll(() => lastLineIsVisible(quote)).toBe(true);
  } finally {
    expect((await request.delete("/api/me", { headers })).status()).toBe(204);
  }
});
