import { GoTrueClient } from "@supabase/auth-js";
import { currentLanguage, translate } from "./displayLocale";
const url = import.meta.env.VITE_SUPABASE_SAME_ORIGIN === "1"
  ? window.location.origin
  : import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const authOrigin = url ? new URL(url.endsWith("/") ? url : url + "/") : null;
export const auth = authOrigin && key ? new GoTrueClient({
  url: new URL("auth/v1", authOrigin).href,
  headers: { apikey: key, Authorization: "Bearer " + key },
  storageKey: "sb-" + authOrigin.hostname.split(".")[0] + "-auth-token",
  flowType: "implicit",
}) : null;

export async function apiResponse(
  path: string,
  method = "GET",
  data?: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  const language = currentLanguage();
  const t = (key: string, vars?: Record<string, string | number>) => translate(language, key, vars);
  const session = (await auth?.getSession())?.data.session;
  if (!session) throw new Error(t("请重新登录"));
  let response: Response;
  try {
    response = await fetch("/api" + path, {
      method,
      signal,
      headers: {
        Authorization: "Bearer " + session.access_token,
        "Content-Type": "application/json",
      },
      body: data ? JSON.stringify(data) : undefined,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(t("请求未完成，请检查网络连接后重试。"));
  }
  if (!response.ok) {
    if (response.status >= 500) throw new Error(t("服务暂时不可用，请稍后重试。") + ` (${response.status})`);
    const error = await response.json().catch(() => ({}));
    if (typeof error.detail === "string") throw new Error(t(error.detail));
    if (response.status === 422 && Array.isArray(error.detail) && error.detail[0]) {
      const { loc, msg, type } = error.detail[0] as { loc?: (string | number)[]; msg?: string; type?: string };
      const fields: Record<string, string> = { name: "名称", description: "描述", asset_id: "场景", rule: "规则",
        appearance: "人物外观", outfit: "人物服装", personality: "性格", goal: "目标", time_scale: "运行倍率", residents: "人物" };
      const last = fields[String(loc?.at(-1))];
      const index = loc?.find((part) => typeof part === "number");
      const field = last ? (typeof index === "number" ? t("第 {n} 位人物的{field}", { n: index + 1, field: t(last) }) : t(last)) : "";
      const count = msg?.match(/at most (\d+) characters/i)?.[1];
      const hint = count ? t("最多 {n} 个字符", { n: count }) : type === "missing" ? t("请填写此项") : type === "too_long" && last === "人物" ? t("请缩短人物列表") : "";
      throw new Error((field ? t("请检查{field}", { field }) : t("请检查提交的信息")) + (hint ? ` (${hint})` : ""));
    }
    throw new Error(t("请求失败") + ` (${response.status})`);
  }
  return response;
}

export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await apiResponse(path, method, data, signal);
  return response.status === 204 ? (undefined as T) : response.json();
}

export function setAICalls(enabled: boolean) {
  return api<{ calls_enabled: boolean }>("/models/calls", "PUT", { enabled });
}
