import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { isAuthRetryableFetchError, type Session } from "@supabase/auth-js";
import { auth } from "./identity";
import { Dashboard, clearWorkspaceSnapshot } from "./workspace";
import { DisplayMenu } from "./DisplaySettings";
import { useDisplayPreferences } from "./displayLocale";
import { Orb } from "./Orb";
import { useAppLocation } from "./navigation";
import { loadWorldOpening, type WorldOpening } from "./world/worldOpening";
import "./style.css";
import "./v7.css";

document.documentElement.dataset.theme = localStorage.getItem("cofate-theme") === "dark" ? "dark" : "light";
const Replay=React.lazy(()=>import("./world/Replay"));
const WorldRoom = React.lazy(() => import("./world/WorldRoom"));
const inviteOnly = import.meta.env.VITE_INVITE_ONLY === "1";
const fallbackSite = import.meta.env.VITE_FALLBACK_SITE_URL;
const showFallback = fallbackSite && window.location.origin !== fallbackSite;

function LiveWorld({ id }: { id: string }) {
  const [opening, setOpening] = useState<WorldOpening | null>(null);
  useEffect(() => {
    const request = new AbortController();
    setOpening(loadWorldOpening(id, request.signal));
    return () => request.abort();
  }, [id]);
  return opening ? <WorldRoom id={id} opening={opening} /> : null;
}

function Login({ recovery, done }: { recovery: boolean; done: () => void }) {
  const { t } = useDisplayPreferences();
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const title = t(recovery
    ? "设置新密码"
    : { login: "登录工作台", register: "创建账号", forgot: "重置密码" }[mode]);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setNotice("");
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email")),
      password = String(form.get("password"));
    try {
      if (!auth)
        throw Error("尚未连接 Supabase，请按部署文档配置项目地址和公开密钥。");
      const redirect = window.location.origin;
      const result = recovery
        ? await auth.updateUser({ password })
        : mode === "forgot"
          ? await auth.resetPasswordForEmail(email, { redirectTo: redirect })
          : mode === "register"
            ? await auth.signUp({
                email,
                password,
                options: { emailRedirectTo: redirect },
              })
            : await auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      if (recovery) done();
      else if (mode !== "login")
        setNotice(
          mode === "forgot"
            ? "请查看邮箱中的密码重置链接。"
            : "请查看邮箱并完成验证。",
        );
    } catch (err) {
      setNotice(isAuthRetryableFetchError(err) || err instanceof TypeError
        ? "暂时无法连接登录服务，请稍后重试。"
        : err instanceof Error ? err.message : "登录服务返回了未知错误。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="entry">
      <section className="brand">
        <header>
          <strong>◉ COFATE</strong>
          <span>AI Living World Platform</span>
        </header>
        <Orb />
        <div className="slogan">
          CREATE YOUR OWN
          <br />
          <em>LIVING WORLD.</em>
        </div>
      </section>
      <section className="access">
        <form onSubmit={submit} key={mode + recovery}>
          <div className="login-heading"><h1>{title}</h1><DisplayMenu /></div>
          {!inviteOnly && !recovery && mode !== "forgot" && (
            <div className="tabs">
              {(["login", "register"] as const).map((m, i) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => {
                    setMode(m);
                    setNotice("");
                  }}
                >
                  {t(["登录", "注册"][i])}
                </button>
              ))}
            </div>
          )}
          {!recovery && (
            <label>
              {t("邮箱")}
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                placeholder="you@example.com"
              />
            </label>
          )}
          {(recovery || mode !== "forgot") && (
            <label>
              {t("密码")}
              <input
                name="password"
                type="password"
                required
                minLength={mode === "login" && !recovery ? 1 : 8}
                autoComplete={
                  !recovery && mode === "login"
                    ? "current-password"
                    : "new-password"
                }
              />
            </label>
          )}
          {!inviteOnly && mode === "login" && !recovery && (
            <button
              className="link"
              type="button"
              onClick={() => {
                setMode("forgot");
                setNotice("");
              }}
            >
              {t("忘记密码？")}
            </button>
          )}
          {inviteOnly && !recovery && <p>{t("目前仅限受邀账号登录。")}</p>}
          <button className="primary" disabled={busy}>
            {busy ? t("处理中…") : title}
          </button>
          {mode === "forgot" && (
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setNotice("");
              }}
            >
              {t("返回登录")}
            </button>
          )}
          <p role="status">{notice}</p>
          {showFallback && !recovery && (
            <a className="link" href={fallbackSite}>{t("连接不稳定？打开备用入口")}</a>
          )}
        </form>
      </section>
    </main>
  );
}
function App() {
  const [pathname, search] = useAppLocation().split("?");
  const worldId = pathname.match(/^\/worlds\/([0-9a-f-]+)\/?$/i)?.[1];
  const [session, update] = useState<Session | null>(null),
    [loading, wait] = useState(!!auth),
    [recovery, reset] = useState(false);
  useEffect(() => {
    if (!auth) return;
    const { data } = auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_OUT") clearWorkspaceSnapshot();
      update(s);
      wait(false);
      if (event === "PASSWORD_RECOVERY") reset(true);
      if (!s) reset(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  if (loading) return <main className="loading">正在恢复会话…</main>;
  return session && !recovery ? (
    worldId ? (
      <React.Suspense
        fallback={<main className="loading">正在加载三维空间…</main>}
      >
        {new URLSearchParams(search).get("replay") === "1"
          ? <Replay key={worldId} id={worldId} />
          : <LiveWorld key={session.user.id + worldId} id={worldId} />}
      </React.Suspense>
    ) : (
      <Dashboard key={session.user.id} accountId={session.user.id} />
    )
  ) : (
    <Login recovery={recovery} done={() => reset(false)} />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
