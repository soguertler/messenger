export const playbackEvent = "io.github.soguertler.poryzwatch.playback";
export const playbackRates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export interface Playback {
  version: 2;
  widgetId: string;
  source: string;
  itemId?: string;
  playing: boolean;
  position: number;
  rate?: number;
  sentAt: number;
}

export interface Snapshot extends Playback {
  eventId: string;
}

const youtubeId = /^[\w-]{11}$/u;
const youtubeHosts = ["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"];

function youtubeHost(url: URL) {
  return url.hostname.replace(/^www\./u, "");
}

export function youtubeVideoId(url: URL) {
  const host = youtubeHost(url);
  const [, route, video] = url.pathname.split("/");
  const id =
    host === "youtu.be"
      ? route
      : youtubeHosts.includes(host)
        ? route === "watch"
          ? url.searchParams.get("v")
          : route && ["embed", "shorts", "live"].includes(route)
            ? video
            : undefined
        : undefined;
  return id && youtubeId.test(id) ? id : undefined;
}

export function parseSource(value: string) {
  if (value.length > 4096) return;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return;
  }
  if (url.protocol !== "https:" || url.username || url.password) return;

  const host = youtubeHost(url);
  if ((host === "youtu.be" || youtubeHosts.includes(host)) && !youtubeVideoId(url)) return;
  return url.href.length <= 4096 ? url.href : undefined;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function readSnapshot(
  event: unknown,
  widgetId: string,
  roomId: string,
  now = Date.now(),
): Snapshot | undefined {
  if (
    !record(event) ||
    event["type"] !== playbackEvent ||
    (event["room_id"] !== undefined && event["room_id"] !== roomId) ||
    "state_key" in event ||
    typeof event["event_id"] !== "string"
  )
    return;

  const content = event["content"];
  if (!record(content) || content["widgetId"] !== widgetId || content["version"] !== 2) return;
  const { source: rawSource, playing, position, sentAt, rate } = content;
  if (
    typeof playing !== "boolean" ||
    typeof position !== "number" ||
    !Number.isFinite(position) ||
    position < 0 ||
    typeof sentAt !== "number" ||
    !Number.isSafeInteger(sentAt) ||
    sentAt < 0 ||
    sentAt > now + 60_000
  )
    return;

  const source = typeof rawSource === "string" ? parseSource(rawSource) : undefined;
  if (!source) return;
  const itemId = content["itemId"];
  return {
    version: 2,
    widgetId,
    source,
    playing,
    position,
    ...(typeof rate === "number" && playbackRates.includes(rate) && { rate }),
    sentAt,
    eventId: event["event_id"],
    ...(typeof itemId === "string" && { itemId }),
  };
}

export function latestSnapshot(current: Snapshot | undefined, incoming: Snapshot) {
  if (!current || incoming.sentAt > current.sentAt) return incoming;
  if (incoming.sentAt === current.sentAt && incoming.eventId > current.eventId) return incoming;
  return current;
}

export function playbackPosition(state: Playback, now = Date.now(), duration = Infinity) {
  const elapsed = state.playing ? Math.max(0, now - state.sentAt) / 1000 : 0;
  return Math.min(duration, state.position + elapsed * (state.rate ?? 1));
}
