import {
  type MatrixClient as BindingsClient,
  type PackKind,
  callMethods,
  joinRemoteRoomCall,
  type RtcBackend,
  type TimelineEvent,
} from "@messenger/bindings/client";
import type { OrderedMediaPack } from "@/lib/media-packs";
import {
  actions,
  reads,
  type PreferenceValue,
  type CachedMessageMatch,
  type Request,
  type Response,
  type RoomSnapshot,
  type Selection,
  type WidgetPermissions,
  type WorkerRestoreStage,
} from "./protocol";

const emptyRooms: RoomSnapshot = { joinedRooms: [], invites: [], synced: false, error: "" };

class WorkerConnection {
  private readonly worker = new Worker(new URL("./state.worker.ts", import.meta.url), {
    type: "module",
  });
  private id = 0;
  private closed = false;
  private readonly pending = new Map<
    number,
    {
      resolve: (value: unknown) => void;
      reject: (error: Error) => void;
      onProgress: ((stage: WorkerRestoreStage) => void) | undefined;
    }
  >();
  private readonly listeners = new Set<() => void>();
  private rooms = emptyRooms;
  private readonly pendingNotifications = new Set<string>();
  private readonly notificationListeners = new Set<(rooms: string[]) => void>();

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<Response>) => {
      if ("rooms" in data) {
        this.rooms = data.rooms;
        for (const listener of this.listeners) listener();
        return;
      }
      if ("notifications" in data) {
        if (!this.notificationListeners.size) {
          for (const id of data.notifications) {
            if (this.pendingNotifications.size >= 100) break;
            this.pendingNotifications.add(id);
          }
        }
        for (const listener of this.notificationListeners) listener(data.notifications);
        return;
      }
      const pending = this.pending.get(data.id);
      if (!pending) return;
      if ("progress" in data) {
        pending.onProgress?.(data.progress);
        return;
      }
      this.pending.delete(data.id);
      if ("error" in data)
        pending.reject(
          Object.assign(new Error(data.error), {
            errcode: data.errcode,
            httpStatus: data.httpStatus,
          }),
        );
      else pending.resolve(data.value);
    };
    this.worker.onerror = (event) => this.close(event.message || "Messenger worker failed.");
    this.worker.onmessageerror = () =>
      this.close("Messenger worker returned an unreadable message.");
  }

  getRooms = () => this.rooms;

  subscribeRooms = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  subscribeNotifications = (listener: (rooms: string[]) => void) => {
    this.notificationListeners.add(listener);
    if (this.pendingNotifications.size) {
      const queued = [...this.pendingNotifications];
      this.pendingNotifications.clear();
      listener(queued);
    }
    return () => this.notificationListeners.delete(listener);
  };

  close(message = "Messenger worker disconnected.") {
    if (this.closed) return;
    this.closed = true;
    this.worker.terminate();
    for (const pending of this.pending.values()) pending.reject(new Error(message));
    this.pending.clear();
    this.rooms = { ...this.rooms, error: message };
    for (const listener of this.listeners) listener();
  }

  async request<T>(
    request: Request,
    transfer: Transferable[] = [],
    signal?: AbortSignal,
    onProgress?: (stage: WorkerRestoreStage) => void,
  ): Promise<T> {
    signal?.throwIfAborted();
    if (this.closed) throw new Error("Messenger worker disconnected.");
    const id = ++this.id;
    const abort = () => {
      this.pending.get(id)?.reject(new Error("Operation cancelled."));
      this.pending.delete(id);
      if (!this.closed)
        this.worker.postMessage({ id: 0, request: { type: "cancel", request: id } });
    };
    signal?.addEventListener("abort", abort, { once: true });
    try {
      return await new Promise<T>((resolve, reject) => {
        this.pending.set(id, { resolve: (value) => resolve(value as T), reject, onProgress });
        this.worker.postMessage({ id, request }, transfer);
      });
    } finally {
      signal?.removeEventListener("abort", abort);
      this.pending.delete(id);
    }
  }
}

type RemoteMethod = (typeof actions)[number] | (typeof reads)[number];
type RemoteMethods = {
  [Method in RemoteMethod]: (
    ...args: Parameters<BindingsClient[Method]>
  ) => Promise<
    Method extends "mediaPacks" ? OrderedMediaPack[] : Awaited<ReturnType<BindingsClient[Method]>>
  >;
};

class SessionClient {
  #verified: boolean;

  constructor(
    private readonly connection: WorkerConnection,
    readonly store: string,
    readonly userId: string,
    verified: boolean,
  ) {
    this.#verified = verified;
  }

  get verified() {
    return this.#verified;
  }

  async verifyWithRecoveryKey(key: string) {
    await this.connection.request<void>({ type: "recover", key });
    this.#verified = true;
  }

  close() {
    this.connection.close();
  }

  logout() {
    return this.connection.request<void>({ type: "logout" });
  }

  endSession() {
    return this.connection.request<void>({ type: "endSession" });
  }

  emojiRecents(record?: string) {
    return this.connection.request<string[]>({
      type: "emojiRecents",
      ...(record !== undefined && { record }),
    });
  }

  widgetPermission(room: string, widget: string, url: string, allowed?: WidgetPermissions) {
    return this.connection.request<WidgetPermissions | undefined>({
      type: "widgetPermission",
      room,
      widget,
      url,
      ...(allowed !== undefined && { allowed }),
    });
  }

  uploadWidgetFile(file: Blob) {
    return this.connection.request<string>({ type: "uploadWidgetFile", file });
  }

  getRooms = () => this.connection.getRooms();
  subscribeRooms = (listener: () => void) => this.connection.subscribeRooms(listener);
  subscribeNotifications = (listener: (rooms: string[]) => void) =>
    this.connection.subscribeNotifications(listener);

  selection(value?: Selection) {
    return this.connection.request<Selection | undefined>({
      type: "selection",
      ...(value && { value }),
    });
  }

  setMediaPackOrder(room: string, kind: PackKind, keys: string[]) {
    return this.connection.request<void>({ type: "setMediaPackOrder", room, kind, keys });
  }

  setSoundOrder(room: string, pack: string, keys: string[]) {
    return this.connection.request<void>({ type: "setSoundOrder", room, pack, keys });
  }

  searchHomeserverMessages(query: string, signal?: AbortSignal) {
    return this.connection.request<Awaited<ReturnType<BindingsClient["searchRoomMessages"]>>>(
      { type: "call", method: "searchRoomMessages", args: [query] },
      [],
      signal,
    );
  }

  messageContext(room: string, event: string) {
    return this.connection.request<Awaited<ReturnType<BindingsClient["messageContext"]>>>({
      type: "messageContext",
      room,
      event,
    });
  }

  searchMessages(query: string, signal?: AbortSignal) {
    return this.connection.request<CachedMessageMatch[]>(
      { type: "searchMessages", query },
      [],
      signal,
    );
  }

  cachedHistory(room: string) {
    return this.connection.request<Awaited<ReturnType<BindingsClient["cachedHistory"]>>>({
      type: "cachedHistory",
      room,
    });
  }

  markRead(room: string, event: string) {
    return this.connection.request<void>({ type: "markRead", room, event });
  }

  async *timelineUpdates(room: string, signal: AbortSignal, onReceiptsChanged?: () => void) {
    if (signal.aborted) return;
    const { port1, port2 } = new MessageChannel();
    const stream = new ReadableStream<TimelineEvent[] | null>({
      start(controller) {
        port1.onmessage = ({
          data,
        }: MessageEvent<{
          batch?: TimelineEvent[] | null;
          error?: string;
          done?: boolean;
          receiptsChanged?: boolean;
        }>) => {
          if (data.error !== undefined) controller.error(new Error(data.error));
          else if (data.done) controller.close();
          else if (data.receiptsChanged) onReceiptsChanged?.();
          else controller.enqueue(data.batch ?? null);
        };
        port1.onmessageerror = () => controller.error(new Error("Could not read the timeline."));
      },
    });
    const reader = stream.getReader();
    const stop = () => {
      port1.onmessage = null;
      port1.onmessageerror = null;
      port1.postMessage(null);
      port1.close();
      void reader.cancel().catch(() => undefined);
    };
    signal.addEventListener("abort", stop, { once: true });
    try {
      await this.connection.request({ type: "timeline", room, port: port2 }, [port2], signal);
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done) return;
        yield value;
      }
    } finally {
      signal.removeEventListener("abort", stop);
      if (!signal.aborted) stop();
      reader.releaseLock();
    }
  }

  async startRoomWidget(...args: Parameters<BindingsClient["startRoomWidget"]>) {
    const { port1, port2 } = new MessageChannel();
    const reader = new ReadableStream<string>({
      start(controller) {
        port1.onmessage = ({ data }: MessageEvent<string | undefined>) => {
          if (data === undefined) controller.close();
          else controller.enqueue(data);
        };
      },
    }).getReader();
    function close() {
      port1.postMessage(null);
      port1.close();
      void reader.cancel().catch(() => undefined);
    }
    try {
      await this.connection.request({ type: "widget", args, port: port2 }, [port2]);
      return {
        send: (message: string) => port1.postMessage(message),
        receive: async () => (await reader.read()).value,
        close,
      };
    } catch (error) {
      close();
      throw error;
    }
  }

  async joinRoomCall(...args: Parameters<BindingsClient["joinRoomCall"]>) {
    const [room, , signal] = args;
    signal.throwIfAborted();
    const handle = crypto.randomUUID();
    const identity = await this.connection.request<{ userId: string; deviceId: string }>({
      type: "openCall",
      room,
      handle,
    });
    const methods = Object.fromEntries(
      callMethods.map((method) => [
        method,
        (...args: unknown[]) =>
          this.connection.request({ type: "callBackend", handle, method, args }),
      ]),
    ) as Pick<RtcBackend, (typeof callMethods)[number]>;
    return joinRemoteRoomCall(
      {
        ...methods,
        user_id: () => identity.userId,
        device_id: () => identity.deviceId,
        close: () => this.connection.request<void>({ type: "closeCall", handle }),
      },
      ...args,
    );
  }

  dispatch(method: RemoteMethod, args: unknown[]) {
    let signal: AbortSignal | undefined;
    if (method === "packMedia" || method === "widgetAvatar") {
      const index = method === "packMedia" ? 2 : 1;
      signal = args[index] as AbortSignal | undefined;
      args[index] = undefined;
    }
    if (method === "attachmentPreview") {
      const { signal: active, ...options } = args[1] as Parameters<
        BindingsClient["attachmentPreview"]
      >[1];
      signal = active;
      args[1] = options;
    }
    return this.connection.request({ type: "call", method, args }, [], signal);
  }
}

export type MatrixClient = SessionClient & RemoteMethods;

export async function connect(
  request: Extract<Request, { type: "login" | "restore" }>,
  onProgress?: (stage: WorkerRestoreStage) => void,
  signal?: AbortSignal,
): Promise<MatrixClient | null> {
  const connection = new WorkerConnection();
  try {
    const identity = await connection.request<{
      userId: string;
      verified: boolean;
      store: string;
    } | null>(request, [], signal, onProgress);
    if (!identity) {
      void connection
        .request({ type: "purgePending" })
        .catch(() => undefined)
        .finally(() => connection.close());
      return null;
    }
    if (request.type === "restore")
      void connection.request({ type: "purgePending" }).catch(() => undefined);
    const client = new SessionClient(
      connection,
      identity.store,
      identity.userId,
      identity.verified,
    );
    const methods = Object.fromEntries(
      [...reads, ...actions].map((method) => [
        method,
        (...args: unknown[]) => client.dispatch(method, args),
      ]),
    ) as RemoteMethods;
    return Object.assign(client, methods);
  } catch (error) {
    connection.close();
    throw error;
  }
}

let preferences: WorkerConnection | undefined;

export function purgeSession(account: string) {
  preferences ??= new WorkerConnection();
  return preferences.request<void>({ type: "delete", account });
}

export function readMessengerPreference(key: string) {
  preferences ??= new WorkerConnection();
  return preferences.request<PreferenceValue | undefined>({ type: "preference", key });
}

export function writeMessengerPreference(key: string, value: PreferenceValue) {
  preferences ??= new WorkerConnection();
  return preferences.request<void>({ type: "preference", key, value });
}
