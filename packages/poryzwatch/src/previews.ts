import { useEffect, useState } from "react";
import { youtubeVideoId } from "./playback";

export interface VideoPreview {
  title: string;
  thumbnail?: string;
}

const cache = new Map<string, Promise<VideoPreview | undefined>>();

async function fetchPreview(id: string): Promise<VideoPreview | undefined> {
  const request = new URL("https://www.youtube.com/oembed");
  request.searchParams.set("url", `https://www.youtube.com/watch?v=${id}`);
  request.searchParams.set("format", "json");
  const response = await fetch(request, {
    credentials: "omit",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return;
  const data: unknown = await response.json();
  if (!data || typeof data !== "object" || !("title" in data) || typeof data.title !== "string")
    return;
  const title = data.title.trim().slice(0, 300);
  if (!title) return;
  const thumbnail = "thumbnail_url" in data ? data.thumbnail_url : undefined;
  return {
    title,
    ...(typeof thumbnail === "string" &&
      thumbnail.startsWith(`https://i.ytimg.com/vi/${id}/`) && { thumbnail }),
  };
}

export function previewFor(previews: ReadonlyMap<string, VideoPreview>, source: string) {
  const id = youtubeVideoId(new URL(source));
  return id ? previews.get(id) : undefined;
}

export function useVideoPreviews(sources: string[]) {
  const ids = [
    ...new Set(sources.map((source) => youtubeVideoId(new URL(source))).filter(Boolean)),
  ].join(",");
  const [previews, setPreviews] = useState<ReadonlyMap<string, VideoPreview>>(() => new Map());
  useEffect(() => {
    if (!ids) return;
    let active = true;
    const remaining = ids.split(",");
    async function load() {
      while (active) {
        const id = remaining.shift();
        if (!id) break;
        let request = cache.get(id);
        if (!request) {
          request = fetchPreview(id).catch(() => undefined);
          cache.set(id, request);
        }
        const preview = await request;
        if (active && preview)
          setPreviews((previous) =>
            previous.has(id) ? previous : new Map(previous).set(id, preview),
          );
      }
    }
    const workers = Math.min(4, remaining.length);
    for (let worker = 0; worker < workers; worker += 1) void load();
    return () => {
      active = false;
    };
  }, [ids]);
  return previews;
}
