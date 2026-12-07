import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
export default function ReplayExport({
  root,
  time,
  caption,
  playback,
  onPlay,
}: {
  root: RefObject<HTMLDivElement | null>;
  time: number;
  caption: string;
  playback: boolean;
  onPlay: () => void;
}) {
  const running = useRef<MediaRecorder | null>(null),
    raf = useRef(0),
    info = useRef({ time, caption }),
    mounted = useRef(true);
  const [active, set] = useState(false),
    [format, choose] = useState("webm"),
    [msg, note] = useState("");
  info.current = { time, caption };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancelAnimationFrame(raf.current);
      if (running.current?.state === "recording") running.current.stop();
    };
  }, []);
  useEffect(() => {
    if (active && !playback && running.current?.state === "recording")
      running.current.stop();
  }, [playback]);
  const mime = (f: string) =>
    f === "mp4"
      ? "video/mp4"
      : MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
        ? "video/webm;codecs=vp8"
        : "video/webm";
  function start() {
    const source =
      root.current?.querySelector<HTMLCanvasElement>(".stage canvas");
    if (
      !source ||
      typeof MediaRecorder === "undefined" ||
      !MediaRecorder.isTypeSupported(mime(format))
    ) {
      note("此浏览器不支持所选录制格式");
      return;
    }
    try {
      const canvas = document.createElement("canvas");
      canvas.width = source.width;
      canvas.height = source.height;
      const ctx = canvas.getContext("2d")!;
      const stream = canvas.captureStream(0);
      const capture = stream.getVideoTracks()[0] as
        CanvasCaptureMediaStreamTrack | undefined;
      const recorder = new MediaRecorder(stream, { mimeType: mime(format) });
      running.current = recorder;
      const chunks: BlobPart[] = [];
      function draw() {
        ctx.drawImage(source!, 0, 0);
        const box = source!.getBoundingClientRect(),
          ratio = canvas.width / box.width;
        ctx.save();
        ctx.scale(ratio, ratio);
        ctx.font = "14px sans-serif";
        for (const b of root.current?.querySelectorAll<HTMLElement>(
          ".bubble",
        ) || []) {
          if (getComputedStyle(b).visibility !== "visible") continue;
          const area = b.getBoundingClientRect(),
            x = area.left - box.left,
            y = area.top - box.top;
          const lines = b.innerText
            .split(/\n/)
            .flatMap((s) => s.match(/.{1,22}/gu) || []);
          ctx.fillStyle = "#142422dc";
          ctx.fillRect(
            x,
            y,
            Math.min(
              320,
              Math.max(...lines.map((s) => ctx.measureText(s).width)) + 14,
            ),
            lines.length * 19 + 6,
          );
          ctx.fillStyle = "white";
          lines.forEach((s, i) => ctx.fillText(s, x + 6, y + 17 + i * 19));
        }
        ctx.fillStyle = "#152324df";
        ctx.fillRect(0, box.height - 32, box.width, 32);
        ctx.fillStyle = "white";
        ctx.fillText(
          new Date(info.current.time).toLocaleString() +
            "   " +
            info.current.caption,
          10,
          box.height - 10,
          box.width - 20,
        );
        ctx.restore();
        capture?.requestFrame();
        raf.current = requestAnimationFrame(draw);
      }
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onstop = () => {
        cancelAnimationFrame(raf.current);
        stream.getTracks().forEach((t) => t.stop());
        if (!mounted.current) return;
        set(false);
        if (!chunks.length) {
          note("尚未录制到画面，请等待三维场景加载后重试。");
          return;
        }
        const url = URL.createObjectURL(
            new Blob(chunks, { type: recorder.mimeType }),
          ),
          a = document.createElement("a");
        a.href = url;
        a.download = "COFATE-replay." + format;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      };
      recorder.start();
      draw();
      set(true);
      note("");
      onPlay();
    } catch (e) {
      note((e as Error).message);
    }
  }
  return (
    <div className="v6-controls">
      <select
        aria-label="导出格式"
        disabled={active}
        value={format}
        onChange={(e) => choose(e.target.value)}
      >
        {["webm", "mp4"]
          .filter(
            (s) =>
              typeof MediaRecorder !== "undefined" &&
              MediaRecorder.isTypeSupported(mime(s)),
          )
          .map((s) => (
            <option key={s}>{s}</option>
          ))}
      </select>
      <button onClick={() => (active ? running.current?.stop() : start())}>
        {active ? "结束并下载" : "导出当前回放视频"}
      </button>
      {msg}
    </div>
  );
}
