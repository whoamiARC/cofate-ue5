import { useEffect, useRef, useState } from "react";
import type { PixelStreaming } from "@epicgames-ps/lib-pixelstreamingfrontend-ue5.7";
import { apiResponse } from "../identity";
import { placeSpeechBubbles, SpeechButtons, type HeadPoint } from "./speechBubbles";
import type { Agent, DialoguePair, WorldEvent } from "./types";
import type { SimulationClock } from "./clock";

export function UnrealPlayer({
  player,
  world,
  agents,
  events,
  activeDialogue,
  clock,
  selected,
  sceneCover,
  onDialogue,
  onReconnect,
}: {
  player: string;
  world: string;
  agents: Agent[];
  events: WorldEvent[];
  activeDialogue?: DialoguePair;
  clock: SimulationClock;
  selected: string;
  sceneCover?: string;
  onDialogue: (id: string) => void;
  onReconnect: () => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const connection = useRef<PixelStreaming | null>(null);
  const labels = useRef(new Map<string, HTMLButtonElement>());
  const links = useRef(new Map<string, SVGPathElement>());
  const heads = useRef<{ time: number; positions: Map<string, HeadPoint> } | null>(null);
  const [state, setState] = useState<"connecting" | "playing" | "offline">(
    "connecting",
  );
  const [stats, setStats] = useState<{ fps: number; rtt?: number }>();
  const [muted, setMuted] = useState(true);
  const [retry, reconnect] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    const renew = () =>
      void apiResponse(
        "/worlds/" + world + "/renderer/heartbeat",
        "POST",
        undefined,
        abort.signal,
      ).catch(() => {});
    renew();
    const timer = window.setInterval(renew, 12000);
    return () => {
      abort.abort();
      window.clearInterval(timer);
    };
  }, [world]);

  useEffect(() => {
    if (state !== "playing") {
      for (const node of labels.current.values()) node.style.visibility = "hidden";
      for (const path of links.current.values()) path.removeAttribute("d");
      return;
    }
    let frame = 0;
    function repaint() {
      const element = surface.current;
      const video = element?.querySelector("video");
      const receipt = heads.current;
      if (element && video?.videoWidth && video.videoHeight) {
        const scale = Math.min(element.clientWidth / video.videoWidth, element.clientHeight / video.videoHeight);
        const width = video.videoWidth * scale;
        const height = video.videoHeight * scale;
        const x = (element.clientWidth - width) / 2;
        const y = (element.clientHeight - height) / 2;
        const points = new Map<string, HeadPoint>();
        if (receipt && performance.now() - receipt.time < 850) {
          for (const [id, head] of receipt.positions) {
            points.set(id, { x: x + head.x * width, y: y + head.y * height });
          }
        }
        placeSpeechBubbles(labels.current, points, { x, y, width, height }, links.current);
      }
      frame = requestAnimationFrame(repaint);
    }
    frame = requestAnimationFrame(repaint);
    return () => cancelAnimationFrame(frame);
  }, [state]);

  useEffect(() => {
    const target = surface.current!;
    let active = true;
    setState("connecting");
    setStats(undefined);
    setMuted(true);
    heads.current = null;
    import("@epicgames-ps/lib-pixelstreamingfrontend-ue5.7")
      .then(({ Config, PixelStreaming }) => {
        if (!active) return;
        const ws = new URL(player, location.href);
        ws.protocol = location.protocol === "https:" ? "wss:" : "ws:";
        const client = new PixelStreaming(
          new Config({
            useUrlParams: false,
            initialSettings: {
              ss: ws.href,
              AutoConnect: false,
              AutoPlayVideo: true,
              StartVideoMuted: true,
              HoveringMouse: true,
              FakeMouseWithTouches: true,
              UseMic: false,
              UseCamera: false,
              MaxReconnectAttempts: 4,
              WaitForStreamer: true,
            },
          }),
          { videoElementParent: target },
        );
        connection.current = client;
        client.addResponseEventListener("cofate-heads", (response) => {
          if (!active || !response.includes("cofate-heads-v1")) return;
          try {
            const packet = JSON.parse(response);
            if (packet?.type !== "cofate-heads-v1" || packet.world !== world || !Array.isArray(packet.heads)) return;
            const map = new Map<string, HeadPoint>();
            for (const head of packet.heads.slice(0, 120)) {
              if (typeof head?.id === "string" && Number.isFinite(head.x) && Number.isFinite(head.y) &&
                  head.x >= 0 && head.x <= 1 && head.y >= 0 && head.y <= 1) map.set(head.id, { x: head.x, y: head.y });
            }
            heads.current = { time: performance.now(), positions: map };
          } catch { /* Ignore other streamer payloads. */ }
        });
        client.addEventListener("playStream", () => {
          if (active) setState("playing");
        });
        client.addEventListener("webRtcConnecting", () => {
          if (active) setState("connecting");
        });
        client.addEventListener("webRtcFailed", () => {
          if (active) setState("offline");
        });
        client.addEventListener("webRtcDisconnected", () => {
          if (active) setState("offline");
        });
        client.addEventListener("statsReceived", (event) => {
          const sample = event.data.aggregatedStats;
          const fps = sample.inboundVideoStats.framesPerSecond;
          const rtt = sample.getActiveCandidatePair()?.currentRoundTripTime;
          if (active && typeof fps === "number")
            setStats({
              fps: Math.round(fps),
              rtt: rtt == null ? undefined : Math.round(rtt * 1000),
            });
        });
        client.connect();
      })
      .catch(() => {
        if (active) setState("offline");
      });
    return () => {
      active = false;
      connection.current?.disconnect();
      connection.current = null;
      target.replaceChildren();
    };
  }, [player, retry, world]);

  function audio() {
    const video = surface.current?.querySelector("video");
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
    void video.play().catch(() => setMuted(video.muted));
  }

  return (
    <div className="unreal-player">
      {state !== "playing" && sceneCover && <img className="unreal-poster" src={sceneCover} alt="" />}
      <div
        className="unreal-video"
        ref={surface}
        aria-label="Unreal Engine 5 世界画面"
      />
      <SpeechButtons agents={agents} events={events} activeDialogue={activeDialogue} clock={clock} labels={labels.current} links={links.current} selected={selected} onDialogue={onDialogue} />
      <div className="unreal-connection">
        <span role="status">
          {state === "playing"
            ? "Unreal 实时串流"
            : state === "connecting"
              ? "正在连接 Unreal"
              : "Unreal 连接已断开"}
        </span>
        {state === "playing" && stats && (
          <span>
            {stats.fps} fps{stats.rtt != null && " · " + stats.rtt + " ms"}
          </span>
        )}
        {state === "playing" ? (
          <button onClick={audio}>{muted ? "开启声音" : "静音"}</button>
        ) : (
          <button onClick={() => {
            onReconnect();
            reconnect((n) => n + 1);
          }}>重连</button>
        )}
      </div>
    </div>
  );
}
