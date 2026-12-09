import type { PackItem } from "@/lib/media-packs";

export function projectDraft(draft: string, selected: ReadonlyMap<string, PackItem> | undefined) {
  const ranges = [...draft.matchAll(/:([a-zA-Z0-9_-]{1,100}):/g)];
  const parts: { text: string; emoji?: PackItem }[] = [];
  const offsets = [0];
  let end = 0;
  function textTo(stop: number) {
    if (stop === end) return;
    parts.push({ text: draft.slice(end, stop) });
    while (end < stop) offsets.push(++end);
  }
  for (const match of ranges) {
    const emoji = selected?.get(match[1]!);
    if (!emoji) continue;
    textTo(match.index);
    parts.push({ text: match[0], emoji });
    end += match[0].length;
    offsets.push(end);
  }
  textTo(draft.length);
  return {
    parts,
    offsets,
    value: parts.map((part) => (part.emoji ? "\u2003" : part.text)).join(""),
  };
}

export function editDraft(
  draft: string,
  projection: ReturnType<typeof projectDraft>,
  value: string,
  caret: number,
) {
  const previous = projection.value;
  let start = 0;
  while (start < caret && start < previous.length && previous[start] === value[start]) start++;
  let oldEnd = previous.length;
  let newEnd = value.length;
  while (
    newEnd > Math.max(caret, start) &&
    oldEnd > start &&
    previous[oldEnd - 1] === value[newEnd - 1]
  ) {
    oldEnd--;
    newEnd--;
  }
  const rawStart = projection.offsets[start]!;
  const inserted = value.slice(start, newEnd);
  return {
    value: draft.slice(0, rawStart) + inserted + draft.slice(projection.offsets[oldEnd]!),
    caret: rawStart + inserted.length,
  };
}
