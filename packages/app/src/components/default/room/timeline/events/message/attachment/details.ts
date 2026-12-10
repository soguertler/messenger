import prettyBytes from "pretty-bytes";
import { mediaSource } from "@messenger/bindings/client";
import type { TimelineEvent } from "@/lib/types";

export type PreviewKind = "image" | "video" | "audio" | "text" | "file";

function previewKind(msgtype: unknown, mime: string): PreviewKind {
  if (msgtype === "m.image" || mime.startsWith("image/")) return "image";
  if (msgtype === "m.video" || mime.startsWith("video/")) return "video";
  if (msgtype === "m.audio" || mime.startsWith("audio/")) return "audio";
  return mime.startsWith("text/") ? "text" : "file";
}

export function attachmentName({ filename, body }: TimelineEvent["content"]) {
  if (typeof filename === "string") return filename;
  return typeof body === "string" ? body : "Attachment";
}

export function attachmentDetails(content: TimelineEvent["content"]) {
  const { info, msgtype, url, file, filename, body } = content;
  const metadata: Record<string, unknown> =
    info && typeof info === "object" ? (info as Record<string, unknown>) : {};
  const { size, mimetype, thumbnail_url, thumbnail_file } = metadata;
  const thumbnailInfo = metadata["thumbnail_info"];
  const thumbnailMetadata =
    thumbnailInfo && typeof thumbnailInfo === "object"
      ? (thumbnailInfo as Record<string, unknown>)
      : {};
  const dimensions = mediaDimensions(metadata) ?? mediaDimensions(thumbnailMetadata);
  const bytes = typeof size === "number" && Number.isFinite(size) && size >= 0 ? size : undefined;
  return {
    name: attachmentName(content),
    bytes,
    dimensions,
    size:
      bytes === undefined
        ? undefined
        : prettyBytes(bytes, { locale: true, maximumFractionDigits: 1 }),
    kind: previewKind(msgtype, typeof mimetype === "string" ? mimetype.toLowerCase() : ""),
    original: mediaSource(url, file),
    thumbnail: mediaSource(thumbnail_url, thumbnail_file),
    hasCaption: typeof filename === "string" && body !== filename,
  };
}

function mediaDimensions({ w, h }: Record<string, unknown>) {
  if (
    typeof w === "number" &&
    Number.isInteger(w) &&
    w > 0 &&
    w <= 32768 &&
    typeof h === "number" &&
    Number.isInteger(h) &&
    h > 0 &&
    h <= 32768
  )
    return { width: w, height: h };
  return undefined;
}
