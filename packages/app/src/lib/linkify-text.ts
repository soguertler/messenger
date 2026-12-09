import { find } from "linkifyjs";
import { matrixRoomTarget, roomPermalink } from "@/lib/matrix-room-link";

const roomReferencePattern =
  /(?<![\p{L}\p{N}_/#])(?:#[^\s:#<>"()[\]{},\0\p{Cs}]+|![a-z0-9_-]+):(?:\[[a-f0-9:.]+\]|[a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::\d+)?(?![\p{L}\p{N}_-])/giu;
const matrixUriPattern = /(?<![\p{L}\p{N}_:/])matrix:(?:r|room|roomid)\/[^\s<>"(),]+/giu;

export function* linkifyText(text: string) {
  const links = [
    ...find(text, { defaultProtocol: "https" }).filter(({ href }) => /^https?:\/\//i.test(href)),
    ...Array.from(text.matchAll(roomReferencePattern), ({ 0: value, index: start }) => ({
      value,
      start,
      end: start + value.length,
      href: roomPermalink(value),
    })),
    ...Array.from(text.matchAll(matrixUriPattern), ({ 0: uri, index: start }) => {
      const value = uri.replace(/[.!;]+$/, "");
      return { value, start, end: start + value.length, href: value };
    }).filter(({ href }) => matrixRoomTarget(href)),
  ].sort((a, b) => a.start - b.start);
  let offset = 0;
  for (const { start, end, value, href } of links) {
    if (start < offset) continue;
    if (start > offset) yield { value: text.slice(offset, start) };
    yield { value, href };
    offset = end;
  }
  if (offset < text.length) yield { value: text.slice(offset) };
}
