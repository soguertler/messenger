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
  const bytes = typeof size === "number" && Number.isFinite(size) && size >= 0 ? size : undefined;
  return {
    name: attachmentName(content),
    bytes,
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
