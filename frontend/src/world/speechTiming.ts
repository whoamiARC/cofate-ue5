type Beat = { character: number; start: number; end: number; peak: number; accent: number };

export function speechRhythm(text: string, duration?: number | null) {
  const pieces = text.matchAll(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*|[^\s]/gu);
  const beats: Beat[] = [];
  let length = 0;
  let accent = 0.85;
  for (const { 0: piece, index } of pieces) {
    if (/^[，、,；;：:。！？.!?…]$/u.test(piece)) {
      length += /[，、,；;：:]/u.test(piece) ? 0.12 : 0.20;
      accent = 0.75;
    } else if (/[\u3400-\u9fffA-Za-z0-9]/u.test(piece)) {
      const width = /^[A-Za-z0-9]/u.test(piece) ? 1 / 3.4 : 1 / 5.7;
      const variation = (piece.codePointAt(0) ?? 0) % 7;
      beats.push({ character: index, start: length, end: length + width, peak: 0.17 + variation * 0.035, accent });
      length += width;
      accent *= 0.56;
    }
  }
  return { beats, length, duration: duration ?? Math.max(0.8, length) };
}

export function speechTimeAt(rhythm: ReturnType<typeof speechRhythm>, character: number) {
  const beat = rhythm.beats.find((point) => point.character >= character);
  return beat ? beat.start * rhythm.duration / rhythm.length : rhythm.duration;
}

export function speechExpression(rhythm: ReturnType<typeof speechRhythm>, elapsed: number) {
  if (elapsed < 0 || elapsed >= rhythm.duration || !rhythm.length) return { jaw: 0, emphasis: 0 };
  const position = elapsed * rhythm.length / rhythm.duration;
  const beat = rhythm.beats.find(({ end }) => position < end);
  if (!beat || position < beat.start) return { jaw: 0, emphasis: 0 };
  const pulse = Math.sin(Math.PI * (position - beat.start) / (beat.end - beat.start)) ** 0.65;
  return { jaw: beat.peak * pulse, emphasis: beat.accent * pulse };
}
