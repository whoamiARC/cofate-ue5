import { useEffect, useRef, useState } from "react";

export function useSceneFullscreen() {
  const viewport = useRef<HTMLElement>(null);
  const [native, setNative] = useState(false);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    function sync() {
      setNative(!!viewport.current && document.fullscreenElement === viewport.current);
    }
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  useEffect(() => {
    if (!fallback) return;
    const surface = viewport.current;
    const original = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    function exit(event: KeyboardEvent) {
      if (!surface || event.defaultPrevented || surface.querySelector("dialog[open]")) return;
      if (event.key === "Escape") setFallback(false);
      if (event.key === "Tab") {
        const controls = Array.from(surface.querySelectorAll<HTMLElement>("button:not([disabled]), canvas[tabindex]"))
          .filter((node) => node.getClientRects().length && getComputedStyle(node).visibility !== "hidden");
        if (!controls.length) return;
        const index = controls.findIndex((node) => node === document.activeElement);
        if (index < 0 || (event.shiftKey ? index === 0 : index === controls.length - 1)) {
          event.preventDefault();
          controls[event.shiftKey ? controls.length - 1 : 0].focus();
        }
      }
    }
    window.addEventListener("keydown", exit);
    return () => {
      window.removeEventListener("keydown", exit);
      original?.focus();
    };
  }, [fallback]);

  async function toggle() {
    const surface = viewport.current;
    if (!surface) return;
    if (document.fullscreenElement === surface) {
      await document.exitFullscreen();
      return;
    }
    if (fallback) {
      setFallback(false);
      return;
    }
    if (surface.requestFullscreen && document.fullscreenEnabled) {
      try {
        await surface.requestFullscreen();
        return;
      } catch {
        // Embedded pages and some touch browsers restrict native fullscreen.
      }
    }
    setFallback(true);
  }

  return { viewport, expanded: native || fallback, fallback, toggle };
}
