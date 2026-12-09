import {
  soundIconKey,
  soundIconSchema,
  type MediaPack,
  type PackKind,
  type SoundIcon,
} from "@messenger/bindings/client";

export const soundBytes = 1024 * 1024;
export const soundSeconds = 15;
export const soundTopic = "moe.crafty.soundboard";
export const shortcodePattern = /^[a-zA-Z0-9_-]{1,100}$/;

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function isMxc(value: unknown): value is string {
  return typeof value === "string" && /^mxc:\/\/[^/\s?#]+\/[a-zA-Z0-9_-]+$/.test(value);
}

export function packName(pack: MediaPack) {
  const name = record(pack.content["pack"])["display_name"];
  return typeof name === "string" ? name : pack.roomName;
}

export function packAvatar(pack: MediaPack) {
  const avatar = record(pack.content["pack"])["avatar_url"];
  return isMxc(avatar) ? avatar : (pack.avatarUrl ?? "");
}

export interface PackItem {
  shortcode: string;
  url: string;
  label: string;
  icon?: SoundIcon;
  info?: Record<string, unknown>;
}

export interface OrderedMediaPack extends MediaPack {
  soundOrder?: readonly string[];
}

export type MediaPackKind = PackKind | "sticker";

function supportsUsage(usage: unknown, kind: Exclude<MediaPackKind, "sound">) {
  return (
    !Array.isArray(usage) ||
    !usage.length ||
    usage.includes(kind === "emoji" ? "emoticon" : "sticker")
  );
}

export function packSupportsImageKind(pack: MediaPack, kind: Exclude<MediaPackKind, "sound">) {
  return supportsUsage(record(pack.content["pack"])["usage"], kind);
}

export function packItems(pack: OrderedMediaPack, kind: MediaPackKind): PackItem[] {
  if (kind !== "sound" && !packSupportsImageKind(pack, kind)) return [];
  const entries = Object.entries(record(pack.content[kind === "sound" ? "sounds" : "images"]));
  if (kind === "sound" && pack.soundOrder?.length) {
    const ranks = new Map(pack.soundOrder.map((key, index) => [key, index]));
    entries.sort(([a], [b]) => (ranks.get(a) ?? Infinity) - (ranks.get(b) ?? Infinity));
  }
  return entries.flatMap(([shortcode, value]) => {
    const entry = record(value);
    const { url, body, usage } = entry;
    // Older packs can also restrict the usage of an individual image.
    if (!isMxc(url) || (kind !== "sound" && !supportsUsage(usage, kind))) return [];
    const icon = kind === "sound" ? soundIconSchema.safeParse(entry[soundIconKey]).data : undefined;
    return [
      {
        shortcode,
        url,
        label: typeof body === "string" ? body : shortcode,
        ...(icon && { icon }),
        ...(kind === "sticker" && { info: record(entry["info"]) }),
      },
    ];
  });
}

export async function openSound(file: Blob, signal: AbortSignal) {
  if (!file.size || file.size > soundBytes) throw new Error("Sounds must be 1 MiB or smaller.");
  signal.throwIfAborted();
  const audio = new Audio();
  const url = URL.createObjectURL(file);
  const close = () => {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    URL.revokeObjectURL(url);
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const listeners = new AbortController();
      const finish = (error?: Error) => {
        listeners.abort();
        if (error) reject(error);
        else resolve();
      };
      audio.addEventListener("loadedmetadata", () => finish(), { signal: listeners.signal });
      audio.addEventListener("error", () => finish(new Error("Unsupported sound file.")), {
        signal: listeners.signal,
      });
      signal.addEventListener("abort", () => finish(new Error("Sound loading cancelled.")), {
        signal: listeners.signal,
      });
      audio.preload = "metadata";
      audio.src = url;
    });
    if (!Number.isFinite(audio.duration) || audio.duration <= 0 || audio.duration > soundSeconds)
      throw new Error("Sounds must be 15 seconds or shorter.");
    return { audio, close };
  } catch (error) {
    close();
    throw error;
  }
}
