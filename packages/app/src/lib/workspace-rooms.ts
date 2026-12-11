import type { Room } from "@/lib/types";

const roomNames = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export function isFavourite(room: Room) {
  return !!room.tags?.["m.favourite"];
}

function tagPosition(room: Room) {
  const favourite = room.tags?.["m.favourite"];
  const lowPriority = room.tags?.["m.lowpriority"];
  const order = (favourite ?? lowPriority)?.order;
  return {
    priority: favourite ? 0 : lowPriority ? 2 : 1,
    order: order != null && order >= 0 && order <= 1 ? order : 2,
  };
}

function compareRooms(left: Room, right: Room) {
  const a = tagPosition(left);
  const b = tagPosition(right);
  return (
    Number(right.isDirect) - Number(left.isDirect) ||
    a.priority - b.priority ||
    a.order - b.order ||
    (left.isDirect ? (right.lastActivity ?? -1) - (left.lastActivity ?? -1) : 0) ||
    roomNames.compare(left.name, right.name) ||
    (left.id < right.id ? -1 : Number(left.id > right.id))
  );
}

export function workspaceRooms(joinedRooms: readonly Room[], spaceId: string) {
  const byId = new Map(joinedRooms.map((room) => [room.id, room]));
  const spaces = joinedRooms
    .filter((room) => room.isSpace && latestJoinedId(room.id) === room.id)
    .sort((a, b) => roomNames.compare(a.name, b.name) || a.id.localeCompare(b.id));
  const space = spaces.find((room) => room.id === spaceId);

  function latestJoinedId(id: string) {
    let current = id;
    const seen = new Set<string>();
    while (true) {
      const next = byId.get(current)?.replacementRoomId;
      if (!next || !byId.has(next)) return current;
      if (seen.has(next)) return id;
      seen.add(current);
      current = next;
    }
  }

  const nestedIds = new Set(
    spaces.flatMap((parent) => parent.children.filter((id) => id !== parent.id)),
  );
  const parentsByChild = new Map<string, string[]>();
  for (const parent of spaces) {
    for (const id of parent.children) {
      const childId = byId.get(id)?.isSpace ? id : latestJoinedId(id);
      const parents = parentsByChild.get(childId);
      if (parents) parents.push(parent.id);
      else parentsByChild.set(childId, [parent.id]);
    }
  }
  const activeVideoSpaces = new Set<string>();
  const activeRooms = joinedRooms
    .filter((room) => room.isVideo && room.callMembers?.length)
    .map((room) => room.id);
  for (const id of activeRooms) {
    for (const parent of parentsByChild.get(id) ?? []) {
      if (activeVideoSpaces.has(parent)) continue;
      activeVideoSpaces.add(parent);
      activeRooms.push(parent);
    }
  }
  const unreadSpaces = new Map<string, { hasUnread: boolean; unreadMentions: number }>();
  for (const room of joinedRooms) {
    const mentions = room.unreadMentions ?? 0;
    if (room.isSpace || (!room.hasUnread && !mentions) || latestJoinedId(room.id) !== room.id)
      continue;
    const visited = new Set<string>([room.id]);
    const queue = [room.id];
    for (const child of queue) {
      for (const parent of parentsByChild.get(child) ?? []) {
        if (visited.has(parent)) continue;
        visited.add(parent);
        queue.push(parent);
        const previous = unreadSpaces.get(parent);
        unreadSpaces.set(parent, {
          hasUnread: true,
          unreadMentions: (previous?.unreadMentions ?? 0) + mentions,
        });
      }
    }
  }
  const roots = spaces.filter((space) => !nestedIds.has(space.id));
  const path = new Map<string, Room>();
  const queue = [...roots];
  for (const root of roots) path.set(root.id, root);
  for (const parent of queue) {
    if (path.has(spaceId)) break;
    for (const childId of parent.children) {
      const child = byId.get(childId);
      if (!child?.isSpace || latestJoinedId(child.id) !== child.id || path.has(child.id)) continue;
      path.set(child.id, path.get(parent.id)!);
      queue.push(child);
    }
  }
  const childIds = new Set(
    (space ? space.children : spaces.flatMap((parent) => parent.children)).map((id) =>
      byId.get(id)?.isSpace ? id : latestJoinedId(id),
    ),
  );
  const children = Array.from(childIds, (id) => byId.get(id)).filter(
    (child): child is Room => !!child && child.id !== space?.id,
  );
  const subspaces = space
    ? children.filter((child) => child.isSpace && latestJoinedId(child.id) === child.id)
    : [];
  const memberDms = new Set(space?.memberDmIds);
  const rooms = space
    ? [
        ...joinedRooms
          .filter(
            (room) =>
              room.isDirect &&
              !room.isSpace &&
              latestJoinedId(room.id) === room.id &&
              (memberDms.has(room.id) || childIds.has(room.id)),
          )
          .sort(compareRooms),
        ...children.filter((child) => !child.isSpace && !child.isDirect),
      ]
    : joinedRooms
        .filter(
          (room) =>
            !room.isSpace &&
            (!childIds.has(room.id) || isFavourite(room)) &&
            latestJoinedId(room.id) === room.id,
        )
        .sort(compareRooms);
  function resolveSelection(id: string) {
    const latest = latestJoinedId(id);
    return rooms.some((room) => room.id === latest) ? latest : (rooms[0]?.id ?? "");
  }
  return {
    rooms,
    spaces: [...spaces.filter(isFavourite), ...roots.filter((space) => !isFavourite(space))],
    activeVideoSpaces,
    unreadSpaces,
    root: path.get(spaceId),
    space,
    subspaces,
    resolveSelection,
  };
}
