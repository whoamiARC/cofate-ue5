import { useEffect, useState } from "react";
import VoiceLine from "./VoiceLine";
import { api } from "../identity";
import { AppDialog } from "../AppDialog";
import type { Agent, WorldEvent } from "./types";

export function Dialogue({
  base,
  actor,
  close,
  container,
}: {
  base: string;
  actor: Agent;
  close: () => void;
  container?: HTMLElement | null;
}) {
  const [items, setItems] = useState<WorldEvent[]>([]),
    [next, setNext] = useState<string | null>(null),
    [busy, wait] = useState(true),
    [error, fail] = useState("");
  const endpoint = base + "/agents/" + actor.id + "/dialogue";
  const query = (before: string | null) =>
    api<{ events: WorldEvent[]; next: string | null }>(
      endpoint + (before ? "?before=" + encodeURIComponent(before) : ""),
    );
  useEffect(() => {
    let active = true;
    query(null)
      .then((data) => {
        if (active) {
          setItems(data.events);
          setNext(data.next);
        }
      })
      .catch((e) => {
        if (active) fail(e.message);
      })
      .finally(() => {
        if (active) wait(false);
      });
    return () => {
      active = false;
    };
  }, [endpoint]);
  async function older() {
    wait(true);
    try {
      const data = await query(next);
      setItems((old) => old.concat(data.events));
      setNext(data.next);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <AppDialog
      title={actor.name + " · 对话记录"}
      label="人物对话"
      onClose={close}
      container={container}
    >
      {items.map((e) => (
        <p key={e.id}>
          <small>
            {e.clock_kind === "legacy_wall" ? "历史实时时刻 " : ""}
            {new Date(e.at).toLocaleString("zh-CN")} · {e.source}
          </small>
          <br />
          <span className="dialogue-message">{e.text}</span>{" "}
          {e.speech && (
            <VoiceLine
              text={e.speech}
              preferred={e.actor === actor.id ? actor.voice : undefined}
            />
          )}
        </p>
      ))}
      {error && <p role="alert">{error}</p>}
      {busy && <p>正在读取对话…</p>}
      {!error && !busy && !items.length && <p>尚无对话</p>}
      {next && (
        <button disabled={busy} onClick={older}>
          查看更早对话
        </button>
      )}
    </AppDialog>
  );
}
