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

export function packItems(
  pack: OrderedMediaPack,
  kind: PackKind | "sticker" | "image",
): PackItem[] {
  const entries = Object.entries(record(pack.content[kind === "sound" ? "sounds" : "images"]));
  if (kind === "sound" && pack.soundOrder?.length) {
    const ranks = new Map(pack.soundOrder.map((key, index) => [key, index]));
    entries.sort(([a], [b]) => (ranks.get(a) ?? Infinity) - (ranks.get(b) ?? Infinity));
  }
  return entries.flatMap(([shortcode, value]) => {
    const entry = record(value);
    const { url, body, usage } = entry;
    const uses =
      Array.isArray(usage) && usage.length ? usage : record(pack.content["pack"])["usage"];
    const wanted = kind === "sticker" ? "sticker" : "emoticon";
    if (
      !isMxc(url) ||
      ((kind === "emoji" || kind === "sticker") &&
        Array.isArray(uses) &&
        uses.length > 0 &&
        !uses.includes(wanted))
    )
      return [];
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

export async function decodeSound(context: BaseAudioContext, file: Blob) {
  if (file.size > soundBytes) throw new Error("Sounds must be 1 MiB or smaller.");
  const buffer = await context.decodeAudioData(await file.arrayBuffer());
  if (buffer.duration > soundSeconds) throw new Error("Sounds must be 15 seconds or shorter.");
  return buffer;
}
