import { useState } from "react";
import { Languages } from "lucide-react";
import { availableZones, languages, savePreferences, useDisplayPreferences } from "./displayLocale";
import "./displaySettings.css";

export function DisplaySettings() {
  const { language, zone, timeZone, t } = useDisplayPreferences();
  const [search, filter] = useState("");
  const query = search.trim().toLowerCase().replaceAll("_", " ");
  const zones = availableZones.filter((id) => id === zone || id.toLowerCase().replaceAll("_", " ").includes(query));
  return (
    <div className="display-settings">
      <label>{t("语言")}
        <select aria-label={t("语言")} value={language} onChange={(e) => {
          const selected = languages.find(([id]) => id === e.target.value);
          if (selected) savePreferences({ language: selected[0] });
        }}>
          {languages.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label>{t("搜索时区")}
        <input type="search" value={search} placeholder="UTC, Tokyo, New York…" onChange={(e) => filter(e.target.value)} />
      </label>
      <label>{t("时区")}
        <select aria-label={t("时区")} value={zone} onChange={(e) => { savePreferences({ zone: e.target.value }); filter(""); }}>
          <option value="">{t("跟随设备")}{zone ? "" : ` (${timeZone})`}</option>
          {zones.map((id) => <option key={id} value={id}>{id.replaceAll("_", " ")}</option>)}
        </select>
      </label>
    </div>
  );
}

export function DisplayMenu() {
  const { t } = useDisplayPreferences();
  return <details className="display-menu">
    <summary aria-label={t("语言与时区")} title={t("语言与时区")}><Languages size={18} aria-hidden="true" /></summary>
    <DisplaySettings />
  </details>;
}
