import { Power } from "lucide-react";
import { useDisplayPreferences } from "./displayLocale";
import "./aiCallSwitch.css";

export function AICallSwitch({ enabled, busy, onToggle }: {
  enabled: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  const { t } = useDisplayPreferences();
  return (
    <button type="button" className="ai-call-switch" role="switch" aria-label={t("AI 调用")}
      aria-checked={enabled} title={t(enabled ? "暂停全部 AI 调用" : "恢复 AI 调用")}
      disabled={busy} onClick={onToggle}>
      <span className="ai-switch-track" aria-hidden="true"><Power size={12} /></span>
      <span>{t(enabled ? "AI 已启用" : "AI 已暂停")}</span>
    </button>
  );
}
