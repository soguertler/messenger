const fallbackColors = [
  "bg-rose-200 text-rose-950",
  "bg-orange-200 text-orange-950",
  "bg-amber-200 text-amber-950",
  "bg-emerald-200 text-emerald-950",
  "bg-cyan-200 text-cyan-950",
  "bg-blue-200 text-blue-950",
  "bg-violet-200 text-violet-950",
  "bg-fuchsia-200 text-fuchsia-950",
];

export function avatarColor(id: string) {
  let hash = 0;
  for (let index = 0; index < id.length; index++) {
    hash = (Math.imul(hash, 31) + id.charCodeAt(index)) >>> 0;
  }
  return fallbackColors[hash % fallbackColors.length];
}
