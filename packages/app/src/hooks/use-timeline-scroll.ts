import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TimelineProps } from "@/components/default/room/timeline";

const bottomThreshold = 4;

type ScrollProps = Pick<
  TimelineProps,
  "hasOlder" | "loadingOlder" | "olderError" | "loadOlder" | "keepPositionAtBottom"
>;

function firstVisible(rows: HTMLCollection, top: number) {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (rows[mid]!.getBoundingClientRect().bottom <= top) low = mid + 1;
    else high = mid;
  }
  return rows.item(low) as HTMLElement | null;
}

function readingAnchor(view: HTMLElement, list: HTMLElement) {
  const top = view.getBoundingClientRect().top;
  let row = firstVisible(list.children, top);
  while (row?.matches("[data-date-separator], :empty"))
    row = row.nextElementSibling as HTMLElement | null;
  if (!row) return null;
  const message = firstVisible(row.getElementsByClassName("message-row"), top);
  const element = message ?? row;
  const selector = message?.dataset["messageId"]
    ? `[data-message-id="${CSS.escape(message.dataset["messageId"])}"]`
    : `[data-group-end="${CSS.escape(row.dataset["groupEnd"]!)}"]`;
  return { element, selector, offset: element.getBoundingClientRect().top - top + view.scrollTop };
}

export function useTimelineScroll({
  hasOlder,
  loadingOlder,
  olderError,
  loadOlder,
  keepPositionAtBottom,
}: ScrollProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [reading, setReading] = useState(false);
  const anchor = useRef<ReturnType<typeof readingAnchor>>(null);
  const wasHidden = useRef(false);

  function preservePosition() {
    const view = viewport.current;
    const rows = list.current;
    if (!view || !rows) return;
    if (!view.clientHeight) {
      wasHidden.current = true;
      anchor.current = null;
      if (!following.current) {
        following.current = true;
        setReading(false);
      }
      return;
    }
    if (wasHidden.current) {
      wasHidden.current = false;
      view.scrollTop = 0;
    }
    if (following.current) {
      // The bottom is the scroll origin even when the content or viewport changes size.
      if (view.scrollTop <= -bottomThreshold) {
        following.current = false;
        setReading(true);
        anchor.current = readingAnchor(view, rows);
      }
      return;
    }
    const saved = anchor.current;
    if (!saved) return;
    // Prepending to a group can remount the visible message under a new row key.
    const element = saved.element.isConnected
      ? saved.element
      : rows.querySelector<HTMLElement>(saved.selector);
    if (element) {
      const offset =
        element.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop;
      const shift = offset - saved.offset;
      if (Math.abs(shift) >= 0.5) view.scrollTop += shift;
      saved.offset = offset;
      saved.element = element;
    } else {
      anchor.current = readingAnchor(view, rows);
    }
  }

  useLayoutEffect(preservePosition);

  useLayoutEffect(() => {
    const view = viewport.current;
    if (!view || !list.current) return;
    const resize = new ResizeObserver(preservePosition);
    resize.observe(list.current);
    resize.observe(view);
    return () => resize.disconnect();
  }, []);

  useEffect(() => {
    const view = viewport.current;
    const sentinel = top.current;
    if (!view || !sentinel || !hasOlder || loadingOlder || olderError || !loadOlder) return;
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!active || !view.clientHeight || !entries.some((entry) => entry.isIntersecting)) return;
        if (following.current && view.scrollHeight - view.clientHeight >= bottomThreshold) return;
        loadOlder();
      },
      {
        root: view,
        rootMargin: `${view.clientHeight}px 0px 0px`,
      },
    );
    observer.observe(sentinel);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [hasOlder, loadingOlder, olderError, loadOlder, reading]);

  function onScroll() {
    const view = viewport.current;
    if (!view || !list.current || !view.clientHeight) return;
    if (!following.current && view.scrollTop <= -bottomThreshold) preservePosition();
    const atBottom = !keepPositionAtBottom && view.scrollTop > -bottomThreshold;
    if (atBottom !== following.current) {
      following.current = atBottom;
      setReading(!atBottom);
    }
    anchor.current = following.current ? null : readingAnchor(view, list.current);
  }

  return { viewport, list, top, onScroll };
}
