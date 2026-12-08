import type { RoomWidget } from "@messenger/bindings/client";
import type { MatrixClient } from "@/lib/matrix";
import type { WidgetPermissions } from "@/lib/state/protocol";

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
  { roomEvents, roomMessages }: WidgetPermissions,
  signal: AbortSignal,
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

  const session = await client.startRoomWidget(roomId, widget, roomEvents, roomMessages);
  if (signal.aborted) {
    session.close();
    signal.throwIfAborted();
  }
  const target = frame.contentWindow;
  const post = (message: unknown) => target?.postMessage(message, expanded.origin);
  async function sendAvatar(message: Record<string, unknown>) {
    const data = message["data"];
    const uri =
      typeof data === "object" && data && "content_uri" in data ? data.content_uri : undefined;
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
    }
    if (!signal.aborted)
      post({ ...message, response: { error: { message: "Room member avatar unavailable." } } });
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
    if (!roomEvents || typeof message["requestId"] !== "string") return false;
    if (message["action"] === "org.matrix.msc4157.update_delayed_event") {
      return (
        !!delayedLeaveId &&
        "delay_id" in data &&
        data.delay_id === delayedLeaveId &&
        "action" in data &&
        (data.action === "restart" || data.action === "send")
      );
    }

    if (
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
    if (message["api"] === "fromWidget" && message["action"] === "get_openid") {
      post({
        ...message,
        response: { error: { message: "OpenID is unavailable in call widgets." } },
      });
      return;
    }
    if (
      message["api"] === "fromWidget" &&
      message["action"] === "org.matrix.msc4039.download_file"
    ) {
      void sendAvatar(message);
      return;
    }
    const data = message["data"];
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
      message["action"] === "org.matrix.msc2876.read_events" &&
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
      if (
        delayedLeaveRequest &&
        reply["api"] === "fromWidget" &&
        reply["action"] === "send_event" &&
        reply["requestId"] === delayedLeaveRequest &&
        "response" in reply
      ) {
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
    window.removeEventListener("message", receive);
    signal.removeEventListener("abort", close);
    close();
  }
}
