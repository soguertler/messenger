export interface MatrixRoomTarget {
  id: string;
  via: string[];
}

export function roomPermalink(room: string) {
  return "https://matrix.to/#/" + encodeURIComponent(room);
}

export function matrixRoomTargetFromClick(target: EventTarget | null) {
  if (!(target instanceof Element)) return;
  const anchor = target.closest<HTMLAnchorElement>("a[href]:not([download])");
  return anchor ? matrixRoomTarget(anchor.href) : undefined;
}

export function matrixRoomTarget(href: string): MatrixRoomTarget | undefined {
  try {
    const url = new URL(href);
    const native = url.protocol === "matrix:";
    const route = native
      ? /^(r|room|roomid)\/([^/]+)$/.exec(url.pathname)
      : url.origin === "https://matrix.to"
        ? /^#\/([^/?]+)(?:\?(.*))?$/.exec(url.hash)
        : null;
    if (!route) return;
    const value = decodeURIComponent(native ? route[2]! : route[1]!);
    const id = native ? (route[1] === "roomid" ? "!" : "#") + value : value;
    if (!/^(?:!\S+|#\S+:\S+)$/.test(id)) return;
    const params = new URLSearchParams(native ? url.search : route[2]);
    return { id, via: params.getAll("via") };
  } catch {
    return;
  }
}
