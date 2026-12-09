export interface MatrixRoomTarget {
  kind: "room";
  id: string;
  via: string[];
}

export interface MatrixUserTarget {
  kind: "user";
  id: string;
}

export function matrixPermalink(id: string) {
  return "https://matrix.to/#/" + encodeURIComponent(id);
}

export type MatrixLinkTarget = MatrixRoomTarget | MatrixUserTarget;

export function matrixLinkTarget(href: string): MatrixLinkTarget | undefined {
  try {
    const url = new URL(href);
    const native = url.protocol === "matrix:";
    const route = native
      ? /^(r|room|roomid|u|user)\/([^/]+)$/.exec(url.pathname)
      : url.origin === "https://matrix.to"
        ? /^#\/([^/?]+)(?:\?(.*))?$/.exec(url.hash)
        : null;
    if (!route) return;
    const value = decodeURIComponent(native ? route[2]! : route[1]!);
    const sigil = route[1] === "roomid" ? "!" : /^(u|user)$/.test(route[1]!) ? "@" : "#";
    const id = native ? sigil + value : value;
    if (/^@[^:\s]+:[^\s]+$/.test(id)) return { kind: "user", id };
    if (!/^(?:!\S+|#\S+:\S+)$/.test(id)) return;
    const params = new URLSearchParams(native ? url.search : route[2]);
    return { kind: "room", id, via: params.getAll("via") };
  } catch {
    return;
  }
}
