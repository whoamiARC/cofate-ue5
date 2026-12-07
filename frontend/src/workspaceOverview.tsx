import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Clapperboard,
  Plus,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import { useDisplayPreferences } from "./displayLocale";
import { AppLink } from "./navigation";
import type { CatalogScene, AssetRegistry } from "./world/assetRegistry";

export type WorldSummary = {
  id: string;
  name: string;
  scene_id: string;
  description: string;
  status?: string;
  role: string;
  created_at: string;
};
export type ProjectSummary = { id: string; title: string; world_id?: string };
export const sceneFor = (registry: AssetRegistry | null, id: string) =>
  registry?.scenes.find(
    (scene) =>
      scene.id ===
        (
          {
            "University Dormitory": "university-dormitory",
            "Corporate Office": "open-office",
            "Coffee Shop": "student-cafe",
            Classroom: "lecture-room",
            Apartment: "family-living-room",
            "City Street": "market-street",
          } as Record<string, string>
        )[id] || scene.id === id,
  );

export function SpaceImage({ scene, eager = false }: { scene?: CatalogScene; eager?: boolean }) {
  return scene && <img src={scene.thumbnail} alt="" decoding="async" loading={eager ? "eager" : "lazy"} />;
}

export function WorkspaceOverview({
  worlds,
  projects,
  registry,
  open,
  generate,
}: {
  worlds: WorldSummary[];
  projects: ProjectSummary[];
  registry: AssetRegistry | null;
  open: (section: string) => void;
  generate: (description: string) => void;
}) {
  const { t } = useDisplayPreferences();
  const [description, setDescription] = useState("");
  const templates = ["compact-loft-dorm", "open-office", "civic-square"]
    .map((id) => sceneFor(registry, id))
    .filter((entry): entry is CatalogScene => !!entry);
  return (
    <div className="overview">
      <div className="overview-hero">
        <div className="overview-copy">
          <p className="overview-tag">{t("数字生命与现实推演")}</p>
          <h1 aria-label="Create your own world">
            Create your
            <br />
            own world<span>.</span>
          </h1>
          <p>Build digital lives. Explore possible futures.</p>
        </div>
        <div className="hero-environment">
          <SpaceImage scene={templates[0]} eager />
          {templates[0] && (
            <span>
              {t(templates[0].name)} <ArrowDownRight size={14} />
            </span>
          )}
        </div>
        <form
          className="world-prompt"
          onSubmit={(event) => {
            event.preventDefault();
            if (description.trim().length >= 5) generate(description.trim());
          }}
        >
          <label htmlFor="simulation-prompt">{t("你想模拟什么？")}</label>
          <textarea
            id="simulation-prompt"
            placeholder={t("描述你想模拟的现实情况……")}
            rows={2}
            maxLength={4000}
            minLength={5}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="prompt-actions">
            <button type="button" onClick={() => open("场景资源库")}>
              {t("从模板开始")}
            </button>
            <button type="button" onClick={() => open("创建世界")}>
              <Plus size={16} /> {t("创建空世界")}
            </button>
            <button
              className="primary"
              type="submit"
              disabled={description.trim().length < 5}
            >
              <Sparkles size={16} /> {t("生成世界")}
            </button>
          </div>
        </form>
      </div>
      <section className="overview-group">
        <header>
          <h2>{t("最近的世界")}</h2>
          <button onClick={() => open("我的世界")}>
            {t("查看全部")} <ArrowRight size={15} />
          </button>
        </header>
        {worlds.length ? (
          <div className="overview-worlds">
            {worlds.slice(0, 3).map((world) => (
              <AppLink
                className="overview-world"
                key={world.id}
                href={"/worlds/" + world.id}
              >
                <SpaceImage scene={sceneFor(registry, world.scene_id)} />
                <div>
                  <b>{world.name}</b>
                  <ArrowUpRight size={16} />
                </div>
              </AppLink>
            ))}
          </div>
        ) : (
          <p className="overview-empty">{t("创建世界后，可在这里继续观察它。")}</p>
        )}
      </section>
      <div className="overview-bottom">
        <section className="overview-group">
          <header>
            <h2>{t("最近的模拟")}</h2>
            <button onClick={() => open("现实推演中心")}>
              {t("推演中心")} <ArrowRight size={15} />
            </button>
          </header>
          {projects.length ? (
            <ul className="overview-list">
              {projects.slice(0, 4).map((project) => (
                <li key={project.id}>
                  <Clapperboard size={17} />{" "}
                  {project.world_id ? (
                    <AppLink href={"/worlds/" + project.world_id}>{project.title}</AppLink>
                  ) : (
                    <button onClick={() => open("现实推演中心")}>
                      {project.title}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="overview-empty">{t("已生成的模拟项目将显示在这里。")}</p>
          )}
        </section>
        <section className="overview-group">
          <header>
            <h2>{t("场景与人物")}</h2>
            <button onClick={() => open("3D资产库")}>
              {t("资源库")} <ArrowRight size={15} />
            </button>
          </header>
          <div className="overview-featured">
            {templates.map((scene) => (
              <button key={scene.id} onClick={() => open("场景资源库")}>
                <SpaceImage scene={scene} />
                <span>{t(scene.name)}</span>
              </button>
            ))}
          </div>
          {registry && (
            <button
              className="overview-count"
              onClick={() => open("人物模板库")}
            >
              {t("浏览 {n} 个数字人物", { n: registry.characters.length })}{" "}
              <ArrowRight size={15} />
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
