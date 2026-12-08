import type {
  EventIn,
  MatrixBackendHost,
  WasmRtcCall,
  WasmRtcClient,
  WasmRtcRoom,
} from "../pkg/messenger_bindings";
import type { RtcBackend } from "./call-backend";

export async function measureCallPhase<T>(phase: string, operation: () => T | Promise<T>) {
  const name = `messenger.call.${phase}`;
  const { startTime: start } = performance.mark(`${name}.start`);
  try {
    return await operation();
  } finally {
    performance.measure(name, { start, end: performance.now() });
  }
}

function subscribe(
  refresh: (active: () => boolean) => Promise<void>,
  fail: (error: unknown) => void,
) {
  let cancelled = false;
  let timeout: ReturnType<typeof setTimeout>;
  async function tick() {
    try {
      await refresh(() => !cancelled);
    } catch (error) {
      if (!cancelled) fail(error);
      return;
    }
    if (!cancelled) timeout = setTimeout(() => void tick(), 500);
  }
  void tick();
  return {
    cancel() {
      cancelled = true;
      clearTimeout(timeout);
    },
  };
}
const slotTypes = ["m.rtc.slot", "org.matrix.msc4143.rtc.slot"];
// TODO(MSC4196): switch the room-wide slot to "room" when peers migrate.
const applicationSlot = "ROOM";
const roomSlot = `m.call#${applicationSlot}`;
const legacyLeaveSetupMs = 2000;

async function scheduleLegacyLeave(backend: RtcBackend, schedule: Promise<string>) {
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new Error("Timed out scheduling the delayed call leave."));
    }, legacyLeaveSetupMs);
  });
  try {
    return await Promise.race([
      schedule.then(async (id) => {
        if (expired) await backend.update_delay(id, false).catch(() => undefined);
        return id;
      }),
      deadline,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// TODO(MSC4195): publish "m.livekit" once peers use the canonical transport name.
function livekitTransport(value: unknown, type: "livekit" | "m.livekit") {
  if (
    typeof value !== "object" ||
    value === null ||
    !("url" in value) ||
    typeof value.url !== "string" ||
    !("type" in value) ||
    (value.type !== "livekit" && value.type !== "m.livekit")
  )
    return value;
  return { ...value, type };
}

function membershipContent(eventType: string, content: Record<string, unknown>, outgoing: boolean) {
  if (!["m.rtc.member", "org.matrix.msc4143.rtc.member"].includes(eventType)) return content;
  const transports = content["transports"];
  if (typeof transports !== "object" || transports === null) return content;
  const published = "published" in transports && transports.published;
  const supported = "can_subscribe" in transports && transports.can_subscribe;
  return {
    ...content,
    transports: {
      ...transports,
      ...(Array.isArray(published) && {
        published: published.map((value) =>
          livekitTransport(value, outgoing ? "livekit" : "m.livekit"),
        ),
      }),
      ...(outgoing &&
        Array.isArray(supported) &&
        supported.includes("m.livekit") && {
          can_subscribe: [...new Set([...supported, "livekit"])],
        }),
    },
  };
}

function readStickyEvents(json: string): EventIn[] {
  const events: EventIn[] = JSON.parse(json);
  return events.map((event) => ({
    ...event,
    content: membershipContent(event.event_type, event.content, false),
  }));
}

async function snapshot(backend: RtcBackend, types: string[], sync?: Promise<unknown>) {
  const [encrypted, members, state] = await Promise.all([
    backend.encrypted(),
    backend.members(),
    Promise.resolve(sync).then(() =>
      Promise.all(types.map(async (type) => [type, await backend.state(type)] as const)),
    ),
  ]);
  return { encrypted, members, state: new Map(state) };
}

function host(
  backend: RtcBackend,
  initial: Awaited<ReturnType<typeof snapshot>> & { sticky: string },
  fail: (error: unknown) => void,
  keysReady: Promise<boolean>,
  format: "msc" | "room_state",
) {
  return {
    ownUserId: () => backend.user_id(),
    ownDeviceId: () => backend.device_id(),
    sendStateEvent: (_id, type, key, body) => backend.send_state(type, key, JSON.stringify(body)),
    sendToDeviceMessage: async (recipients, type, body) =>
      JSON.parse(
        await backend.send_to_devices(JSON.stringify(recipients), type, JSON.stringify(body)),
      ),
    getOpenIdToken: async () =>
      JSON.parse(await measureCallPhase("openid", () => backend.openid())),
    subscribeRoom: (_id, subjects, sink) => {
      let previous: Awaited<ReturnType<typeof snapshot>> = initial;
      let sticky = initial.sticky;
      sink.onEncryption(initial.encrypted);
      for (const type of subjects.state_event_types)
        sink.onStateEvents(type, JSON.parse(initial.state.get(type) ?? "[]"));
      sink.onJoinedMembers(JSON.parse(initial.members));
      sink.onStickyEvents(readStickyEvents(sticky));
      return subscribe(async (active) => {
        const live = await backend.sticky_events();
        if (!active()) return;
        if (live !== sticky) {
          sticky = live;
          sink.onStickyEvents(readStickyEvents(live));
        }
        const updates = await backend.room_updates();
        if (!active() || updates === undefined) return;
        const timeline = (JSON.parse(updates) as (EventIn & { redacts?: string })[]).filter(
          (event) => subjects.timeline_event_types.includes(event.event_type),
        );
        for (const event of timeline) {
          const target = event.content["redacts"] ?? event.redacts;
          if (event.event_type === "m.room.redaction" && typeof target === "string")
            sink.onRedaction(target);
        }
        if (timeline.length) sink.onTimelineEvents(timeline);
        const next = await snapshot(backend, subjects.state_event_types);
        if (!active()) return;
        if (next.encrypted !== initial.encrypted)
          throw new Error("Room encryption changed. Rejoin the call.");
        for (const [type, events] of next.state)
          if (events !== previous.state.get(type)) sink.onStateEvents(type, JSON.parse(events));
        if (next.members !== previous.members) sink.onJoinedMembers(JSON.parse(next.members));
        previous = next;
      }, fail);
    },
    subscribeToDevice: (types, sink) =>
      subscribe(async (active) => {
        // The SDK starts its subscription before the call can accept media keys.
        if (!(await keysReady) || !active()) return;
        const messages = await backend.take_messages();
        if (active())
          for (const event of JSON.parse(messages))
            if (types.includes(event.event_type)) sink.onToDeviceMessage(event);
      }, fail),
    rtcTransports: async () =>
      (
        JSON.parse(
          await measureCallPhase("discover-transport", () => backend.rtc_transports()),
        ) as unknown[]
      ).map((value) => livekitTransport(value, format === "msc" ? "m.livekit" : "livekit")),
    relations: async (_id, eventId, rel, type) =>
      JSON.parse(await backend.relations(eventId, rel, type)),
    sendStickyEvent: (_id, type, body, duration) =>
      measureCallPhase("publish-sticky", () =>
        backend.send_sticky(type, JSON.stringify(membershipContent(type, body, true)), duration),
      ),
    sendDelayedStateEvent: (_id, type, key, body, delay) =>
      measureCallPhase("schedule-leave", () =>
        scheduleLegacyLeave(backend, backend.delay_state(type, key, JSON.stringify(body), delay)),
      ),
    sendDelayedStickyEvent: (_id, type, body, duration, delay) =>
      measureCallPhase("schedule-leave", () =>
        backend.delay_sticky(
          type,
          JSON.stringify(membershipContent(type, body, true)),
          duration,
          delay,
        ),
      ),
    restartDelayedEvent: (_id, id) => backend.update_delay(id, true),
    cancelDelayedEvent: (_id, id) => backend.update_delay(id, false),
    sendRoomEvent: (_id, type, body) => backend.send_room_event(type, JSON.stringify(body)),
    redactEvent: (_id, eventId, reason) => backend.redact_event(eventId, reason),
    getLivekitToken: async (request) =>
      JSON.parse(
        await measureCallPhase("homeserver-token", () =>
          backend.livekit_token(JSON.stringify(request)),
        ),
      ),
  } satisfies MatrixBackendHost;
}

export async function joinRoomCall(
  backend: RtcBackend,
  roomId: string,
  service: string | undefined,
  signal: AbortSignal,
  fail: (error: unknown) => void,
  createRtc: (host: MatrixBackendHost) => WasmRtcClient,
  closeBackend = () => backend.close(),
) {
  let rtc: WasmRtcClient | undefined;
  let room: WasmRtcRoom | undefined;
  let call: WasmRtcCall | undefined;
  let resolveKeysReady!: (ready: boolean) => void;
  const keysReady = new Promise<boolean>((resolve) => {
    resolveKeysReady = resolve;
  });
  async function leave() {
    try {
      await call?.leave(undefined);
    } finally {
      try {
        await room?.close();
      } finally {
        call?.free();
        room?.free();
        rtc?.free();
        await closeBackend();
      }
    }
  }
  try {
    signal.throwIfAborted();
    const format: "msc" | "room_state" = (await measureCallPhase("capabilities", () =>
      backend.supports_sticky(),
    ))
      ? "msc"
      : "room_state";
    const sync =
      format === "msc"
        ? measureCallPhase("sticky-sync", () => backend.start_sticky_sync())
        : undefined;
    const [initial, sticky] = await Promise.all([
      measureCallPhase("room-snapshot", () =>
        snapshot(backend, format === "msc" ? slotTypes : ["org.matrix.msc3401.call.member"], sync),
      ),
      Promise.resolve(sync).then(() => backend.sticky_events()),
    ]);
    signal.throwIfAborted();
    rtc = createRtc(host(backend, { ...initial, sticky }, fail, keysReady, format));
    room = await rtc.room(roomId, { format });
    if (
      format === "msc" &&
      !Array.from(initial.state.values()).some((json) =>
        (JSON.parse(json) as EventIn[]).some(
          (event) => event.state_key === roomSlot && event.content["status"] === "open",
        ),
      )
    ) {
      const target = room;
      await measureCallPhase("open-slot", async () => {
        await target.openSlot(
          roomSlot,
          "m.call",
          initial.encrypted ? { type: "m.per_member" } : undefined,
        );
        const deadline = Date.now() + 30000;
        while (
          !(JSON.parse(await target.debugSnapshot()).known_slots as string[]).includes(roomSlot)
        ) {
          signal.throwIfAborted();
          if (Date.now() >= deadline) throw new Error("Timed out waiting for the room call slot.");
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      });
    }
    signal.throwIfAborted();
    const target = room;
    call = await measureCallPhase("matrix-membership", () =>
      target.joinCall({
        ...(format === "msc" && { application_slot_id: applicationSlot }),
        encryption_config: { require_confirmed_sender: false },
        transport:
          format === "room_state" && service
            ? { kind: "publish", livekit_service_url: service }
            : { kind: "advertised" },
      }),
    );
    signal.throwIfAborted();
    resolveKeysReady(true);
    return { call, format, encrypted: initial.encrypted, leave } as const;
  } catch (error) {
    resolveKeysReady(false);
    await leave().catch((cleanupError: unknown) =>
      console.warn("Call cleanup failed", cleanupError),
    );
    throw error;
  }
}
