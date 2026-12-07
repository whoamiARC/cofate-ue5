import { apiResponse } from "../identity";
import type { Runtime } from "./types";

/** Fetch supports the bearer header required by private worlds. */
export async function followRuntime(
  world: string,
  signal: AbortSignal,
  display: (snapshot: Runtime) => void,
): Promise<void> {
  const response = await apiResponse(
    world + "/runtime/stream",
    "GET",
    undefined,
    signal,
  );
  if (
    !response.body ||
    !response.headers.get("content-type")?.includes("text/event-stream")
  )
    throw new Error("世界状态流暂不可用");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    while (!signal.aborted) {
      const chunk = await reader.read();
      if (chunk.done) break;
      pending += chunk.value;
      let split = pending.indexOf("\n\n");
      while (split !== -1) {
        const frame = pending.slice(0, split);
        pending = pending.slice(split + 2);
        const body = frame
          .split("\n")
          .find((line) => line.startsWith("data: "));
        if (body && !signal.aborted)
          display(JSON.parse(body.slice(6)) as Runtime);
        split = pending.indexOf("\n\n");
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
