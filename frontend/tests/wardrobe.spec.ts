import { expect, test } from "@playwright/test";
import { createIdentity } from "./fixtures/libraryIdentity";

test("创作者给现有人物换装后，重开世界与历史快照显示对应服装", async ({
  page,
  request,
}) => {
  page.setDefaultTimeout(10000);
  const headers = await createIdentity(page, request);
  try {
    const world = await (
      await request.post("/api/worlds", {
        headers,
        data: { name: "服装动作验收" },
      })
    ).json();
    const base = "/api/worlds/" + world.id;
    await page.goto("/worlds/" + world.id);
    await expect(page.locator(".stage canvas")).toHaveAttribute(
      "data-residents",
      "4",
    );
    await page.getByRole("button", { name: "Creator", exact: true }).click();
    await page.getByText("编辑人物设定", { exact: true }).click();
    const initial = await (
      await request.get(base + "/recording", { headers })
    ).json();
    for (const outfit of ["cardigan", "scholar", "rider"]) {
      await page
        .getByRole("combobox", { name: "人物服装", exact: true })
        .selectOption(outfit);
      const saved = page.waitForResponse(
        (r) =>
          r.request().method() === "PATCH" &&
          r.url().includes(base + "/residents/"),
      );
      await page.getByRole("button", { name: "保存人物", exact: true }).click();
      expect((await saved).ok()).toBe(true);
      await expect(page.locator(".profile-title img")).toHaveAttribute(
        "src",
        new RegExp("-" + outfit + "\\.webp$"),
      );
      const state = await (
        await request.get(base + "/runtime", { headers })
      ).json();
      expect(state.state.agents[0].outfit).toBe(outfit);
    }
    await page.reload();
    await expect(page.locator(".stage canvas")).toHaveAttribute(
      "data-residents",
      "4",
    );
    await expect(page.locator(".profile-title img")).toHaveAttribute(
      "src",
      /-rider\.webp$/,
    );
    const index = await (
      await request.get(base + "/recording", { headers })
    ).json();
    const frame = await (
      await request.get(base + "/recording/frame", {
        headers,
        params: { at: index.end, frame_seq: index.last_seq },
      })
    ).json();
    expect(frame.state.agents[0].outfit).toBe("rider");
    const before = await (
      await request.get(base + "/recording/frame", {
        headers,
        params: { at: initial.start, frame_seq: initial.first_seq },
      })
    ).json();
    expect(before.state.agents[0].outfit).not.toBe("rider");
  } finally {
    expect((await request.delete("/api/me", { headers })).status()).toBe(204);
  }
});
