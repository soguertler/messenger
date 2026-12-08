import type { LegacyBrowserState } from "@/lib/state/protocol";

const sessionKey = "messenger.matrix.session";
const selectedRoomKey = "messenger.matrix.selectedRoom";
const selectedSpaceKey = "messenger.matrix.selectedSpace";
const prefixes = [
  "messenger.matrix.deleteStore.",
  "messenger.widgetPermission.",
  "messenger.emojiRecents.",
];

export function readLegacyStorage(): LegacyBrowserState {
  return {
    pointer: localStorage.getItem(sessionKey) ?? sessionStorage.getItem(sessionKey),
    selection: {
      room: sessionStorage.getItem(selectedRoomKey) || undefined,
      space: sessionStorage.getItem(selectedSpaceKey) || undefined,
    },
    entries: Object.keys(localStorage).flatMap((key) => {
      if (!prefixes.some((prefix) => key.startsWith(prefix))) return [];
      const value = localStorage.getItem(key);
      return value === null ? [] : [[key, value]];
    }),
  };
}

export function clearLegacyStorage(legacy: LegacyBrowserState) {
  if (localStorage.getItem(sessionKey) === legacy.pointer) localStorage.removeItem(sessionKey);
  if (sessionStorage.getItem(sessionKey) === legacy.pointer) sessionStorage.removeItem(sessionKey);
  sessionStorage.removeItem(selectedRoomKey);
  sessionStorage.removeItem(selectedSpaceKey);
  for (const [key, value] of legacy.entries)
    if (localStorage.getItem(key) === value) localStorage.removeItem(key);
}
