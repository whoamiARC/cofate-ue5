import { useEffect, useState } from "react";
import { localUtterance } from "./voice";

export default function VoiceLine({
  text,
  preferred,
}: {
  text: string;
  preferred?: string;
}) {
  const [message, note] = useState("");
  useEffect(
    () => () => {
      window.speechSynthesis?.cancel();
    },
    [],
  );
  function speak() {
    const synth = window.speechSynthesis;
    const line = localUtterance(text, preferred);
    if (!synth || !line) {
      note("此设备没有可用的本地中文语音");
      return;
    }
    line.onerror = () => note("语音播放未完成");
    line.onend = () => note("");
    synth.cancel();
    synth.speak(line);
    note("正在朗读");
  }
  return (
    <>
      <button type="button" onClick={speak} aria-label={"朗读：" + text}>
        朗读
      </button>
      {message && <small role="status">{message}</small>}
    </>
  );
}
