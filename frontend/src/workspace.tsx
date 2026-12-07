import { useState, useEffect, useId } from "react";
import type { FormEvent } from "react";
import { create } from "zustand";
import { api, auth } from "./identity";
import { AppDialog, ConfirmDialog } from "./AppDialog";
import { AppLink, navigateTo } from "./navigation";
import { worldsHref } from "./world/WorldExit";
import { lazy, Suspense } from "react";
import {
  Activity,
  Bell,
  Boxes,
  ChartNoAxesColumnIncreasing,
  Clapperboard,
  FlaskConical,
  Globe,
  House,
  LayoutGrid,
  LogOut,
  Map,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Sun,
  Users,
  Workflow,
  X,
} from "lucide-react";
import { loadAssetRegistry, type AssetRegistry } from "./world/assetRegistry";
import {
  WorkspaceOverview,
  SpaceImage,
  sceneFor,
  type ProjectSummary,
  type WorldSummary,
} from "./workspaceOverview";
import "./v6.css";
const Projects = lazy(() =>
  import("./world/Projects").then((m) => ({ default: m.Projects })),
);
const Experiments = lazy(() => import("./world/Experiments"));
const Library = lazy(() => import("./world/AssetLibrary"));
const Labs = lazy(() => import("./world/Labs"));
import { DisplayMenu } from "./DisplaySettings";
import { useDisplayPreferences } from "./displayLocale";

const CreateWorld = lazy(() => import("./world/CreateWorld").then((m) => ({ default: m.CreateWorld })));
const Models = lazy(() => import("./world/Models").then((m) => ({ default: m.Models })));
const Usage = lazy(() => import("./world/Models").then((m) => ({ default: m.Usage })));

type World = WorldSummary;
type Profile = {
  display_name: string;
  email: string;
  avatar_url: string | null;
};
const scenes = [
  "University Dormitory",
  "Corporate Office",
  "Coffee Shop",
  "Classroom",
  "Apartment",
  "City Street",
];
const names = ["大学宿舍", "公司办公室", "咖啡馆", "教室", "公寓", "城市街道"];
const sections = [
  "我的世界",
  "创建世界",
  "我的人物",
  "我的场景",
  "场景资源库",
  "人物模板库",
  "3D资产库",
  "生命实验室",
  "现实推演中心",
  "模拟录像",
  "研究实验室",
  "分享给我",
  "使用情况",
  "账号设置",
];
const groups = [
  [
    "工作空间",
    [
      ["工作空间", House],
      ["我的世界", LayoutGrid],
      ["创建世界", Plus],
      ["人物模板库", Users],
      ["场景资源库", Map],
      ["3D资产库", Boxes],
      ["我的人物", Users],
      ["我的场景", Map],
    ],
  ],
  [
    "模拟",
    [
      ["生命实验室", Activity],
      ["现实推演中心", Workflow],
      ["模拟录像", Clapperboard],
      ["研究实验室", FlaskConical],
    ],
  ],
  [
    "管理",
    [
      ["分享给我", Users],
      ["使用情况", ChartNoAxesColumnIncreasing],
      ["账号设置", Settings],
    ],
  ],
] as const;
const useNav = create<{ page: string; go: (p: string) => void }>((set) => ({
  page: "工作空间",
  go: (page) => set({ page }),
}));
type WorkspaceSnapshot = { accountId: string; profile: Profile | null; worlds: World[] };
let workspaceSnapshot: WorkspaceSnapshot | undefined;

export function clearWorkspaceSnapshot() {
  workspaceSnapshot = undefined;
}

export function Dashboard({ accountId }: { accountId: string }) {
  const { t } = useDisplayPreferences();
  const [snapshot] = useState(() =>
    workspaceSnapshot?.accountId === accountId
      ? workspaceSnapshot
      : { accountId, profile: null, worlds: [] },
  );
  const { page, go } = useNav();
  const [worlds, setWorlds] = useState<World[]>(snapshot.worlds),
    [me, setMe] = useState<Profile | null>(snapshot.profile),
    [editing, edit] = useState<World | null>(null);
  const [error, fail] = useState(""),
    [notice, tell] = useState(""),
    [busy, work] = useState(false);
  const [template, pick] = useState<{ kind: string; entry: any } | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirming, confirmAction] = useState<World | "account" | null>(null);
  const modalForm = useId();
  const [registry, setRegistry] = useState<AssetRegistry | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [models, setModels] = useState<number>();
  const [aiCallsEnabled, setAICallsEnabled] = useState(true);
  const [draft, setDraft] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [dark, setDark] = useState(
    () => localStorage.getItem("cofate-theme") === "dark",
  );
  const [search, setSearch] = useState("");
  const [panel, setPanel] = useState<"search" | "notifications">();
  useEffect(() => {
    if (!mobileNav) return;
    const drawer = window.matchMedia("(max-width: 900px)");
    function dismiss(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setMobileNav(false);
        document.querySelector<HTMLButtonElement>(".mobile-menu")?.focus();
      }
    }
    function onResize(event: MediaQueryListEvent) {
      if (!event.matches) setMobileNav(false);
    }
    window.addEventListener("keydown", dismiss);
    drawer.addEventListener("change", onResize);
    return () => {
      window.removeEventListener("keydown", dismiss);
      drawer.removeEventListener("change", onResize);
    };
  }, [mobileNav]);
  const refresh = async (signal?: AbortSignal) => {
    await Promise.all([
      api<World[]>("/worlds", "GET", undefined, signal).then((items) => {
        if (signal?.aborted) return;
        snapshot.worlds = items;
        workspaceSnapshot = snapshot;
        setWorlds(items);
      }),
      api<Profile>("/me", "GET", undefined, signal).then((profile) => {
        if (signal?.aborted) return;
        snapshot.profile = profile;
        workspaceSnapshot = snapshot;
        setMe(profile);
      }),
    ]);
  };
  async function run(task: () => Promise<void>) {
    work(true);
    fail("");
    tell("");
    try {
      await task();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      work(false);
    }
  }
  useEffect(() => {
    const refreshRequest = new AbortController();
    go(
      new URLSearchParams(location.search).get("section") === "worlds"
        ? "我的世界"
        : "工作空间",
    );
    void refresh(refreshRequest.signal).catch((reason) => {
      if (!refreshRequest.signal.aborted) fail((reason as Error).message);
    });
    loadAssetRegistry()
      .then(setRegistry)
      .catch(() => {});
    return () => refreshRequest.abort();
  }, []);
  useEffect(() => {
    if (page !== "工作空间") return;
    api<ProjectSummary[]>("/projects")
      .then(setProjects)
      .catch(() => {});
    api<{ configs: unknown[]; calls_enabled: boolean }>("/models")
      .then((data) => {
        setModels(data.configs.length);
        setAICallsEnabled(data.calls_enabled);
      })
      .catch(() => {});
  }, [page]);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("cofate-theme", dark ? "dark" : "light");
  }, [dark]);
  const navigate = (p: string) => {
    setCreating(p === "创建世界");
    if (p !== "创建世界") {
      go(p);
      if (p !== page) window.scrollTo(0, 0);
      if (p === "我的世界" || location.search === "?section=worlds") {
        history.replaceState(
          history.state,
          "",
          p === "我的世界" ? worldsHref : "/",
        );
      }
    }
    edit(null);
    pick(null);
    fail("");
    tell("");
    setPanel(undefined);
    setMobileNav(false);
  };
  const closeModal = () => {
    edit(null);
    pick(null);
    confirmAction(null);
    fail("");
  };
  function saveWorld(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    void run(async () => {
      await api("/worlds/" + editing.id, "PATCH", data);
      await refresh();
      navigate(sections[0]);
      tell("世界已保存");
    });
  }
  const mine = worlds.filter((w) => w.role === "OWNER");
  const shown =
    page === "分享给我" ? worlds.filter((w) => w.role !== "OWNER") : mine;
  return (
    <main
      className={
        "dashboard v7-dashboard" +
        (collapsed ? " sidebar-collapsed" : "") +
        (mobileNav ? " mobile-open" : "")
      }
    >
      {mobileNav && <button type="button" className="work-drawer-backdrop" aria-label={t("关闭导航菜单")} onClick={() => setMobileNav(false)} />}
      <aside className="work-sidebar" id="work-navigation">
        <div className="work-logo">
          <button title={t("工作空间")} onClick={() => navigate("工作空间")}>
            <Globe size={23} />
            <strong>COFATE</strong>
          </button>
          <button
            className="sidebar-toggle"
            aria-label={t(collapsed ? "展开导航" : "折叠导航")}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? (
              <PanelLeftOpen size={17} />
            ) : (
              <PanelLeftClose size={17} />
            )}
          </button>
          <button type="button" className="work-drawer-close" aria-label={t("关闭侧栏")} onClick={() => setMobileNav(false)}>
            <X size={20} />
          </button>
        </div>
        <nav aria-label={t("主导航")}>
          {groups.map(([label, pages]) => (
            <div key={label} className="nav-group">
              <span className="nav-label">{t(label)}</span>
              {pages.map(([p, Icon]) => (
                <button
                  key={p}
                  title={t(p)}
                  aria-label={t(p)}
                  aria-current={p === page ? "page" : undefined}
                  onClick={() => navigate(p)}
                >
                  <Icon size={17} /> <span>{t(p)}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <button
          className="sidebar-logout"
          title={t("退出登录")}
          aria-label={t("退出登录")}
          onClick={() =>
            void run(async () => {
              const res = await auth!.signOut();
              if (res.error) throw res.error;
            })
          }
        >
          <LogOut size={17} /> <span>{t("退出登录")}</span>
        </button>
      </aside>
      <section className="desk">
        <header className="work-topbar">
          <div className="work-location">
            <button
              className="mobile-menu"
              aria-label={t("切换导航")}
              aria-controls="work-navigation"
              aria-expanded={mobileNav}
              onClick={() => setMobileNav(!mobileNav)}
            >
              <PanelLeftOpen size={19} />
            </button>
            <span>COFATE</span> <span>/</span> <b>{t(page)}</b>
          </div>
          <div className="work-toolbar">
            <button
              title={t("搜索")}
              aria-label={t("搜索工作空间")}
              onClick={() => {
                setSearch("");
                setPanel("search");
              }}
            >
              <Search size={18} />
            </button>
            <button
              title={t("通知")}
              aria-label={t("查看通知")}
              onClick={() => setPanel("notifications")}
            >
              <Bell size={17} />
            </button>
            <button
              title={t(dark ? "切换浅色模式" : "切换深色模式")}
              aria-label={t(dark ? "切换浅色模式" : "切换深色模式")}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <DisplayMenu />
            <button className="work-model" onClick={() => navigate("账号设置")}>
              <i data-active={!!models && aiCallsEnabled} />
              {models === undefined
                ? t("模型设置")
                : !aiCallsEnabled
                  ? t("AI 已暂停")
                  : models
                  ? t("{n} 个模型", { n: models })
                  : t("连接模型")}
            </button>
            <button
              className="work-avatar"
              title={me?.display_name}
              aria-label={t("账号资料")}
              onClick={() => navigate("账号设置")}
            >
              {me?.avatar_url ? (
                <img src={me.avatar_url} alt="" />
              ) : (
                me?.display_name?.slice(0, 1).toUpperCase() || "·"
              )}
            </button>
          </div>
        </header>
        {page !== "工作空间" && <h1 className="section-heading">{t(page)}</h1>}
        {error && !editing && !template && !confirming && (
          <p role="alert">
            {error} <button onClick={() => void run(refresh)}>{t("重新加载")}</button>
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {!me && !error && <p>{t("正在读取账号…")}</p>}
        {me && page === "工作空间" && (
          <WorkspaceOverview
            worlds={worlds}
            projects={projects}
            registry={registry}
            open={navigate}
            generate={(description) => {
              setDraft(description);
              navigate("现实推演中心");
            }}
          />
        )}
        {panel && (
          <AppDialog
            title={panel === "search" ? "搜索工作空间" : "最近活动"}
            label={panel === "search" ? "搜索工作空间" : "通知"}
            onClose={() => setPanel(undefined)}
          >
            {panel === "search" ? (
              <>
                <input
                  autoFocus
                  type="search"
                  value={search}
                  placeholder="搜索世界、资产或页面"
                  aria-label="搜索"
                  onChange={(e) => setSearch(e.target.value)}
                />
                <ul className="dialog-list">
                  {worlds
                    .filter((w) =>
                      w.name
                        .toLowerCase()
                        .includes(search.trim().toLowerCase()),
                    )
                    .slice(0, 5)
                    .map((w) => (
                      <li key={w.id}>
                        <AppLink href={"/worlds/" + w.id}>{w.name}</AppLink>
                      </li>
                    ))}
                  {sections
                    .filter((s) => s.includes(search.trim()))
                    .slice(0, 7)
                    .map((s) => (
                      <li key={s}>
                        <button onClick={() => navigate(s)}>{s}</button>
                      </li>
                    ))}
                  {search.trim() &&
                    registry?.scenes
                      .filter((s) => s.name.includes(search.trim()))
                      .slice(0, 3)
                      .map((s) => (
                        <li key={s.id}>
                          <button onClick={() => navigate("场景资源库")}>
                            {s.name} · 场景
                          </button>
                        </li>
                      ))}
                </ul>
              </>
            ) : worlds.length ? (
              <ul className="dialog-list">
                {worlds.slice(0, 6).map((w) => (
                  <li key={w.id}>
                    <AppLink href={"/worlds/" + w.id}>{w.name}</AppLink>{" "}
                    <time>
                      {new Date(w.created_at).toLocaleDateString("zh-CN")}
                    </time>
                  </li>
                ))}
              </ul>
            ) : (
              <p>暂无活动。</p>
            )}
          </AppDialog>
        )}
        {me && (
          <Suspense fallback={<p>正在载入…</p>}>
            {creating && <CreateWorld close={() => setCreating(false)} />}
            {page === "现实推演中心" && (
              <Projects initialDraft={draft} clearDraft={() => setDraft("")} />
            )}
            {page === "研究实验室" && <Experiments />}
            {[
              "场景资源库",
              "人物模板库",
              "3D资产库",
              "我的人物",
              "我的场景",
            ].includes(page) && (
              <Library
                section={page}
                onUse={(kind, entry) => {
                  fail("");
                  pick({ kind, entry });
                }}
              />
            )}
            {template && (
              <AppDialog
                title="从模板创建世界"
                detail={template.entry.name}
                onClose={closeModal}
                locked={busy}
                actions={
                  <>
                    <button type="button" onClick={closeModal} disabled={busy}>
                      取消
                    </button>
                    <button
                      className="primary"
                      form={modalForm}
                      type="submit"
                      disabled={busy}
                    >
                      {busy ? "正在创建…" : "从选中模板创建世界"}
                    </button>
                  </>
                }
              >
                <form
                  id={modalForm}
                  className="app-dialog-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = new FormData(e.currentTarget).get("name");
                    void run(async () => {
                      const w = await api<World>("/worlds", "POST", {
                        name,
                        start_running: false,
                        ...(template.kind === "scene"
                          ? {
                              asset_id: template.entry.id,
                              description: template.entry.description || "",
                              rule: template.entry.rule || "",
                            }
                          : {
                              character_template: template.entry.id,
                              template_edits: template.entry,
                            }),
                      });
                      navigateTo("/worlds/" + w.id);
                    });
                  }}
                >
                  <label>
                    新世界名称
                    <input
                      name="name"
                      required
                      maxLength={100}
                      defaultValue={template.entry.name}
                    />
                  </label>
                  {error && <p role="alert">{error}</p>}
                </form>
              </AppDialog>
            )}
            {["生命实验室", "模拟录像"].includes(page) && (
              <Labs
                key={page}
                worlds={worlds}
                recording={page === "模拟录像"}
              />
            )}
          </Suspense>
        )}
        {me && editing && (
          <AppDialog
            title="编辑世界"
            detail={editing.name}
            onClose={closeModal}
            locked={busy}
            actions={
              <>
                <button type="button" onClick={closeModal} disabled={busy}>
                  取消
                </button>
                <button
                  className="primary"
                  form={modalForm}
                  type="submit"
                  disabled={busy}
                >
                  保存世界
                </button>
              </>
            }
          >
            <form
              key={editing.id}
              id={modalForm}
              className="app-dialog-form"
              onSubmit={saveWorld}
            >
              <label>
                世界名称
                <input
                  required
                  maxLength={100}
                  name="name"
                  defaultValue={editing?.name}
                />
              </label>
              <label>
                描述
                <textarea
                  maxLength={2000}
                  name="description"
                  defaultValue={editing?.description}
                />
              </label>
              <p>可见性 · 私人</p>
              {error && <p role="alert">{error}</p>}
            </form>
          </AppDialog>
        )}
        {me && ["我的世界", "分享给我"].includes(page) && (
          <>
            <div className="bar">
              <span>{t("{n} 个世界", { n: shown.length })}</span>
              {page === "我的世界" && (
                <button onClick={() => navigate("创建世界")}>
                  ＋ {t("创建世界")}
                </button>
              )}
            </div>
            {shown.length === 0 && (
              <p>
                {t(page === "我的世界"
                  ? "创建你的第一个私人世界。"
                  : "目前没有共享给你的世界。")}
              </p>
            )}
            {shown.map((w) => (
              <article key={w.id} className="world-card">
                <SpaceImage scene={sceneFor(registry, w.scene_id)} />
                <small>
                  {t(sceneFor(registry, w.scene_id)?.name ||
                    names[scenes.indexOf(w.scene_id)] ||
                    (w.scene_id === "generated-scene" ? "自定义 3D 场景" : w.scene_id))}{" "}
                  · {t("私人")} · {t(w.role)}
                </small>
                <h2>
                  <AppLink className="world-link" href={"/worlds/" + w.id}>
                    {w.name}
                  </AppLink>
                </h2>
                <p>{w.description}</p>
                {["OWNER", "EDITOR"].includes(w.role) && (
                  <button
                    onClick={() => {
                      fail("");
                      edit(w);
                    }}
                  >
                    {t("编辑")}
                  </button>
                )}
                {w.role === "OWNER" && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      fail("");
                      confirmAction(w);
                    }}
                  >
                    {t("删除")}
                  </button>
                )}
              </article>
            ))}
          </>
        )}
        {page === "账号设置" && me && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = Object.fromEntries(new FormData(e.currentTarget));
              void run(async () => {
                setMe(
                  await api<Profile>("/me", "PATCH", {
                    ...data,
                    avatar_url: data.avatar_url || null,
                  }),
                );
                tell("资料已保存");
              });
            }}
          >
            <p>{me.email}</p>
            <label>
              显示名称
              <input
                name="display_name"
                required
                maxLength={80}
                defaultValue={me.display_name}
              />
            </label>
            <label>
              头像地址
              <input
                type="url"
                name="avatar_url"
                defaultValue={me.avatar_url || ""}
              />
            </label>
            <button className="primary" disabled={busy}>
              保存资料
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                fail("");
                confirmAction("account");
              }}
            >
              注销账号
            </button>
          </form>
        )}
        {page === "账号设置" && me && (
          <Suspense fallback={<p role="status">正在读取模型设置…</p>}>
            <Models worlds={mine} />
          </Suspense>
        )}
        {confirming && (
          <ConfirmDialog
            title={confirming === "account" ? "注销账号" : "删除世界"}
            message={
              confirming === "account"
                ? "注销后，账号与名下所有世界将永久删除。"
                : "「" + confirming.name + "」将永久删除。"
            }
            action={confirming === "account" ? "确认注销" : "确认删除"}
            busy={busy}
            error={error}
            onClose={closeModal}
            onConfirm={() =>
              void run(async () => {
                if (confirming === "account") {
                  await api("/me", "DELETE");
                  await auth!.signOut({ scope: "local" });
                  location.reload();
                  return;
                }
                await api("/worlds/" + confirming.id, "DELETE");
                confirmAction(null);
                await refresh();
              })
            }
          />
        )}
        {page === "使用情况" && me && (
          <Suspense fallback={<p role="status">正在读取用量…</p>}>
            <Usage />
          </Suspense>
        )}
        {page === "使用情况" && me && (
          <article>
            <small>已创建的世界</small>
            <h2>{mine.length}</h2>
          </article>
        )}
      </section>
      <nav className="work-quick-nav" aria-label={t("快捷导航")}>
        {([
          ["工作空间", "首页", House],
          ["我的世界", "世界", LayoutGrid],
          ["创建世界", "创建", Plus],
          ["3D资产库", "资源", Boxes],
        ] as const).map(([destination, label, Icon]) => (
          <button key={destination} type="button"
            aria-current={destination === page ? "page" : undefined}
            aria-haspopup={destination === "创建世界" ? "dialog" : undefined}
            onClick={() => navigate(destination)}>
            <Icon size={19} aria-hidden="true" />
            <span>{t(label)}</span>
          </button>
        ))}
      </nav>
    </main>
  );
}
