import { useEffect, useState } from "react";
import { Puzzle } from "lucide-react";
import type { RoomWidget } from "@messenger/bindings/client";
import { useMessengerSession } from "@/session-context";
import { widgetUrl } from "@/lib/call/widget";
import { widgetFavicon } from "@/lib/call/widget-favicon";
import { cacheWidgetIcon, readWidgetIcon, widgetIconCache } from "@/lib/call/widget-icon-cache";

export function WidgetIcon({
  widget,
  className = "size-8",
  allowFavicon = false,
}: {
  widget: RoomWidget;
  className?: string;
  allowFavicon?: boolean;
}) {
  const { client } = useMessengerSession();
  const { avatarUrl, url } = widget;
  const [icon, setIcon] = useState<HTMLCanvasElement>();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const cache = widgetIconCache(client);
    const avatarKey = avatarUrl ? `avatar:${avatarUrl}` : undefined;
    const faviconKey = `favicon:${url}`;

    async function loadAvatar(avatarUrl: string, key: string) {
      const blob = await client.widgetAvatar(avatarUrl, signal);
      if (!blob.size) return undefined;
      const src = URL.createObjectURL(blob);
      try {
        return await cacheWidgetIcon(client, key, src, signal);
      } finally {
        URL.revokeObjectURL(src);
      }
    }

    async function load() {
      const cachedAvatar = avatarKey && cache.get(avatarKey);
      const cachedFavicon = cache.get(faviconKey);
      setIcon(cachedAvatar || cachedFavicon);
      if (cachedAvatar) return;

      const [savedAvatar, savedFavicon] = await Promise.all([
        avatarKey && readWidgetIcon(client, avatarKey, signal).catch(() => undefined),
        readWidgetIcon(client, faviconKey, signal).catch(() => undefined),
      ]);
      if (signal.aborted) return;
      if (savedAvatar || savedFavicon) setIcon(savedAvatar || savedFavicon);
      if (savedAvatar) return;

      if (avatarUrl && avatarKey) {
        const avatar = await loadAvatar(avatarUrl, avatarKey).catch(() => undefined);
        if (signal.aborted) return;
        if (avatar) {
          setIcon(avatar);
          return;
        }
      }

      if (!allowFavicon || savedFavicon || signal.aborted) return;
      const page = widgetUrl(url);
      const declared = await widgetFavicon(page, signal).catch(() => undefined);
      const favicon = declared
        ? await cacheWidgetIcon(client, faviconKey, declared, signal).catch(() => undefined)
        : undefined;
      const fallback = new URL("/favicon.ico", page).href;
      const loaded =
        favicon ??
        (declared !== fallback
          ? await cacheWidgetIcon(client, faviconKey, fallback, signal).catch(() => undefined)
          : undefined);
      if (!signal.aborted) setIcon(loaded);
    }

    void load().catch(() => undefined);
    return () => controller.abort();
  }, [allowFavicon, avatarUrl, client, url]);

  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-foreground ${className}`}
    >
      {icon ? (
        <canvas
          ref={(canvas) => canvas?.getContext("2d")?.drawImage(icon, 0, 0)}
          width={icon.width}
          height={icon.height}
          className="size-full p-1"
        />
      ) : (
        <Puzzle className="size-4" />
      )}
    </span>
  );
}
