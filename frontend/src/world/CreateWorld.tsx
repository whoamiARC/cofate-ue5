import { useState, useEffect, useRef, useId } from "react";
import { api } from "../identity";
import { navigateTo } from "../navigation";
import { AppDialog } from "../AppDialog";
import { useDisplayPreferences } from "../displayLocale";
import type { Profile } from "./types";
import { loadAssetRegistry, type CatalogScene } from "./assetRegistry";
import { costumeImage, outfits } from "./wardrobe";

const steps = [
  "基本信息",
  "选择场景",
  "添加人物",
  "自定义人物",
  "世界规则",
  "创建世界",
];
export function CreateWorld({ close }: { close: () => void }) {
  const { language, t } = useDisplayPreferences();
  const [step, setStep] = useState(0),
    [name, setName] = useState(""),
    [description, describe] = useState("");
  const [people, populate] = useState<Profile[]>([]),
    [included, include] = useState([true, true, true, true]);
  const [scenes, setScenes] = useState<CatalogScene[]>([]);
  const [sceneId, selectScene] = useState("compact-loft-dorm");
  const [rule, setRule] = useState(""),
    [startRunning, setStartRunning] = useState(true),
    [scale, speed] = useState(1),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    loadAssetRegistry()
      .then((r) => setScenes(r.scenes))
      .catch((e) => fail(e.message));
  }, []);
  const scene = scenes.find((s) => s.id === sceneId);
  const cityPreset = scene?.defaultResidents ? scene.id : undefined;
  useEffect(() => {
    const abort = new AbortController();
    populate([]);
    api<Profile[]>("/worlds/defaults/residents" + (cityPreset ? "?asset_id=" + encodeURIComponent(cityPreset) : ""),
      "GET", undefined, abort.signal)
      .then((people) => {
        if (abort.signal.aborted) return;
        populate(cityPreset ? people : people.map((a, i) => ({
          ...a, appearance: [0, 4, 2, 5][i], outfit: ["hoodie", "cardigan", "field", "blazer"][i],
        })));
        include(people.map((_, i) => i < (scene?.defaultResidents ?? Math.min(4, scene?.capacity ?? 4))));
      })
      .catch((error) => { if (!abort.signal.aborted) fail(error.message); });
    return () => abort.abort();
  }, [cityPreset]);
  const roster = people.filter((_, i) => included[i]);
  const form = useRef<HTMLFormElement>(null);
  const formId = useId();
  useEffect(() => {
    form.current?.parentElement?.scrollTo(0, 0);
  }, [step]);
  async function next() {
    if (step < 5) {
      setStep(step + 1);
      return;
    }
    wait(true);
    fail("");
    try {
      const w = await api<{ id: string }>("/worlds", "POST", {
        name,
        description,
        asset_id: sceneId,
        residents: roster,
        rule,
        time_scale: scale,
        start_running: startRunning,
      });
      navigateTo("/worlds/" + w.id);
    } catch (e) {
      fail((e as Error).message);
      wait(false);
    }
  }
  function change(
    i: number,
    key: keyof Omit<Profile, "appearance">,
    value: string,
  ) {
    populate(people.map((p, j) => (j === i ? { ...p, [key]: value } : p)));
  }
  return (
    <AppDialog
      title={t("创建世界")}
      detail={t("第 {step} / {total} 步 · {title}", { step: step + 1, total: steps.length, title: t(steps[step]) })}
      onClose={close}
      closeLabel={t("关闭")}
      locked={busy}
      actions={
        <>
          {step > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setStep(step - 1)}
            >
              {t("上一步")}
            </button>
          )}
          <button
            className="primary"
            form={formId}
            type="submit"
            disabled={
              busy || (step >= 1 && !scene) || (!people.length && step >= 2)
            }
          >
            {t(busy ? "正在创建…" : step === 5 ? "创建并进入世界" : "下一步")}
          </button>
        </>
      }
    >
      <form
        id={formId}
        ref={form}
        className="wizard app-dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          void next();
        }}
      >
        <progress aria-label={t("创建进度")} value={step + 1} max={steps.length} />
        {step === 0 && (
          <>
            <label>
              {t("世界名称")}
              <input
                autoFocus
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              {t("描述")}
              <textarea
                value={description}
                maxLength={2000}
                onChange={(e) => describe(e.target.value)}
              />
            </label>
          </>
        )}
        {step === 1 && (
          <>
            <label>
              {t("场景")}
              <select
                aria-label={t("场景")}
                value={sceneId}
                onChange={(e) => {
                  selectScene(e.target.value);
                  const item = scenes.find((s) => s.id === e.target.value);
                  include(
                    included.map(
                      (_, i) => i < (item?.defaultResidents ?? Math.min(4, item?.capacity || 4)),
                    ),
                  );
                }}
              >
                {scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {t(s.name)} · {s.size.join(" × ")} m
                  </option>
                ))}
              </select>
            </label>
            {scene && (
              <figure className="wizard-scene-preview">
                <img src={scene.thumbnail} alt={t(scene.name)} />
                <figcaption>{scene.description}</figcaption>
              </figure>
            )}
            {scene?.id === "empty-valley" && <p>地图初始没有建筑。保留至少两位居民并启用 AI 后，他们可以自行商量选址和施工。你也可以先创建纯空地图。</p>}
          </>
        )}
        {step === 2 && (
          <>
            <p>{t("选择初始人物，也可以创建空世界。")}</p>
            {people.map((p, i) => (
              <label className="pick" key={i}>
                <input
                  type="checkbox"
                  disabled={
                    !included[i] && roster.length >= (scene?.capacity || 4)
                  }
                  checked={included[i]}
                  onChange={(e) =>
                    include(
                      included.map((x, j) => (i === j ? e.target.checked : x)),
                    )
                  }
                />
                {p.name} · {p.personality}
              </label>
            ))}
          </>
        )}
        {step === 3 && (
          <>
            {!roster.length && <p>{t("空世界，可在 Creator 模式添加人物。")}</p>}
            {people.map(
              (p, i) =>
                included[i] && (
                  <fieldset key={i}>
                    <legend>{t("人物 {n}", { n: i + 1 })}</legend>
                    <div className="wizard-character-look">
                      <img
                        src={costumeImage(p, "look")}
                        alt={p.name}
                      />
                      <div>
                        <label>
                          {t("人物外观")}
                          <select
                            value={p.appearance}
                            onChange={(e) =>
                              populate(
                                people.map((a, j) =>
                                  i === j
                                    ? {
                                        ...a,
                                        appearance: Number(e.target.value),
                                      }
                                    : a,
                                ),
                              )
                            }
                          >
                            {Array.from({ length: 8 }, (_, k) => (
                              <option key={k} value={k}>
                                {t(k < 4 ? "男性" : "女性")} {(k % 4) + 1}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          {t("人物服装")}
                          <select
                            value={p.outfit || "auto"}
                            onChange={(e) =>
                              change(i, "outfit", e.target.value)
                            }
                          >
                            <option value="auto">{t("按人物身份搭配")}</option>
                            {Object.entries(outfits).map(([id, label]) => (
                              <option key={id} value={id}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </div>
                    {(["name", "personality", "goal"] as const).map(
                      (key, j) => (
                        <label key={key}>
                          {t(["名称", "性格", "目标"][j])}
                          <input
                            required
                            maxLength={j ? 300 : 30}
                            value={p[key]}
                            onChange={(e) => change(i, key, e.target.value)}
                          />
                        </label>
                      ),
                    )}
                  </fieldset>
                ),
            )}
          </>
        )}
        {step === 4 && (
          <>
            <label>
              {t("运行倍率")}
              <select
                value={scale}
                onChange={(e) => speed(Number(e.target.value))}
              >
                {[1, 2, 5, 10, 30, 60].map((v) => (
                  <option key={v} value={v}>
                    {v}×
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("世界规则")}
              <textarea
                value={rule}
                onChange={(e) => setRule(e.target.value)}
                maxLength={400}
                placeholder={t("例如：晚上十点后保持安静")}
              />
            </label>
          </>
        )}
        {step === 5 && (
          <>
            <h2>{name}</h2>
            <p>
              {t(scene?.name || "")} · {t("私人")} · {scale}×
            </p>
            <p>{roster.map((p) => p.name).join(language === "en-US" ? ", " : "、") || t("空世界")}</p>
            <p>{rule}</p>
            <label className="pick">
              <input
                type="checkbox"
                checked={startRunning}
                onChange={(e) => setStartRunning(e.target.checked)}
              />
              {t("创建后开始自主生活")}
            </label>
            {startRunning && (
              <small>
                {t("关闭页面后模拟继续，社交决策会使用为此世界配置的模型额度。")}
              </small>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </form>
    </AppDialog>
  );
}
