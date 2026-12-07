export function localUtterance(text: string, preferred?: string, cast = 0) {
  if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") return null;
  const voices = window.speechSynthesis.getVoices().filter((voice) => voice.localService);
  const zh = voices.filter((voice) => /^zh(?:-|_|$)/i.test(voice.lang));
  const mandarin = zh.filter((voice) => /^zh(?:[-_](?:CN|TW|Hans|Hant))?$/i.test(voice.lang));
  const candidates = mandarin.length ? mandarin : zh;
  const voice = voices.find((entry) => entry.name === preferred) ?? candidates[cast % candidates.length];
  if (!voice) return null;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  utterance.rate = 1.17;
  utterance.pitch = 0.96 + cast % 5 * 0.035;
  return utterance;
}
