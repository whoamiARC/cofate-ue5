/** Run the asset E2E against the real DB using an isolated API and ephemeral ES256 keys. */
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import http from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import os from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "vite";
const frontend = fileURLToPath(new URL("../../", import.meta.url)),
  root = path.dirname(path.resolve(frontend));
const { publicKey, privateKey } = generateKeyPairSync("ec", {
  namedCurve: "P-256",
});
const publicJwk = {
  ...publicKey.export({ format: "jwk" }),
  alg: "ES256",
  kid: "library-test",
  use: "sig",
};
const adminKey = randomUUID();
const issuer = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/auth/v1/.well-known/jwks.json") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ keys: [publicJwk] }));
  } else if (
    req.method === "DELETE" &&
    /^\/auth\/v1\/admin\/users\/[a-f\d-]{36}$/.test(req.url) &&
    req.headers.apikey === adminKey
  ) {
    res.writeHead(204);
    res.end();
  } else {
    res.writeHead(404);
    res.end();
  }
});
issuer.listen(0, "127.0.0.1");
await once(issuer, "listening");
const url = "http://127.0.0.1:" + issuer.address().port;
const reserve = http.createServer();
reserve.listen(0, "127.0.0.1");
await once(reserve, "listening");
const port = reserve.address().port;
await new Promise((r) => reserve.close(r));
const cache = await mkdtemp(path.join(os.tmpdir(), "cofate-library-"));
const py =
  process.platform === "win32"
    ? ".venv/Scripts/python.exe"
    : ".venv/bin/python";
const server = spawn(
  path.resolve(root, py),
  [
    "-c",
    [
      "import sys,threading,uvicorn",
      "s=uvicorn.Server(uvicorn.Config('backend.main:app',host='127.0.0.1',port=" +
        port +
        ",log_level='warning'))",
      "t=threading.Thread(target=s.run);t.start();sys.stdin.read();s.should_exit=True;t.join()",
    ].join("\n"),
  ],
  {
    cwd: root,
    env: {
      ...process.env,
      SUPABASE_URL: url,
      SUPABASE_SERVICE_ROLE_KEY: adminKey,
      NO_PROXY: "127.0.0.1,localhost",
    },
    stdio: ["pipe", "inherit", "inherit"],
  },
);
const stopped = once(server, "exit");
let vite;
try {
  process.chdir(frontend);
  for (let retries = 0; ; retries++) {
    if (server.exitCode !== null) throw Error("Test API exited");
    try {
      if ((await fetch("http://127.0.0.1:" + port + "/health")).ok) break;
    } catch {}
    if (retries === 60) throw Error("Test API unavailable");
    await delay(250);
  }
  process.env.VITE_SUPABASE_URL = url;
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "fixture-public";
  vite = await createServer({
    root: frontend,
    cacheDir: cache,
    logLevel: "warn",
    server: {
      host: "127.0.0.1",
      port: 0,
      proxy: { "/api": "http://127.0.0.1:" + port },
    },
  });
  await vite.listen();
  const child = spawn(
    process.execPath,
    [
      "node_modules/@playwright/test/cli.js",
      "test",
      "tests/library-v6.spec.ts",
    ],
    {
      cwd: frontend,
      env: {
        ...process.env,
        BROWSER_CHANNEL: process.env.BROWSER_CHANNEL || "msedge",
        COFATE_LIBRARY_TEST_ISSUER: url,
        COFATE_LIBRARY_TEST_URL:
          "http://127.0.0.1:" + vite.httpServer.address().port,
        COFATE_LIBRARY_TEST_PEM: privateKey
          .export({ format: "pem", type: "pkcs8" })
          .toString(),
      },
      stdio: "inherit",
    },
  );
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
} finally {
  await vite?.close();
  server.stdin.end();
  await stopped;
  issuer.close();
  await rm(cache, { recursive: true, force: true });
}
