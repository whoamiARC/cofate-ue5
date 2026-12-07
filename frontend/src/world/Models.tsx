import { useEffect, useState } from "react";
import { api, setAICalls } from "../identity";
import { AICallSwitch } from "../AICallSwitch";
import { ConfirmDialog } from "../AppDialog";
const labels: Record<string, string> = {
  scene: "场景生成",
  character: "人物生成",
  dialogue: "人物对话",
  decision: "Agent 决策",
  memory: "记忆总结",
  forecast: "现实推演",
  reasoning: "复杂推理",
};
type Config = {
  id: string;
  provider: string;
  base_url: string;
  model: string;
  options: Partial<Record<string, number | null>>;
};
type Registry = {
  calls_enabled: boolean;
  account_config_id: string | null;
  configs: Config[];
  tasks: string[];
  routes: { world_id: string | null; task: string; config_id: string }[];
};
const fields = [
  ["provider", "供应商名称", "DeepSeek"],
  ["base_url", "API Base URL", "https://api.deepseek.com"],
  ["model", "模型名称", "deepseek-flash"],
  ["api_key", "API Key", ""],
  ["temperature", "Temperature", "0.7"],
  ["max_tokens", "最大 Token 数", "4096"],
  ["timeout", "超时秒数", "45"],
  ["input_price", "输入美元 / 百万 Token", ""],
  ["output_price", "输出美元 / 百万 Token", ""],
];

function modelBody(form: HTMLFormElement, key?: string) {
  const body = Object.fromEntries(new FormData(form));
  return {
    ...body,
    api_key: key?.trim() || undefined,
    temperature: Number(body.temperature),
    timeout: Number(body.timeout),
    max_tokens: Number(body.max_tokens),
    input_price: body.input_price ? Number(body.input_price) : null,
    output_price: body.output_price ? Number(body.output_price) : null,
  };
}

export function Models({ worlds }: { worlds: { id: string; name: string }[] }) {
  const [data, set] = useState<Registry | null>(null),
    [world, select] = useState(""),
    [msg, notice] = useState(""),
    [busy, wait] = useState(false);
  const [deleting, askDelete] = useState<Config | null>(null);
  const [replacement, setReplacement] = useState("");
  const [revealed, setRevealed] = useState<string | null>(null);
  const account = data?.configs.find((c) => c.id === data.account_config_id);
  async function refresh() {
    set(await api<Registry>("/models"));
  }
  useEffect(() => {
    refresh().catch((e) => notice(e.message));
  }, []);
  async function run(fn: () => Promise<unknown>, message: string) {
    wait(true);
    notice("");
    try {
      await fn();
      await refresh();
      notice(message);
    } catch (e) {
      notice((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function showKey() {
    if (revealed !== null) {
      setRevealed(null);
      return;
    }
    wait(true);
    notice("");
    try {
      const result = await api<{ api_key: string }>("/models/account/key");
      setRevealed(result.api_key);
    } catch (e) {
      notice((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="v6-pane">
      <h2>AI 模型配置</h2>
      {data && (
        <div>
          <p>{data.calls_enabled ? "所有世界的 AI 调用已启用。" : "所有世界和手动生成的 AI 调用均已暂停。"}</p>
          <AICallSwitch enabled={data.calls_enabled} busy={busy} onToggle={() => {
            const enabled = !data.calls_enabled;
            void run(() => setAICalls(enabled), enabled ? "AI 调用已恢复" : "所有 AI 调用已暂停");
          }} />
        </div>
      )}
      {data && (
      <form
        key={account?.id ?? "new-account-model"}
        onSubmit={(e) => {
          e.preventDefault();
          const body = modelBody(e.currentTarget, replacement);
          void run(async () => {
            await api("/models/account", "PUT", body);
            setReplacement("");
            setRevealed(null);
          }, "账号模型已保存");
        }}
      >
        <div className="v6-grid">
          {fields.map(([name, label, value]) => name === "api_key" ? (
            <div key={name}>
              <label>
                API Key
                <input
                  name="api_key"
                  type={revealed !== null ? "text" : "password"}
                  autoComplete="new-password"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={account ? "••••••••••••" : "输入 API Key"}
                  required={!account}
                  value={replacement || revealed || ""}
                  onChange={(e) => {
                    setReplacement(e.target.value);
                    setRevealed(null);
                  }}
                />
              </label>
              {account && !replacement && (
                <button type="button" disabled={busy} onClick={() => void showKey()}>
                  {revealed === null ? "显示密钥" : "隐藏密钥"}
                </button>
              )}
            </div>
          ) : (
            <label key={name}>
              {label}
              <input
                name={name}
                defaultValue={
                  account && (name === "provider" || name === "base_url" || name === "model")
                    ? account[name]
                    : account?.options[name] ?? value
                }
                type={name === "base_url" ? "url" : "text"}
                autoComplete="off"
                required={!name.endsWith("price")}
              />
            </label>
          ))}
        </div>
        <button disabled={busy}>保存账号模型</button>
        {account && (
          <button type="button" disabled={busy} onClick={() => {
            notice("");
            setRevealed(null);
            askDelete(account);
          }}>删除密钥</button>
        )}
      </form>
      )}
      {msg && !deleting && <p role="status">{msg}</p>}
      <details>
        <summary>添加任务专用模型</summary>
        <form onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const body = modelBody(form, String(new FormData(form).get("api_key") ?? ""));
          void run(async () => {
            await api("/models", "POST", body);
            form.reset();
          }, "模型已保存");
        }}>
          <div className="v6-grid">
            {fields.map(([name, label, value]) => (
              <label key={name}>{label}
                <input name={name} defaultValue={value} required={!name.endsWith("price")}
                  autoComplete={name === "api_key" ? "new-password" : "off"}
                  type={name === "api_key" ? "password" : name === "base_url" ? "url" : "text"} />
              </label>
            ))}
          </div>
          <button disabled={busy}>保存任务专用模型</button>
        </form>
      </details>
      {data?.configs.filter((c) => c.id !== data.account_config_id).map((c) => (
        <article key={c.id}>
          <b>
            {c.provider} · {c.model}
          </b>
          <p>{c.base_url}</p>
          <button
            disabled={busy || !data.calls_enabled}
            onClick={() =>
              run(() => api("/models/" + c.id + "/test", "POST"), "连接成功")
            }
          >
            连接测试
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget,
                k = new FormData(f).get("key");
              void run(async () => {
                await api("/models/" + c.id + "/key", "PATCH", { api_key: k });
                f.reset();
              }, "密钥已轮换");
            }}
          >
            <label>
              新密钥
              <input name="key" autoComplete="off" required type="password" />
            </label>
            <button disabled={busy}>轮换密钥</button>
          </form>
          <button
            disabled={busy}
            onClick={() => {
              notice("");
              askDelete(c);
            }}
          >
            删除配置
          </button>
        </article>
      ))}
      {deleting && (
        <ConfirmDialog
          title="删除模型配置"
          message={`「${deleting.provider} · ${deleting.model}」及其任务分配将删除。`}
          action="确认删除"
          busy={busy}
          error={msg}
          onClose={() => {
            askDelete(null);
            notice("");
          }}
          onConfirm={() =>
            void run(async () => {
              await api(deleting.id === account?.id ? "/models/account" : "/models/" + deleting.id, "DELETE");
              setReplacement("");
              askDelete(null);
            }, "已删除")
          }
        />
      )}
      <h3>任务使用的模型</h3>
      <label>
        应用范围
        <select value={world} onChange={(e) => select(e.target.value)}>
          <option value="">账号默认</option>
          {worlds.map((w) => (
            <option value={w.id} key={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      </label>
      {data?.tasks.map((t) => (
        <label key={t}>
          {labels[t]}
          <select
            disabled={busy}
            value={
              data.routes.find(
                (r) => r.world_id === (world || null) && r.task === t,
              )?.config_id || ""
            }
            onChange={(e) =>
              run(
                () =>
                  api("/models/assignment", "PUT", {
                    world_id: world || null,
                    task: t,
                    config_id: e.target.value || null,
                  }),
                "任务分配已保存",
              )
            }
          >
            <option value="">{world ? "继承账号任务配置" : "使用账号模型"}</option>
            {data.configs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.provider} / {c.model}
              </option>
            ))}
          </select>
        </label>
      ))}
    </section>
  );
}
export function Usage() {
  const [d, set] = useState<{ summary: any[]; recent: any[] }>(),
    [err, fail] = useState("");
  useEffect(() => {
    api<any>("/models/usage")
      .then(set)
      .catch((e) => fail(e.message));
  }, []);
  return (
    <div className="v6-pane">
      {err && <p>{err}</p>}
      {d?.summary.length === 0 && <p>尚无模型调用记录</p>}
      {d?.summary.map((s, i) => (
        <p key={i}>
          {s.provider} · {s.model} · {labels[s.task]}　{s.calls} 次　
          {s.tokens ?? "用量未知"} tokens　
          {s.cost_usd == null
            ? "未设置计价"
            : Number(s.cost_usd).toFixed(5) + " USD"}
        </p>
      ))}
      <details>
        <summary>最近的请求记录</summary>
        {d?.recent.map((r) => (
          <p key={r.request_id}>
            {r.request_id} · {r.model} · {r.latency_ms} ms · {r.status}{" "}
            {r.error}
          </p>
        ))}
      </details>
    </div>
  );
}
