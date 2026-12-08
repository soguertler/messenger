import { useEffect, useRef, useState } from "react";

export function useFullscreen() {
  const target = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    const changed = () => setActive(document.fullscreenElement === target.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  async function toggle() {
    const area = target.current;
    if (!area || !document.fullscreenEnabled) return;
    try {
      if (document.fullscreenElement === area) await document.exitFullscreen();
      else await area.requestFullscreen();
    } catch (cause) {
      console.error("Could not change fullscreen mode", cause);
    }
  }

  return { target, active, available: !!globalThis.document?.fullscreenEnabled, toggle };
}
