import { ArrowLeft } from "lucide-react";
import { AppLink } from "../navigation";
import { useDisplayPreferences } from "../displayLocale";

export const worldsHref = "/?section=worlds";

export function WorldExit() {
  const { t } = useDisplayPreferences();
  return (
    <AppLink className="world-exit" href={worldsHref}>
      <ArrowLeft size={17} aria-hidden="true" />
      {t("退出世界")}
    </AppLink>
  );
}
