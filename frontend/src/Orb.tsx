import { useEffect, useRef } from "react";

// A topographic sphere for the brand panel.
export function Orb() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const size = 720;
    canvas.width = canvas.height = size;
    ctx.translate(360, 360);
    ctx.rotate(-0.28);
    for (let band = -48; band <= 48; band++) {
      const lat = (band * Math.PI) / 100;
      ctx.beginPath();
      for (let i = 0; i <= 150; i++) {
        const lon = -Math.PI / 2 + (i * Math.PI) / 150;
        const x = Math.cos(lat) * Math.sin(lon),
          y = Math.sin(lat),
          z = Math.cos(lat) * Math.cos(lon);
        const noise =
          Math.sin(6 * x + 4 * y + z) * Math.cos(7 * y - 5 * z) +
          0.45 * Math.sin(11 * x - 6 * y + 4 * z);
        const radius = 276 + 14 * noise;
        const px = x * radius,
          py = y * radius + z * 19 * noise;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle =
        "rgba(179,224,157," + (0.55 + 0.27 * Math.cos(lat)) + ")";
      ctx.lineWidth = 1.55;
      ctx.stroke();
    }
  }, []);
  return <canvas className="orb" ref={ref} aria-hidden="true" />;
}
