import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";

test("推演结果展示真实路径、样本与可回放转折", async ({ page }) => {
  const root = path.resolve("..");
  const python = path.join(
    root,
    ".venv",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
  );
  const result = execFileSync(
    python,
    [
      "-c",
      [
        "from backend.forecast import ForecastInput, run_forecast",
        "spec=ForecastInput(steps=4,variables=[dict(id='staff',label='员工',unit='人',initial=10,drift=-1,source='测试人数',rate_source='假设月净流失一人')],actors=[dict(id='hr',label='补招',observe='staff',when='below',threshold=9,target='staff',effect=2,source='招聘假设')],step_unit='month')",
        "print(run_forecast(spec).model_dump_json())",
      ].join("\n"),
    ],
    {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    },
  );
  const bundle = await build({
    stdin: {
      contents: `import React from "react";import {createRoot} from "react-dom/client";import {ForecastReport} from "./src/world/ForecastReport";createRoot(document.querySelector("#app")).render(React.createElement(ForecastReport,{result:${result}}));`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    loader: { ".css": "empty" },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setContent(
    '<meta name="viewport" content="width=device-width"><div id="app"></div>',
  );
  await page.addStyleTag({
    content: fs.readFileSync("src/world/forecastReport.css", "utf8"),
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await expect(
    page.getByRole("img", { name: /终点样本直方图，共 64/ }),
  ).toBeVisible();
  const slider = page.getByRole("slider", { name: "推演回放时间步" });
  await slider.focus();
  await slider.press("End");
  await expect(page.locator("caption")).toHaveText("第 4 个月的情景比较");
  await expect(
    page.getByRole("row", { name: /基准/ }).getByRole("cell").first(),
  ).toHaveText("8");
  await page.getByText("事件与转折", { exact: false }).click();
  await page.getByRole("button", { name: "第 3 个月" }).first().click();
  await expect(slider).toHaveValue("3");
  await page.getByRole("button", { name: "播放回放" }).click();
  await expect(slider).toHaveValue("4");
  await page.getByRole("button", { name: "乐观", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "乐观的终点分布" }),
  ).toBeVisible();
  await page.getByText("敏感性分析", { exact: true }).click();
  await expect(
    page.getByRole("columnheader", { name: "每步增量" }),
  ).toBeVisible();
  await page.getByText("假设、来源与方法").click();
  await expect(page.getByText("测试人数", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
