import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createIdentity } from "./fixtures/libraryIdentity";

test("客厅的四个坐垫独立占用，臀部贴垫、脚落地，运行中也能起身和重新入座", async ({
  page,
  request,
}) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(10000);
  const headers = await createIdentity(page, request);
  try {
    const created = await request.post("/api/worlds", {
      headers,
      data: { name: "客厅坐姿验收", asset_id: "family-living-room" },
    });
    expect(created.ok()).toBeTruthy();
    const { id } = await created.json();
    const api = "/api/worlds/" + id;
    const state = async () =>
      (await (await request.get(api + "/runtime", { headers })).json()).state;
    const people = (await state()).agents;
    expect(people).toHaveLength(4);
    const command = async (agent_id: string, action: string) =>
      expect(
        (
          await request.post(api + "/actions", {
            headers,
            data: { agent_id, intent: { action } },
          })
        ).ok(),
      ).toBeTruthy();
    await page.goto("/worlds/" + id);
    await expect(page.locator(".stage canvas")).toHaveAttribute("data-residents", "4");
    await page.getByRole("button", { name: "Creator", exact: true }).click();
    await page.getByLabel("动作", { exact: true }).selectOption("sit_down");
    await page
      .getByLabel("座位", { exact: true })
      .selectOption({ label: "沙发 1 · 左座" });
    const seatedResponse = page.waitForResponse(
      (r) =>
        r.url().endsWith(api + "/actions") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "执行动作", exact: true }).click();
    expect((await seatedResponse).ok()).toBeTruthy();
    expect(
      (
        await request.post(api + "/actions", {
          headers,
          data: {
            agent_id: people[1].id,
            intent: { action: "sit_down", target: "lounge_4" },
          },
        })
      ).status(),
    ).toBe(409);
    for (const p of people.slice(1)) await command(p.id, "sit_down");
    const seated = (await state()).agents;
    expect(new Set(seated.map((a: any) => a.manual_seat)).size).toBe(4);
    await page.goto("/worlds/" + id);
    await expect(page.locator(".stage canvas")).toHaveAttribute(
      "data-residents",
      "4",
    );
    const contacts = await page.evaluate(async (people) => {
      const urls = performance.getEntriesByType("resource").map((r) => r.name);
      const { _roots } = await import(
        /* @vite-ignore */ urls.find((s) =>
          s.includes("/@react-three_fiber.js?"),
        )!
      );
      const { Vector3 } = await import(
        /* @vite-ignore */ urls.find((s) => s.includes("/three.js?"))!
      );
      const { scene, camera, controls } = _roots
        .get(document.querySelector(".stage canvas"))
        .store.getState();
      const sofa = people[0].seat;
      camera.position.set(sofa[0] + 2.1, 2.45, sofa[2] + 3.6);
      controls.target.set(Math.sign(sofa[0]) * 3, 0.74, sofa[2]);
      controls.update();
      return people.map((a: any) => {
        const root = scene.getObjectByName(a.id);
        const pos = (name: string) =>
          root.getObjectByName(name).getWorldPosition(new Vector3());
        const hip = pos("Hips"),
          head = pos("Head"),
          knee = pos("LowerLegL"),
          foot = pos("FootL");
        return {
          dx: hip.x - a.seat[0],
          dz: hip.z - a.seat[2],
          cushion: hip.y - a.seat[1],
          head: head.y,
          foot: foot.y,
          forward: knee.z - hip.z,
        };
      });
    }, seated);
    for (const contact of contacts) {
      expect(Math.abs(contact.dx)).toBeLessThan(0.035);
      expect(Math.abs(contact.dz)).toBeLessThan(0.035);
      expect(contact.cushion).toBeGreaterThan(0);
      expect(contact.cushion).toBeLessThan(0.035);
      expect(contact.head).toBeGreaterThan(1.12);
      expect(contact.forward).toBeGreaterThan(0.17);
      expect(contact.foot).toBeCloseTo(0.019, 2);
    }
    if (process.env.COFATE_SEAT_PREVIEW)
      await page.locator(".stage").screenshot({ path: "../docs/qa/living-room-seats.png" });
    if (process.env.COFATE_SEAT_PREVIEW)
      await page.evaluate(() => {
        const canvas =
          document.querySelector<HTMLCanvasElement>(".stage canvas")!;
        const stream = canvas.captureStream(30);
        const recorder = new MediaRecorder(stream, {
          mimeType: "video/webm;codecs=vp8",
        });
        const chunks: Blob[] = [];
        recorder.ondataavailable = (e) => chunks.push(e.data);
        (window as any).finishSeatPreview = () =>
          new Promise((resolve) => {
            recorder.onstop = () => {
              stream.getTracks().forEach((t) => t.stop());
              const reader = new FileReader();
              reader.onload = () =>
                resolve(String(reader.result).split(",")[1]);
              reader.readAsDataURL(new Blob(chunks));
            };
            recorder.stop();
          });
        recorder.start();
      });
    expect((await request.post(api + "/start", { headers })).ok()).toBeTruthy();
    await command(people[0].id, "stand_up");
    await expect
      .poll(async () => (await state()).agents[0].action)
      .toBe("idle");
    await command(people[0].id, "sit_down");
    await expect
      .poll(async () => (await state()).agents[0].action, { timeout: 14000 })
      .toBe("sit");
    await expect
      .poll(
        async () =>
          page.evaluate(async ({ id, seat }) => {
            const urls = performance
              .getEntriesByType("resource")
              .map((r) => r.name);
            const { _roots } = await import(
              /* @vite-ignore */ urls.find((s) =>
                s.includes("/@react-three_fiber.js?"),
              )!
            );
            const { scene } = _roots
              .get(document.querySelector(".stage canvas"))
              .store.getState();
            const hip = scene.getObjectByName(id).getObjectByName("Hips");
            const point = hip.getWorldPosition(hip.position.clone());
            return Math.hypot(
              point.x - seat[0],
              point.y - seat[1] - 0.012,
              point.z - seat[2],
            );
          }, seated[0]),
        { timeout: 8000 },
      )
      .toBeLessThan(0.04);
    if (process.env.COFATE_SEAT_PREVIEW) {
      const data = await page.evaluate(() =>
        (window as any).finishSeatPreview(),
      );
      writeFileSync(
        "../.local/living-room-seats.webm",
        Buffer.from(data, "base64"),
      );
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-y",
        "-i",
        "../.local/living-room-seats.webm",
        "-vf",
        "pad=ceil(iw/2)*2:ceil(ih/2)*2",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "../docs/qa/living-room-seats.mp4",
      ]);
    }
    await page.reload();
    await expect(page.locator(".stage canvas")).toHaveAttribute(
      "data-residents",
      "4",
    );
    expect((await state()).agents[0].posture).toBe("seated");
  } finally {
    await request.delete("/api/me", { headers });
  }
});
