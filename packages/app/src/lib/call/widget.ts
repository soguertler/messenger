import type { RoomWidget } from "@messenger/bindings/client";
import type { MatrixClient } from "@/lib/matrix";
import type { WidgetPermissions } from "@/lib/state/protocol";
import type { WidgetCapabilityReport } from "@/lib/call/widget-permissions";

const turnServers = "town.robin.msc3846.turn_servers";
const rtcMember = "org.matrix.msc4143.rtc.member";
const uploadFile = "org.matrix.msc4039.upload_file";
const downloadFile = "org.matrix.msc4039.download_file";
const receiveState = "org.matrix.msc2762.receive.state_event:";
const readEvents = "org.matrix.msc2876.read_events";
const readRelations = "org.matrix.msc3869.read_relations";
const fileLimit = 10 * 1024 * 1024;

export function widgetUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.origin === location.origin)
    throw new Error("Use an HTTPS widget URL on a different origin.");
  return url;
}

function widgetTemplate(url: URL) {
  const fields = {
    matrix_user_id: "$matrix_user_id",
    matrix_room_id: "$matrix_room_id",
    matrix_display_name: "$matrix_display_name",
    matrix_avatar_url: "$matrix_avatar_url",
    matrix_base_url: "$org.matrix.msc4039.matrix_base_url",
    matrix_device_id: "$org.matrix.msc2873.matrix_device_id",
    matrix_client_language: "$org.matrix.msc2873.client_language",
  };
  const existing = new URLSearchParams(url.hash.split("?")[1] ?? url.hash.slice(1));
  const additions = Object.entries(fields)
    .filter(([key]) => !url.searchParams.has(key) && !existing.has(key))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  if (additions) url.hash += `${url.hash.includes("?") ? "&" : "?"}${additions}`;
  return url.href;
}

export async function connectWidget(
  client: MatrixClient,
  roomId: string,
  widget: RoomWidget,
  frame: HTMLIFrameElement,
  { roomEvents, roomMessages, ...extra }: WidgetPermissions,
  signal: AbortSignal,
  onCapabilities: (report: WidgetCapabilityReport) => void,
) {
  const template = widgetTemplate(widgetUrl(widget.url));
  const expanded = widgetUrl(
    await client.roomWidgetUrl(roomId, widget, template, navigator.language),
  );
  if (expanded.origin !== new URL(widget.url).origin)
    throw new Error("Widget templates cannot change the URL origin.");
  signal.throwIfAborted();
  expanded.searchParams.set("widgetId", widget.id);
  expanded.searchParams.set("parentUrl", location.origin);

  const session = await client.startRoomWidget(roomId, widget, roomEvents, roomMessages, extra);
  if (signal.aborted) {
    session.close();
    signal.throwIfAborted();
  }
  const target = frame.contentWindow;
  const post = (message: unknown) => target?.postMessage(message, expanded.origin);
  let capabilityRequest: unknown;
  let negotiated: Omit<WidgetCapabilityReport, "additional"> | undefined;
  const runtimeRequests = new Set<string>();
  const additionalRequests = new Set<string>();
  function reportCapabilities() {
    if (!negotiated) return;
    const requested = new Set([...negotiated.requested, ...runtimeRequests]);
    onCapabilities({
      requested: [...requested],
      additional: [...additionalRequests].filter((capability) => !requested.has(capability)),
      approved: [
        ...negotiated.approved,
        ...(extra.identity && runtimeRequests.has("get_openid") ? ["get_openid"] : []),
      ],
    });
  }
  let declaredCapabilities: string[] = [];
  let approvedMedia = new Set<string>();
  let approvedState: string[] = [];
  let approvedEvents = new Set<string>();
  let transferring = false;
  let turnApproved = false;
  let relayWatch: AbortController | undefined;
  let relayTimer: ReturnType<typeof setTimeout> | undefined;
  function stopRelay() {
    relayWatch?.abort();
    relayWatch = undefined;
    clearTimeout(relayTimer);
  }
  async function watchRelay(message: Record<string, unknown>) {
    if (!turnApproved) {
      post({ ...message, response: { error: { message: "Relay permission is off." } } });
      return;
    }
    if (relayWatch) {
      post({ ...message, response: {} });
      return;
    }
    const watch = new AbortController();
    relayWatch = watch;
    async function refresh(initial: boolean) {
      try {
        const relay = await client.widgetTurnServers(roomId);
        if (watch.signal.aborted || signal.aborted) return;
        if (initial) post({ ...message, response: {} });
        post({
          api: "toWidget",
          widgetId: widget.id,
          action: "update_turn_servers",
          requestId: crypto.randomUUID(),
          data: relay,
        });
        relayTimer = setTimeout(
          () => void refresh(false),
          Math.max(1000, Math.min(3_600_000, relay.ttl * 800)),
        );
      } catch {
        if (watch.signal.aborted || signal.aborted) return;
        if (initial) {
          stopRelay();
          post({ ...message, response: { error: { message: "TURN servers are unavailable." } } });
        } else relayTimer = setTimeout(() => void refresh(false), 15000);
      }
    }
    await refresh(true);
  }
  async function transferFile(message: Record<string, unknown>, action: string) {
    const data = message["data"];
    try {
      if (transferring || !approvedMedia.has(action)) throw new Error("File transfer unavailable.");
      transferring = true;
      try {
        const response =
          action === uploadFile
            ? {
                content_uri: await client.uploadWidgetFile(
                  data && typeof data === "object" && "file" in data && data.file instanceof Blob
                    ? data.file
                    : new Blob(),
                ),
              }
            : {
                file: await client.packMedia(
                  data &&
                    typeof data === "object" &&
                    "content_uri" in data &&
                    typeof data.content_uri === "string" &&
                    data.content_uri.length <= 2048
                    ? data.content_uri
                    : "",
                  fileLimit,
                  AbortSignal.any([signal, AbortSignal.timeout(15000)]),
                ),
              };
        if (!signal.aborted) {
          const { ["data"]: _data, ...header } = message;
          post({ ...header, response });
        }
      } finally {
        transferring = false;
      }
    } catch {
      if (!signal.aborted) {
        const { ["data"]: _data, ...header } = message;
        post({ ...header, response: { error: { message: "Widget file transfer failed." } } });
      }
    }
  }
  let avatarRequests = 0;
  async function sendAvatar(message: Record<string, unknown>) {
    const data = message["data"];
    const uri =
      typeof data === "object" && data && "content_uri" in data ? data.content_uri : undefined;
    if (avatarRequests >= 4) {
      post({ ...message, response: { error: { message: "Too many pending avatar requests." } } });
      return;
    }
    avatarRequests++;
    try {
      if (roomEvents && typeof uri === "string" && uri.length <= 2048) {
        const file = await client.roomWidgetAvatar(roomId, uri);
        if (file && file.size <= 2 * 1024 * 1024) {
          if (!signal.aborted) post({ ...message, response: { file } });
          return;
        }
      }
    } catch {
      // The room member avatar may no longer be available.
    } finally {
      avatarRequests--;
    }
    if (!signal.aborted)
      post({ ...message, response: { error: { message: "Room member avatar unavailable." } } });
  }
  async function sendRelations(message: Record<string, unknown>, data: Record<string, unknown>) {
    try {
      const room = data["room_id"];
      const type = data["event_type"];
      const parent = data["event_id"];
      const from = data["from"];
      const limit = data["limit"];
      if (
        (room !== undefined && room !== roomId) ||
        data["rel_type"] !== "m.reference" ||
        (type !== "net.nordeck.whiteboard.document.snapshot" &&
          type !== "net.nordeck.whiteboard.document.chunk") ||
        !approvedEvents.has(type) ||
        typeof parent !== "string" ||
        parent.length > 1024 ||
        (from !== undefined && (typeof from !== "string" || from.length > 4096)) ||
        (data["direction"] !== undefined && data["direction"] !== "b") ||
        data["to"] !== undefined
      ) {
        throw new Error("Widget relation request is outside the granted scope.");
      }
      const response = await client.roomWidgetRelations(
        roomId,
        parent,
        type,
        from,
        typeof limit === "number" && Number.isSafeInteger(limit)
          ? Math.min(50, Math.max(1, limit))
          : 50,
      );
      if (!signal.aborted) post({ ...message, response });
    } catch (error) {
      if (!signal.aborted)
        post({
          ...message,
          response: {
            error: {
              message: error instanceof Error ? error.message : "Widget relations unavailable.",
            },
          },
        });
    }
  }
  async function sendRoomState(message: Record<string, unknown>, data: Record<string, unknown>) {
    try {
      const roomIds = data["room_ids"];
      if (
        roomIds !== undefined &&
        (!Array.isArray(roomIds) || roomIds.length !== 1 || roomIds[0] !== roomId)
      )
        throw new Error("Widgets can only read state in their own room.");
      const type = data["type"];
      const key = data["state_key"];
      if (
        typeof type !== "string" ||
        !type ||
        type.includes("#") ||
        (key !== true && typeof key !== "string")
      )
        throw new Error("Invalid widget state request.");
      const filter = receiveState + type;
      const keys = approvedState
        .filter((capability) => capability.startsWith(filter + "#"))
        .map((capability) => capability.slice(filter.length + 1));
      const allKeys = approvedState.includes(filter);
      if (key === true ? !allKeys && !keys.length : !allKeys && !keys.includes(key))
        throw new Error("Widget state access was not granted.");
      const limit = data["limit"];
      const events = await client.roomWidgetState(
        roomId,
        type,
        key === true ? (allKeys ? undefined : keys) : [key],
        typeof limit === "number" && Number.isSafeInteger(limit)
          ? Math.min(1000, Math.max(1, limit))
          : 1000,
      );
      if (!signal.aborted) post({ ...message, response: { events } });
    } catch (error) {
      if (!signal.aborted)
        post({
          ...message,
          response: {
            error: { message: error instanceof Error ? error.message : "Room state unavailable." },
          },
        });
    }
  }
  async function sendMediaHistory(message: Record<string, unknown>, type: string, limit: unknown) {
    try {
      if (roomEvents) {
        const count =
          typeof limit === "number" && Number.isInteger(limit)
            ? Math.min(250, Math.max(1, limit))
            : 250;
        const events = await client.roomWidgetMediaHistory(roomId, widget.id, type, count);
        if (!signal.aborted) post({ ...message, response: { events } });
        return;
      }
    } catch {
      // The widget can restore a local copy if the timeline is unavailable.
    }
    if (!signal.aborted)
      post({
        ...message,
        response: { error: { message: "Room widget media history unavailable." } },
      });
  }
  let delayedLeaveRequest: string | undefined;
  let delayedLeaveId: string | undefined;
  function allowDelayedLeave(message: Record<string, unknown>, data: object) {
    if (typeof message["requestId"] !== "string") return false;
    if (message["action"] === "org.matrix.msc4157.update_delayed_event") {
      return (
        !!delayedLeaveId &&
        "delay_id" in data &&
        data.delay_id === delayedLeaveId &&
        "action" in data &&
        (data.action === "restart" || data.action === "send" || data.action === "cancel")
      );
    }

    if (
      extra.rtc &&
      !delayedLeaveRequest &&
      "type" in data &&
      data.type === rtcMember &&
      "delay" in data &&
      typeof data.delay === "number" &&
      Number.isInteger(data.delay) &&
      data.delay > 0 &&
      data.delay <= 60_000 &&
      "sticky_duration_ms" in data &&
      typeof data.sticky_duration_ms === "number" &&
      data.sticky_duration_ms > 0 &&
      data.sticky_duration_ms <= 3_600_000 &&
      !("parent_delay_id" in data)
    ) {
      delayedLeaveRequest = message["requestId"];
      return true;
    }

    if (
      !roomEvents ||
      delayedLeaveRequest ||
      !("delay" in data) ||
      data.delay !== 60_000 ||
      !("type" in data) ||
      data.type !== "io.github.soguertler.poryzwatch.presence" ||
      Object.keys(data).some((key) => !["type", "delay", "content"].includes(key)) ||
      !("content" in data) ||
      typeof data.content !== "object" ||
      !data.content
    )
      return false;
    const content = data.content as Record<string, unknown>;
    if (
      content["version"] !== 1 ||
      content["widgetId"] !== widget.id ||
      content["open"] !== false ||
      typeof content["session"] !== "string" ||
      !/^[0-9a-f-]{36}$/u.test(content["session"]) ||
      Object.keys(content).some((key) => !["version", "widgetId", "session", "open"].includes(key))
    )
      return false;
    delayedLeaveRequest = message["requestId"];
    return true;
  }
  const receive = (event: MessageEvent<unknown>) => {
    if (event.source !== target || event.origin !== expanded.origin) return;
    if (
      typeof event.data !== "object" ||
      event.data === null ||
      !("widgetId" in event.data) ||
      event.data.widgetId !== widget.id
    )
      return;
    const message = event.data as Record<string, unknown>;
    if (
      message["api"] === "fromWidget" &&
      message["action"] === "org.matrix.msc2974.request_capabilities"
    ) {
      const data = message["data"];
      if (
        data &&
        typeof data === "object" &&
        "capabilities" in data &&
        Array.isArray(data.capabilities)
      ) {
        for (const capability of data.capabilities) {
          if (
            typeof capability === "string" &&
            capability.length <= 512 &&
            additionalRequests.size < 256
          )
            additionalRequests.add(capability);
        }
        reportCapabilities();
      }
    }
    if (
      typeof capabilityRequest === "string" &&
      message["api"] === "toWidget" &&
      message["action"] === "capabilities" &&
      message["requestId"] === capabilityRequest
    ) {
      const response = message["response"];
      declaredCapabilities =
        response &&
        typeof response === "object" &&
        "capabilities" in response &&
        Array.isArray(response.capabilities)
          ? response.capabilities.filter(
              (value): value is string => typeof value === "string" && value.length <= 512,
            )
          : [];
      capabilityRequest = undefined;
    }
    if (message["api"] === "fromWidget" && message["action"] === "watch_turn_servers") {
      void watchRelay(message);
      return;
    }
    if (message["api"] === "fromWidget" && message["action"] === "unwatch_turn_servers") {
      stopRelay();
      post({ ...message, response: {} });
      return;
    }
    if (message["api"] === "fromWidget" && message["action"] === "get_openid") {
      if (!runtimeRequests.has("get_openid")) {
        runtimeRequests.add("get_openid");
        reportCapabilities();
      }
      if (!extra.identity) {
        post({
          ...message,
          response: { error: { message: "Identity verification is off for this widget." } },
        });
        return;
      }
    }
    if (
      message["api"] === "fromWidget" &&
      (message["action"] === downloadFile || message["action"] === uploadFile)
    ) {
      if (message["action"] === downloadFile && !extra.media) void sendAvatar(message);
      else void transferFile(message, message["action"]);
      return;
    }
    const data = message["data"];
    if (message["api"] === "fromWidget" && message["action"] === readRelations) {
      void sendRelations(
        message,
        data && typeof data === "object" ? (data as Record<string, unknown>) : {},
      );
      return;
    }
    if (
      message["api"] === "fromWidget" &&
      message["action"] === readEvents &&
      typeof data === "object" &&
      data &&
      "state_key" in data &&
      !("since" in data)
    ) {
      void sendRoomState(message, data as Record<string, unknown>);
      return;
    }
    if (
      message["api"] === "fromWidget" &&
      (message["action"] === "org.matrix.msc4157.update_delayed_event" ||
        (message["action"] === "send_event" &&
          typeof data === "object" &&
          !!data &&
          ("delay" in data || "parent_delay_id" in data)))
    ) {
      if (typeof data !== "object" || !data || !allowDelayedLeave(message, data)) {
        post({
          ...message,
          response: { error: { message: "Delayed widget leave is unavailable." } },
        });
        return;
      }
    }
    if (
      message["api"] === "fromWidget" &&
      message["action"] === readEvents &&
      typeof data === "object" &&
      data &&
      "type" in data &&
      (data.type === "io.github.soguertler.poryzwatch.queue" ||
        data.type === "io.github.soguertler.poryzwatch.playback") &&
      !("state_key" in data) &&
      !("room_ids" in data) &&
      !("since" in data)
    ) {
      void sendMediaHistory(message, data.type, "limit" in data ? data.limit : undefined);
      return;
    }
    if (
      message["api"] === "fromWidget" &&
      message["action"] === readEvents &&
      data &&
      typeof data === "object" &&
      "limit" in data &&
      typeof data.limit === "number" &&
      Number.isSafeInteger(data.limit)
    ) {
      message["data"] = { ...data, limit: Math.min(250, Math.max(1, data.limit)) };
    }
    try {
      session.send(JSON.stringify(message));
    } catch {
      // The widget transport carries JSON only.
    }
  };
  window.addEventListener("message", receive, { signal });
  const close = () => session.close();
  signal.addEventListener("abort", close, { once: true });
  const loaded = widget.waitForLoad
    ? new Promise<void>((resolve) => {
        frame.addEventListener("load", () => resolve(), { once: true, signal });
        signal.addEventListener("abort", () => resolve(), { once: true });
      })
    : Promise.resolve();
  frame.src = expanded.href;
  try {
    await loaded;
    while (!signal.aborted) {
      const message = await session.receive();
      if (message === undefined || signal.aborted) break;
      const reply = JSON.parse(message) as Record<string, unknown>;
      if (reply["api"] === "toWidget" && reply["action"] === "capabilities")
        capabilityRequest = reply["requestId"];
      if (reply["api"] === "toWidget" && reply["action"] === "notify_capabilities") {
        const data = reply["data"];
        if (
          typeof data === "object" &&
          data &&
          "requested" in data &&
          Array.isArray(data.requested) &&
          "approved" in data &&
          Array.isArray(data.approved)
        ) {
          const requested = [...new Set([...data.requested, ...declaredCapabilities])];
          if (requested.includes(uploadFile) && extra.media && !data.approved.includes(uploadFile))
            data.approved.push(uploadFile);
          turnApproved = extra.rtc && requested.includes(turnServers);
          if (turnApproved && !data.approved.includes(turnServers)) data.approved.push(turnServers);
          if (!turnApproved) stopRelay();
          reply["data"] = { ...data, requested };
          const approved = new Set<unknown>(data.approved);
          approvedMedia = new Set(
            extra.media ? [uploadFile, downloadFile].filter((action) => approved.has(action)) : [],
          );
          approvedState = data.approved.filter(
            (capability): capability is string =>
              typeof capability === "string" && capability.startsWith(receiveState),
          );
          const readEvent = "org.matrix.msc2762.receive.event:";
          approvedEvents = new Set(
            data.approved.flatMap((capability) =>
              typeof capability === "string" && capability.startsWith(readEvent)
                ? [capability.slice(readEvent.length)]
                : [],
            ),
          );
          negotiated = {
            requested: requested.filter(
              (capability): capability is string => typeof capability === "string",
            ),
            approved: data.approved.filter(
              (capability): capability is string => typeof capability === "string",
            ),
          };
          reportCapabilities();
        }
      }
      if (reply["api"] === "fromWidget" && reply["action"] === "supported_api_versions") {
        const response = reply["response"];
        if (
          response &&
          typeof response === "object" &&
          "supported_versions" in response &&
          Array.isArray(response.supported_versions) &&
          !response.supported_versions.includes("org.matrix.msc3869")
        ) {
          response.supported_versions.push("org.matrix.msc3869");
        }
      }
      if (
        delayedLeaveRequest &&
        reply["api"] === "fromWidget" &&
        reply["action"] === "send_event" &&
        reply["requestId"] === delayedLeaveRequest &&
        "response" in reply
      ) {
        delayedLeaveRequest = undefined;
        const response = reply["response"];
        if (
          typeof response === "object" &&
          response &&
          "delay_id" in response &&
          typeof response.delay_id === "string"
        )
          delayedLeaveId = response.delay_id;
      }
      post(reply);
    }
  } finally {
    stopRelay();
    window.removeEventListener("message", receive);
    signal.removeEventListener("abort", close);
    close();
  }
}
