import { expect, type Page, type APIRequestContext } from "@playwright/test";
import { randomUUID, sign } from "node:crypto";

export async function createIdentity(page: Page, request: APIRequestContext) {
  const email = "asset-" + randomUUID() + "@example.test";
  const issuer = process.env.COFATE_LIBRARY_TEST_ISSUER;
  if (issuer && process.env.COFATE_LIBRARY_TEST_PEM) {
    const subject = randomUUID(),
      expires = Math.floor(Date.now() / 1000) + 3600;
    const encode = (v: unknown) =>
      Buffer.from(JSON.stringify(v)).toString("base64url");
    const payload =
      encode({ alg: "ES256", kid: "library-test" }) +
      "." +
      encode({
        sub: subject,
        email,
        iss: issuer + "/auth/v1",
        aud: "authenticated",
        exp: expires,
      });
    const token =
      payload +
      "." +
      sign("sha256", Buffer.from(payload), {
        key: process.env.COFATE_LIBRARY_TEST_PEM,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url");
    const session = {
      access_token: token,
      token_type: "bearer",
      expires_at: expires,
      expires_in: 3600,
      refresh_token: randomUUID(),
      user: {
        id: subject,
        aud: "authenticated",
        email,
        app_metadata: {},
        user_metadata: {},
        created_at: new Date().toISOString(),
      },
    };
    await page.addInitScript(
      ({ origin, session }) => {
        if (location.origin === origin)
          localStorage.setItem("sb-127-auth-token", JSON.stringify(session));
      },
      { origin: process.env.COFATE_LIBRARY_TEST_URL!, session },
    );
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Create your own world" })).toBeVisible();
    return { authorization: "Bearer " + token };
  }
  const password = randomUUID() + "aA9!";
  await page.goto("/");
  await page.getByRole("button", { name: "注册", exact: true }).click();
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "创建账号" }).click();
  await expect(page.getByRole("status")).toContainText("邮箱");
  let link = "";
  const mailbox = "http://127.0.0.1:55424/api/v1";
  await expect
    .poll(
      async () => {
        const messages = await (
          await request.get(mailbox + "/messages")
        ).json();
        for (const msg of messages.messages) {
          if (!msg.To.some((t: { Address: string }) => t.Address === email))
            continue;
          const mail = await (
            await request.get(mailbox + "/message/" + msg.ID)
          ).json();
          const urls = [...mail.HTML.matchAll(/href="([^"]+)"/g)].map((m) =>
            m[1].replaceAll("&amp;", "&"),
          );
          link = urls.find((u) => u.includes("type=signup")) || "";
          if (link) return true;
        }
        return false;
      },
      { timeout: 20000 },
    )
    .toBe(true);
  const session = page.waitForRequest(
    (r) => new URL(r.url()).pathname === "/api/me" && r.method() === "GET",
  );
  await page.goto(link);
  const authorization = await (await session).headerValue("authorization");
  if (!authorization) throw new Error("没有收到测试账号会话");
  return { authorization };
}
