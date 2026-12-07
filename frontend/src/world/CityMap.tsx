import { LocateFixed, Map, X } from "lucide-react";
import { useState } from "react";
import { useDisplayPreferences } from "../displayLocale";
import type { Agent, CityLayout, CityLocation } from "./types";

export function CityMap({ city, agents, selected, visit, locate }: {
  city: CityLayout;
  agents: Agent[];
  selected?: Agent;
  visit: (district: CityLocation) => void;
  locate: (agent: Agent) => void;
}) {
  const { t } = useDisplayPreferences();
  const [open, setOpen] = useState(false);
  const [left, top, right, bottom] = city.bounds;
  function position([x, z]: [number, number]) {
    return { left: `${100 * (x - left) / (right - left)}%`, top: `${100 * (z - top) / (bottom - top)}%` };
  }
  return (
    <div className="city-map">
      <button type="button" className="city-map-toggle" aria-expanded={open}
        aria-controls="city-map-panel" onClick={() => setOpen(!open)}>
        {open ? <X size={16} /> : <Map size={16} />}{t("城区地图")}
      </button>
      {open && (
        <section id="city-map-panel" className="city-map-panel" aria-label={t("城区导航")}>
          <div className="city-map-image" aria-label={t("街区和人物位置")}>
            <img src="/assets/v6/city/haicheng-map.png" alt={t("海城俯视地图")} />
            {agents.map((agent) => <span key={agent.id} className={"city-map-agent" + (agent.id === selected?.id ? " selected" : "")}
              style={position(agent.position)} title={agent.name} />)}
            {city.locations.map((district) => (
              <button type="button" key={district.id} className="city-map-marker"
                style={{ ...position(district.point), borderColor: district.color }}
                title={t(district.name)} aria-label={t("前往{name}", { name: t(district.name) })}
                onClick={() => { visit(district); setOpen(false); }} />
            ))}
          </div>
          <div className="city-map-destinations">
            {city.locations.map((district) => (
              <button type="button" key={district.id} onClick={() => { visit(district); setOpen(false); }}>
                <span style={{ background: district.color }} aria-hidden="true" />{t(district.name)}
              </button>
            ))}
          </div>
          {selected && <button type="button" className="city-map-locate" onClick={() => { locate(selected); setOpen(false); }}>
            <LocateFixed size={16} />{t("定位 {name}", { name: selected.name })}
          </button>}
        </section>
      )}
    </div>
  );
}
