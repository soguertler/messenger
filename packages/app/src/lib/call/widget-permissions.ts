import type { WidgetPermissions } from "@/lib/state/protocol";

export interface WidgetCapabilityReport {
  requested: string[];
  approved: string[];
  additional: string[];
}

const rtcCapabilities = new Set([
  "town.robin.msc3846.turn_servers",
  "org.matrix.msc4515.rtc_transports",
  "org.matrix.msc4407.receive.sticky_event",
  "org.matrix.msc4407.send.sticky_event",
]);
const reservedEventPrefixes = ["m.", "org.matrix.", "im.vector.", "io.element.", "org.movim."];

function permissionFor(capability: string): keyof WidgetPermissions | undefined {
  switch (capability) {
    case "org.matrix.msc4039.upload_file":
    case "org.matrix.msc4039.download_file":
      return "media";
    case "get_openid":
      return "identity";
    case "org.matrix.msc3819.send.to_device:net.nordeck.whiteboard.connection_signaling":
    case "org.matrix.msc3819.receive.to_device:net.nordeck.whiteboard.connection_signaling":
      return "deviceMessages";
  }
  if (rtcCapabilities.has(capability)) return "rtc";
  const event =
    /^org\.matrix\.msc2762\.(receive|send)\.(state_event|event):([^#]+)(?:#(.*))?$/u.exec(
      capability,
    );
  if (!event) return;
  const [, direction, kind, type = "", key] = event;
  if (type === "m.room.message" && kind === "event") {
    if (
      key === "m.notice" ||
      (direction === "receive" && ["m.text", "m.audio", "m.image", "m.file"].includes(key ?? ""))
    )
      return "roomMessages";
    return;
  }
  if (
    (type === "org.matrix.msc4143.rtc.slot" && kind === "state_event") ||
    (type === "org.matrix.msc4143.rtc.member" && kind === "event")
  )
    return "rtc";
  if (
    kind === "state_event" &&
    ((type === "m.room.power_levels" &&
      (key === "" || (direction === "receive" && key === undefined))) ||
      (type === "m.room.create" && direction === "receive" && (key === "" || key === undefined)))
  )
    return "roomPermissions";
  if (
    kind === "state_event" &&
    direction === "receive" &&
    ["m.room.member", "m.room.name", "m.room.avatar"].includes(type)
  )
    return "roomEvents";
  if (type.includes(".") && !reservedEventPrefixes.some((prefix) => type.startsWith(prefix)))
    return "roomEvents";
  return undefined;
}

export function requestedWidgetPermissions(requested: string[]) {
  const permissions = new Set(
    requested.flatMap((capability) => {
      const permission = permissionFor(capability);
      return permission ? [permission] : [];
    }),
  );
  if (
    requested.some(
      (capability) =>
        capability === "org.matrix.msc4157.send.delayed_event" ||
        capability === "org.matrix.msc4157.update_delayed_event",
    )
  )
    permissions.add(permissions.has("rtc") ? "rtc" : "roomEvents");
  return permissions;
}
