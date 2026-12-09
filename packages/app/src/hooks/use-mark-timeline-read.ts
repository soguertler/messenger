import { useEffect, useRef, type RefObject } from "react";

export function useMarkTimelineRead(
  viewport: RefObject<HTMLDivElement | null>,
  eventId: string | undefined,
  markRead: ((eventId: string) => Promise<void>) | undefined,
) {
  const sent = useRef<string>(undefined);
  const pending = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    const view = viewport.current;
    if (!view || !eventId || !markRead) return;
    let timer: ReturnType<typeof setTimeout>;
    let active = true;
    const canMark = () =>
      document.visibilityState === "visible" &&
      document.hasFocus() &&
      view.clientHeight > 0 &&
      view.scrollTop > -4;
    const schedule = () => {
      clearTimeout(timer);
      if (!canMark() || sent.current === eventId) return;
      timer = setTimeout(() => {
        pending.current = pending.current.then(async () => {
          if (!active || !canMark() || sent.current === eventId) return;
          try {
            await markRead(eventId);
            sent.current = eventId;
          } catch (error) {
            console.warn("Could not send read receipt", error);
          }
        });
      }, 500);
    };

    const resize = new ResizeObserver(schedule);
    resize.observe(view);
    view.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("focus", schedule);
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      active = false;
      clearTimeout(timer);
      resize.disconnect();
      view.removeEventListener("scroll", schedule);
      window.removeEventListener("focus", schedule);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [viewport, eventId, markRead]);
}
