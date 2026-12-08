import type { CallBackend } from "../pkg/messenger_bindings";

export const callMethods = [
  "delay_state",
  "delay_sticky",
  "encrypted",
  "livekit_token",
  "members",
  "openid",
  "redact_event",
  "relations",
  "room_updates",
  "rtc_transports",
  "send_room_event",
  "send_state",
  "send_sticky",
  "send_to_devices",
  "start_sticky_sync",
  "state",
  "sticky_events",
  "supports_sticky",
  "take_messages",
  "update_delay",
] as const satisfies readonly (keyof CallBackend)[];

export type CallMethod = (typeof callMethods)[number];

export type RtcBackend = Pick<CallBackend, "user_id" | "device_id"> & {
  [Method in CallMethod]: (
    ...args: Parameters<CallBackend[Method]>
  ) => Promise<Awaited<ReturnType<CallBackend[Method]>>> | ReturnType<CallBackend[Method]>;
} & { close: () => void | Promise<void> };
