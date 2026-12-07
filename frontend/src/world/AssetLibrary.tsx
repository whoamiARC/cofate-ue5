import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { FormEvent } from "react";
import { outfitFor, outfits, costumeImage } from "./wardrobe";
import { unrealCharacterImage, unrealSceneImage } from "./unrealPreviews";
import { api } from "../identity";
import { AppDialog, ConfirmDialog } from "../AppDialog";
import {
  loadAssetRegistry,
  type AssetRegistry,
  type CatalogScene,
  type CatalogCharacter,
} from "./assetRegistry";
import "./assetLibrary.css";

const AssetPreviewCanvas = lazy(() => import("./AssetPreviewCanvas"));

type Kind = "scene" | "character";
type Entry = CatalogScene | CatalogCharacter;
type Edits = {
  outfit?: string;
  description?: string;
  rule?: string;
  role?: string;
  background?: string;
  personality?: string;
  goal?: string;
  initial_memory?: string[];
  relationships?: string[];
  voice?: string;
};
type Saved = {
  id: string;
  kind: Kind;
  asset_id: string;
  name: string;
  data: Edits;
  favorite: boolean;
};
type Draft = Omit<Saved, "id">;
type EditableDraft = Omit<Draft, "data"> & {
  data: Omit<Edits, "initial_memory" | "relationships"> & {
    initial_memory?: string | string[];
    relationships?: string | string[];
  };
};
type Tile = { kind: Kind; entry: Entry; saved?: Saved };
const categories: Record<string, string> = {
  campus: "校园",
  office: "企业",
  city: "城市",
  home: "家庭",
};
const footprint = (scene: CatalogScene) => scene.size[0] * scene.size[1];
const formatArea = (scene: CatalogScene) =>
  new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 }).format(
    footprint(scene),
  ) + " m²";
const genderName = (a: CatalogCharacter) =>
  a.presentation === "female" ? "女性" : "男性";

function Preview({
  tile,
  close,
  use,
}: {
  tile: Tile;
  close: () => void;
  use: () => void;
}) {
  const e = "role" in tile.entry && tile.saved?.data.outfit
    ? { ...tile.entry, outfit: tile.saved.data.outfit }
    : tile.entry;
  const nativeImage = "role" in e
    ? unrealCharacterImage(e.appearance, outfitFor(e), "look")
    : unrealSceneImage(e.id);
  const portrait = "role" in e ? costumeImage(e, "portrait") : undefined;
  const [view, setView] = useState<"portrait" | "unreal" | "model" | "plan">(
    portrait ? "portrait" : nativeImage ? "unreal" : !e.model && "plan" in e ? "plan" : "model",
  );
  return (
    <AppDialog
      title={tile.saved?.name || e.name}
      detail={
        categories[e.category] +
        " · " +
        (tile.kind === "scene" ? "场景" : "人物")
      }
      label="三维资产预览"
      size="wide"
      closeLabel="关闭预览"
      onClose={close}
      actions={
        <button type="button" className="primary" onClick={use}>
          {tile.kind === "scene" ? "使用此场景" : "使用此人物"}
        </button>
      }
    >
      {(nativeImage || "plan" in e) && (
        <div className="asset-view-switch" role="group" aria-label="资产视图">
          {portrait && <button aria-pressed={view === "portrait"} onClick={() => setView("portrait")}>肖像</button>}
          {nativeImage && <button aria-pressed={view === "unreal"} onClick={() => setView("unreal")}>{portrait ? "Unreal 全身" : "Unreal 实拍"}</button>}
          {e.model && <button aria-pressed={view === "model"} onClick={() => setView("model")}>{portrait ? "基础模型" : "可旋转模型"}</button>}
          {"plan" in e && <button aria-pressed={view === "plan"} onClick={() => setView("plan")}>俯视布局</button>}
        </div>
      )}
      <div className={"asset-view" + (portrait && (view === "portrait" || view === "unreal") ? " asset-view-studio" : "")}>
        {view === "portrait" && portrait ? (
          <img className="asset-render" src={portrait} alt={e.name + "角色肖像"} />
        ) : view === "unreal" && nativeImage ? (
          <img className="asset-render" src={nativeImage} alt={e.name + " Unreal 实拍"} />
        ) : "plan" in e && view === "plan" ? (
          <img className="asset-plan" src={e.plan} alt={e.name + "俯视布局"} />
        ) : (
          <Suspense fallback={<p role="status">正在加载三维预览…</p>}>
            <AssetPreviewCanvas asset={e} />
          </Suspense>
        )}
      </div>
      {view === "model" && <p>拖动旋转，滚轮或双指缩放。</p>}
      {"size" in e && (
        <p>
          {e.size.join(" × ")} m · {formatArea(e)}
        </p>
      )}
      <p>
        {tile.saved?.data.description ||
          tile.saved?.data.background ||
          ("background" in e ? e.background : e.description)}{" "}
        · {e.license}
      </p>
    </AppDialog>
  );
}
function defaults(tile: Tile): Draft {
  const e = tile.entry;
  return {
    kind: tile.kind,
    asset_id: e.id,
    name: tile.saved?.name || e.name,
    data:
      tile.saved?.data ||
      ("role" in e
        ? {
            role: e.role,
            background: e.background,
            personality: e.personality,
            goal: e.goal,
            initial_memory: e.initial_memory,
            relationships: [],
            voice: e.voice,
          }
        : {}),
    favorite: tile.saved?.favorite || false,
  };
}
const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
function Editor({
  draft,
  registry,
  busy,
  error,
  submit,
  close,
}: {
  draft: Draft;
  registry: AssetRegistry;
  busy: boolean;
  error: string;
  submit: (d: Draft) => void;
  close: () => void;
}) {
  const [value, set] = useState<EditableDraft>(draft);
  const formId = useId();
  const assets = value.kind === "scene" ? registry.scenes : registry.characters;
  const asset = assets.find((item) => item.id === value.asset_id);
  const displayField = (key: keyof Edits, label: string, multi = false) => {
    const raw = value.data[key],
      str = Array.isArray(raw) ? raw.join("\n") : raw || "";
    return (
      <label
        key={key}
        className={
          key === "personality" || key === "goal"
            ? "asset-editor-half"
            : undefined
        }
      >
        {label}
        <textarea
          name={key}
          rows={multi ? 3 : 2}
          maxLength={2400}
          value={str}
          onChange={(event) =>
            set((v) => ({
              ...v,
              data: {
                ...v.data,
                [key]: event.target.value,
              },
            }))
          }
        />
      </label>
    );
  };
  function save(e: FormEvent) {
    e.preventDefault();
    const asLines = (raw?: string | string[]) =>
      typeof raw === "string" ? lines(raw) : raw;
    const data = {
      ...value.data,
      initial_memory: asLines(value.data.initial_memory),
      relationships: asLines(value.data.relationships),
    };
    submit({ ...value, data, name: value.name.trim() });
  }
  return (
    <AppDialog
      title={value.kind === "scene" ? "私人场景" : "私人人物"}
      label="私人模板编辑"
      size="wide"
      onClose={close}
      locked={busy}
      actions={
        <>
          <button type="button" disabled={busy} onClick={close}>
            取消
          </button>
          <button
            className="primary"
            form={formId}
            disabled={busy || !value.name.trim()}
            type="submit"
          >
            {busy ? "正在保存…" : "保存私人模板"}
          </button>
        </>
      }
    >
      <div className="asset-editor-layout">
        {asset && (
          <figure className="asset-editor-preview">
            <img
              src={
                "role" in asset
                  ? costumeImage({ ...asset, outfit: value.data.outfit })
                  : unrealSceneImage(asset.id) ?? asset.thumbnail
              }
              alt={asset.name + "预览"}
            />
            <figcaption>{asset.name}</figcaption>
          </figure>
        )}
        <form
          id={formId}
          className="app-dialog-form asset-editor-fields"
          onSubmit={save}
        >
          <label>
            名称
            <input
              value={value.name}
              onChange={(e) => set({ ...value, name: e.target.value })}
              required
              maxLength={100}
            />
          </label>
          <label>
            {value.kind === "scene" ? "场景模型" : "人物外观"}
            <select
              value={value.asset_id}
              onChange={(e) => set({ ...value, asset_id: e.target.value })}
            >
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {"size" in a ? " · " + formatArea(a) : " · " + genderName(a)}
                </option>
              ))}
            </select>
          </label>
          {value.kind === "scene" ? (
            <>
              {displayField("description", "场景描述")}
              {displayField("rule", "场景规则")}
            </>
          ) : (
            <>
              <label>
                人物服装
                <select
                  value={value.data.outfit || "auto"}
                  onChange={(e) =>
                    set({
                      ...value,
                      data: { ...value.data, outfit: e.target.value },
                    })
                  }
                >
                  <option value="auto">按人物身份搭配</option>
                  {Object.entries(outfits).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {displayField("role", "身份")}
              {displayField("background", "人物背景")}
              {displayField("personality", "性格")}
              {displayField("goal", "目标")}
              {displayField("initial_memory", "初始记忆（每行一条）", true)}
              {displayField("relationships", "人物关系（每行一条）", true)}
              {displayField("voice", "声音偏好（文字设定）")}
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </form>
      </div>
    </AppDialog>
  );
}

export function AssetLibrary({
  section,
  onUse,
}: {
  section: string;
  onUse: (kind: Kind, entry: Entry & Edits) => void;
}) {
  const [catalog, setCatalog] = useState<AssetRegistry | null>(null),
    [saved, setSaved] = useState<Saved[]>([]),
    [savedReady, setSavedReady] = useState(false),
    [error, fail] = useState(""),
    [busy, setBusy] = useState(false);
  const [query, search] = useState(""),
    [category, filter] = useState(""),
    [onlyFav, setOnlyFav] = useState(false),
    [detail, setDetail] = useState(""),
    [kindFilter, setKindFilter] = useState<"" | Kind>("");
  const [preview, view] = useState<Tile | null>(null),
    [editing, edit] = useState<{ draft: Draft; id?: string } | null>(null);
  const [pendingDelete, askDelete] = useState<Saved | null>(null),
    [reload, retry] = useState(0),
    [notice, tell] = useState("");
  useEffect(() => {
    let live = true;
    fail("");
    const failed = (e: Error) => { if (live) fail(e.message); };
    loadAssetRegistry()
      .then((r) => { if (live) setCatalog(r); })
      .catch(failed);
    api<Saved[]>("/library").then((items) => {
      if (!live) return;
      setSaved(items);
      setSavedReady(true);
    }).catch(failed);
    return () => {
      live = false;
    };
  }, [reload]);
  useEffect(() => {
    search("");
    filter("");
    setOnlyFav(false);
    setKindFilter("");
    setDetail("");
    edit(null);
    view(null);
    askDelete(null);
    tell("");
  }, [section]);
  const gate = useRef(false);
  async function write(task: () => Promise<unknown>, msg: string) {
    if (gate.current || !savedReady) return;
    gate.current = true;
    setBusy(true);
    fail("");
    tell("");
    try {
      await task();
      edit(null);
      askDelete(null);
      tell(msg);
      const latest = await api<Saved[]>("/library");
      setSaved(latest);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      gate.current = false;
      setBusy(false);
    }
  }
  const post = (d: Draft) => api("/library", "POST", d);
  const personal = section.startsWith("我的"),
    kind = section.includes("人物")
      ? "character"
      : section.includes("场景")
        ? "scene"
        : kindFilter;
  const built: Tile[] = catalog
    ? [
        ...catalog.scenes.map((entry) => ({ kind: "scene" as const, entry })),
        ...catalog.characters.map((entry) => ({
          kind: "character" as const,
          entry,
        })),
      ]
    : [];
  const savedTiles: Tile[] = saved.flatMap((s) => {
    const found = built.find(
      (t) => t.kind === s.kind && t.entry.id === s.asset_id,
    );
    return found
      ? [
          {
            ...found,
            entry: { ...found.entry, ...s.data, name: s.name },
            saved: s,
          },
        ]
      : [];
  });
  const star = (t: Tile) =>
    t.saved?.favorite
      ? t.saved
      : saved.find((s) => !t.saved && s.asset_id === t.entry.id && s.favorite);
  const tiles = (personal ? savedTiles : built).filter(
    (t) =>
      (!kind || kind === t.kind) &&
      (!category || category === t.entry.category) &&
      (!onlyFav || star(t)) &&
      (!detail ||
        ("presentation" in t.entry
          ? detail === t.entry.presentation ||
            (detail === "historical" &&
              ["scholar", "rider"].includes(outfitFor(t.entry)))
          : detail ===
            (footprint(t.entry) < 35
              ? "small"
              : footprint(t.entry) < 120
                ? "medium"
                : "large"))) &&
      [
        t.saved?.name,
        t.entry.name,
        "role" in t.entry ? t.entry.role : "",
        "role" in t.entry
          ? outfits[outfitFor(t.entry)] + " " + genderName(t.entry)
          : t.entry.description,
        t.saved?.data.role,
        categories[t.entry.category],
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const use = (t: Tile) => {
    const e = t.entry,
      data = t.saved?.data || {};
    onUse(t.kind, {
      ...e,
      ...data,
      identity: data.role || ("identity" in e ? e.identity : ""),
      name: t.saved?.name || e.name,
    });
  };
  function toggle(t: Tile) {
    const existing =
      star(t) ||
      t.saved ||
      saved.find((s) => s.asset_id === t.entry.id && s.name === t.entry.name);
    if (existing) {
      const { id, ...body } = existing;
      void write(
        () =>
          api("/library/" + id, "PUT", {
            ...body,
            favorite: !existing.favorite,
          }),
        existing.favorite ? "已取消收藏" : "已收藏",
      );
    } else
      void write(
        () => post({ ...defaults(t), favorite: true }),
        "已收藏到私人资源库",
      );
  }
  if (!catalog || (personal && !savedReady))
    return (
      <div>
        {error ? (
          <p role="alert">
            {error}{" "}
            <button onClick={() => retry((n) => n + 1)}>重新加载</button>
          </p>
        ) : (
          <p role="status">正在读取资源库…</p>
        )}
      </div>
    );
  return (
    <section className="asset-library" aria-label={section + "内容"}>
      <div className="asset-tools">
        <input
          aria-label="搜索资产"
          type="search"
          placeholder="搜索名称或身份"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="资产分类"
          value={category}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">全部分类</option>
          {Object.entries(categories).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
        {section.includes("3D") && (
          <select
            aria-label="资源类型"
            value={kindFilter}
            onChange={(e) => {
              setKindFilter(e.target.value as "" | Kind);
              setDetail("");
            }}
          >
            <option value="">全部类型</option>
            <option value="scene">场景</option>
            <option value="character">人物</option>
          </select>
        )}
        {kind && (
          <select
            aria-label={kind === "scene" ? "场景面积" : "人物外观筛选"}
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
          >
            <option value="">
              {" "}
              {kind === "scene" ? "全部面积" : "全部造型"}
            </option>
            {kind === "scene" ? (
              <>
                <option value="small">小空间 · 小于 35 m²</option>
                <option value="medium">中空间 · 35–119 m²</option>
                <option value="large">大空间 · 120 m² 以上</option>
              </>
            ) : (
              <>
                <option value="female">女性</option>
                <option value="male">男性</option>
                <option value="historical">古风服装</option>
              </>
            )}
          </select>
        )}
        <button
          type="button"
          aria-pressed={onlyFav}
          onClick={() => setOnlyFav(!onlyFav)}
        >
          只看收藏
        </button>
        {personal && (
          <button
            type="button"
            onClick={() => {
              const t = built.find((t) => t.kind === kind)!;
              edit({ draft: { ...defaults(t), name: "" } });
            }}
          >
            创建{kind === "scene" ? "场景" : "人物"}
          </button>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && !editing && !pendingDelete && <p role="alert">{error}</p>}
      {tiles.length === 0 && (
        <p>
          {query || category || onlyFav || detail
            ? "没有匹配的资源。"
            : "私人资源库为空，可从模板创建或收藏。"}
        </p>
      )}
      <div className="asset-grid">
        {tiles.map((t) => {
          const e = t.entry,
            s = t.saved,
            name = s?.name || e.name;
          return (
            <article
              key={s?.id || e.id}
              className={"asset-tile asset-" + t.kind}
            >
              <button
                className="asset-thumbnail"
                aria-label={"预览 " + name}
                onClick={() => view(t)}
              >
                <img
                  loading="lazy"
                  decoding="async"
                  src={"role" in e ? costumeImage(e, "portrait") : (unrealSceneImage(e.id) ?? e.thumbnail)}
                  alt={name + ("role" in e ? "肖像" : "三维预览")}
                />
                {"size" in e && (
                  <span className="asset-area">{formatArea(e)}</span>
                )}
              </button>
              <div className="asset-info">
                <small>
                  {categories[e.category]} ·{" "}
                  {t.kind === "scene"
                    ? "场景"
                    : "role" in e
                      ? genderName(e) + " · " + (s?.data.role || e.role)
                      : "人物"}
                </small>
                <h3>{name}</h3>
                <p className="asset-description">
                  {"size" in e
                    ? s?.data.description || e.description
                    : outfits[outfitFor(e)]}
                </p>
                <div className="asset-actions">
                  <button onClick={() => use(t)}>使用</button>
                  <button
                    disabled={busy || !savedReady}
                    onClick={() => toggle(t)}
                    aria-pressed={Boolean(star(t))}
                  >
                    {star(t) ? "已收藏" : "收藏"}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      edit({
                        draft: {
                          ...defaults(t),
                          name: name + " 副本",
                          favorite: false,
                        },
                      })
                    }
                  >
                    复制
                  </button>
                  {s && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() => edit({ draft: defaults(t), id: s.id })}
                      >
                        编辑
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => {
                          fail("");
                          askDelete(s);
                        }}
                      >
                        删除
                      </button>
                    </>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {pendingDelete && (
        <ConfirmDialog
          title="删除私人模板"
          message={`「${pendingDelete.name}」将从私人资源库删除。`}
          action="确认删除"
          busy={busy}
          error={error}
          onClose={() => {
            askDelete(null);
            fail("");
          }}
          onConfirm={() =>
            void write(
              () => api("/library/" + pendingDelete.id, "DELETE"),
              "已删除私人模板",
            )
          }
        />
      )}
      {preview && (
        <Preview
          tile={preview}
          close={() => view(null)}
          use={() => {
            view(null);
            use(preview);
          }}
        />
      )}
      {editing && (
        <Editor
          registry={catalog}
          draft={editing.draft}
          error={error}
          busy={busy}
          close={() => edit(null)}
          submit={(d) =>
            void write(
              () =>
                editing.id ? api("/library/" + editing.id, "PUT", d) : post(d),
              "私人模板已保存",
            )
          }
        />
      )}
    </section>
  );
}
export default AssetLibrary;
