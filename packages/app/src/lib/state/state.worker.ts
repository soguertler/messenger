import { callMethods, MatrixClient, type HistoryPage } from "@messenger/bindings/client";
import {
  appendHistory,
  readHistory,
  readCachedMessageContext,
  readOlderHistory,
  readRooms,
  saveHistory,
  searchCachedMessages,
  saveOlderHistory,
  saveRooms,
} from "./cache";
import { readState, requireSession, withDatabase, writeState } from "./database";
import { enqueue, resumeActions } from "./outbox";
import { createMediaCache } from "./media-cache";
import {
  actions,
  emojiRecentsKey,
  widgetPermissionKey,
  reads,
  type Action,
  type Request,
  type Response,
  type RoomSnapshot,
} from "./protocol";

import {
  endSession,
  purgePending,
  purgeSession,
  registerSession,
  resolveSession,
} from "./sessions";

let active: MatrixClient | undefined;
let wakeSync: (() => void) | undefined;
const callBackends = new Map<
  string,
  { backend: ReturnType<MatrixClient["openCallBackend"]>; pending: Set<Promise<unknown>> }
>();
const controllers = new Map<number, AbortController>();
const mediaCaches = new WeakMap<MatrixClient, ReturnType<typeof createMediaCache>>();
const historyRequests = new WeakMap<MatrixClient, Map<string, Promise<HistoryPage>>>();

async function olderHistory(client: MatrixClient, room: string, cursor: string) {
  const key = JSON.stringify([room, cursor]);
  const requests = historyRequests.get(client) ?? new Map<string, Promise<HistoryPage>>();
  historyRequests.set(client, requests);
  const pending = requests.get(key);
  if (pending) return pending;
  const request = (async () => {
    const cached = await readOlderHistory(client.store, room, cursor).catch(() => undefined);
    if (cached) return cached;
    const next = await client.historyPage(room, cursor);
    await saveOlderHistory(client.store, room, cursor, next).catch(() => undefined);
    return next;
  })().finally(() => requests.delete(key));
  requests.set(key, request);
  return request;
}

function report(message: Response) {
  self.postMessage(message);
}

function failure(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function start(client: MatrixClient, server: string, activate = false) {
  const session = { server, store: client.store, session: client.session() };
  await registerSession(session, activate);
  active = client;
  const previous = await readRooms(client.store);
  let snapshot: RoomSnapshot = {
    joinedRooms: previous?.joinedRooms ?? (await client.cachedRooms().catch(() => [])),
    invites: previous?.invites ?? [],
    synced: false,
    error: "",
  };
  let saved = previous && {
    revision: previous.revision,
    rooms: JSON.stringify(previous.joinedRooms),
    invites: JSON.stringify(previous.invites),
  };
  let recoveryError = "";
  let published = "";
  let videoMembers: Record<string, string[]> | undefined;
  let videoRefreshActive = false;
  function refreshVideoRooms() {
    if (videoRefreshActive || !snapshot.joinedRooms.some((room) => room.isVideo)) return;
    videoRefreshActive = true;
    async function refresh() {
      if (active !== client || !snapshot.joinedRooms.some((room) => room.isVideo)) {
        videoRefreshActive = false;
        videoMembers = undefined;
        return;
      }
      let delay = 1000;
      let next;
      try {
        next = await client.syncVideoRooms();
      } catch {
        delay = 5000;
      }
      if (active !== client) return;
      if (JSON.stringify(next) !== JSON.stringify(videoMembers)) {
        videoMembers = next;
        publish();
      }
      videoRefreshActive = next !== undefined || delay === 5000;
      if (videoRefreshActive) setTimeout(() => void refresh(), delay);
    }
    void refresh();
  }
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let earlyRetryAvailable = true;
  wakeSync = () => {
    if (active !== client || retryTimer === undefined || !earlyRetryAvailable) return;
    clearTimeout(retryTimer);
    earlyRetryAvailable = false;
    void sync();
  };
  function publish() {
    if (active !== client) return;
    const rooms = {
      ...snapshot,
      joinedRooms: videoMembers
        ? snapshot.joinedRooms.map((room) => {
            const members = videoMembers?.[room.id];
            return members ? { ...room, callMembers: members } : room;
          })
        : snapshot.joinedRooms,
      error: snapshot.error || recoveryError,
    };
    const value = JSON.stringify(rooms);
    if (value === published) return;
    published = value;
    report({ rooms });
  }
  function reportRecoveryError(message: string) {
    recoveryError = message;
    publish();
  }
  publish();
  refreshVideoRooms();
  resumeActions(client, reportRecoveryError);
  async function sync() {
    retryTimer = undefined;
    let delay = 0;
    let changed = false;
    try {
      const { rooms: joinedRooms, notifications } = await client.syncRoomChanges();
      const invites = await client.invitedRooms();
      if (active !== client) return;
      const roomRows = JSON.stringify(joinedRooms);
      const inviteRows = JSON.stringify(invites);
      if (roomRows !== saved?.rooms || inviteRows !== saved.invites) {
        saved = await saveRooms(client.store, roomRows, inviteRows, saved);
        changed = true;
      }
      changed ||= !snapshot.synced || Boolean(snapshot.error);
      const notify = snapshot.synced && notifications.length > 0;
      snapshot = { joinedRooms, invites, synced: true, error: "" };
      if (notify) {
        publish();
        report({ notifications });
      }
      earlyRetryAvailable = true;
    } catch (error) {
      if (active !== client) return;
      let message = failure(error);
      if (error instanceof Error && "errcode" in error && error.errcode === "M_UNKNOWN_TOKEN") {
        try {
          await navigator.locks.request("messenger.session", () => endSession(client.store, true));
          active = undefined;
          wakeSync = undefined;
          return;
        } catch (cleanupError) {
          message = failure(cleanupError);
        }
      }
      delay = 5000;
      changed = snapshot.error !== message;
      snapshot = { ...snapshot, error: message };
    }
    if (active === client) {
      if (changed) {
        publish();
        refreshVideoRooms();
      }
      const timer = setTimeout(() => {
        if (active === client) void sync();
      }, delay);
      if (delay) retryTimer = timer;
    }
  }
  void sync();
  return { userId: client.userId, verified: client.verified, store: client.store };
}

function timeline(client: MatrixClient, room: string, port: MessagePort) {
  const controller = new AbortController();
  port.onmessage = () => controller.abort();
  void (async () => {
    try {
      const updates = client.timelineUpdates(room, controller.signal, () => {
        port.postMessage({ receiptsChanged: true });
      });
      for await (const batch of updates) {
        if (batch?.length) await appendHistory(client.store, room, batch);
        port.postMessage({ batch });
      }
      port.postMessage({ done: true });
    } catch (error) {
      port.postMessage({ error: failure(error) });
    } finally {
      port.close();
    }
  })();
}

function widget(
  client: MatrixClient,
  args: Parameters<MatrixClient["startRoomWidget"]>,
  port: MessagePort,
) {
  const session = client.startRoomWidget(...args);
  port.onmessage = ({ data }: MessageEvent<string | null>) => {
    if (data === null) {
      session.close();
      return;
    }
    try {
      session.send(data);
    } catch (error) {
      try {
        const request = JSON.parse(data) as { api?: string; requestId?: string };
        if (request.api === "fromWidget" && typeof request.requestId === "string")
          port.postMessage(
            JSON.stringify({ ...request, response: { error: { message: failure(error) } } }),
          );
      } catch {
        // An unreadable request has no reply address.
      }
    }
  };
  void (async () => {
    try {
      for (;;) {
        const message = await session.receive();
        port.postMessage(message);
        if (message === undefined) break;
      }
    } finally {
      session.close();
      session.free();
      port.close();
    }
  })();
}

async function receive(id: number, request: Request) {
  switch (request.type) {
    case "login":
      return navigator.locks.request("messenger.session", async () => {
        await withDatabase(() => undefined);
        return start(
          await MatrixClient.login(request.credentials, request.account),
          request.credentials.server,
          true,
        );
      });
    case "restore":
      return navigator.locks.request("messenger.session", async () => {
        const saved = await resolveSession(request.browser);
        if (!saved) return null;
        report({ id, progress: "matrix" });
        const client = await MatrixClient.restore(saved);
        report({ id, progress: "rooms" });
        return start(client, saved.server);
      });
    case "delete":
      return purgeSession(request.account);
    case "purgePending":
      return purgePending();
    case "preference":
      return request.value === undefined
        ? readState("preferences", request.key)
        : writeState("preferences", request.key, request.value);
    case "cancel":
      controllers.get(request.request)?.abort();
      return;
  }
  const client = active;
  if (!client) throw new Error("No Matrix session is active.");
  switch (request.type) {
    case "recover":
      return client.verifyWithRecoveryKey(request.key);
    case "endSession":
      return navigator.locks.request("messenger.session", () => endSession(client.store));
    case "widgetPermission": {
      const key = widgetPermissionKey(request.room, request.widget);
      if (request.allowed !== undefined)
        return writeState(client.store, key, [
          request.url,
          request.allowed.roomEvents,
          request.allowed.roomMessages,
          request.allowed.media,
          request.allowed.deviceMessages,
          request.allowed.roomPermissions,
          request.allowed.identity,
          request.allowed.rtc,
        ]);
      const permission = await readState<
        [string, boolean, boolean?, boolean?, boolean?, boolean?, boolean?, boolean?]
      >(client.store, key);
      return permission?.[0] === request.url
        ? {
            roomEvents: permission[1] === true,
            roomMessages: permission[2] === true,
            media: permission[3] === true,
            deviceMessages: permission[4] === true,
            roomPermissions: permission[5] === true,
            identity: permission[6] === true,
            rtc: permission[7] === true,
          }
        : undefined;
    }
    case "emojiRecents": {
      const id = request.record;
      if (id === undefined) return (await readState<string[]>(client.store, emojiRecentsKey)) ?? [];
      return withDatabase((database) =>
        database.transaction(() => {
          requireSession(database, client.store);
          const value = database.selectValue(
            "SELECT value FROM state WHERE account = ? AND key = ?",
            [client.store, emojiRecentsKey],
          );
          const items = typeof value === "string" ? (JSON.parse(value) as string[]) : [];
          const next = [id, ...items.filter((entry) => entry !== id)].slice(0, 24);
          database.exec({
            sql: "REPLACE INTO state VALUES (?, ?, ?)",
            bind: [client.store, emojiRecentsKey, JSON.stringify(next)],
          });
          return next;
        }),
      );
    }
    case "logout":
      mediaCaches.delete(client);
      historyRequests.delete(client);
      active = undefined;
      wakeSync = undefined;
      return client.logout();
    case "selection":
      return request.value
        ? writeState(client.store, "selection", request.value)
        : readState(client.store, "selection");
    case "setMediaPackOrder":
      return writeState(client.store, mediaPackOrderKey(request.room, request.kind), request.keys);
    case "setSoundOrder":
      return writeState(client.store, soundOrderKey(request.room, request.pack), request.keys);
    case "messageContext":
      try {
        return await client.messageContext(request.room, request.event);
      } catch (error) {
        const cached = await readCachedMessageContext(client.store, request.room, request.event);
        if (!cached) throw error;
        return cached;
      }
    case "searchMessages":
      return searchCachedMessages(client.store, request.query);
    case "cachedHistory":
      return (await readHistory(client.store, request.room)) ?? client.cachedHistory(request.room);
    case "markRead":
      return client.markRead(request.room, request.event);
    case "timeline":
      return timeline(client, request.room, request.port);
    case "uploadWidgetFile":
      return client.uploadWidgetFile(request.file);
    case "widget":
      return widget(client, request.args, request.port);
    case "openCall": {
      const backend = client.openCallBackend(request.room);
      try {
        const identity = { userId: backend.user_id(), deviceId: backend.device_id() };
        callBackends.set(request.handle, { backend, pending: new Set() });
        return identity;
      } catch (error) {
        backend.close();
        backend.free();
        throw error;
      }
    }
    case "callBackend": {
      const call = callBackends.get(request.handle);
      if (!call || !callMethods.includes(request.method))
        throw new Error("Call backend is closed.");
      const { backend, pending } = call;
      const result = Promise.resolve(Reflect.apply(backend[request.method], backend, request.args));
      pending.add(result);
      try {
        return await result;
      } finally {
        pending.delete(result);
      }
    }
    case "closeCall": {
      const call = callBackends.get(request.handle);
      callBackends.delete(request.handle);
      if (!call) return;
      const { backend, pending } = call;
      backend.close();
      // Pending WASM methods still borrow the backend after it closes.
      void Promise.allSettled(pending).then(() => backend.free());
      return;
    }
    case "call": {
      const { method, args } = request;
      if (actions.includes(method as Action)) {
        const result = await enqueue(client, method as Action, args);
        wakeSync?.();
        return result;
      }
      if (!reads.some((read) => read === method)) throw new Error("Unknown Matrix method.");
      const controller = new AbortController();
      controllers.set(id, controller);
      try {
        if (method === "historyPage" && typeof args[0] === "string" && typeof args[1] === "string")
          return await olderHistory(client, args[0], args[1]);
        const mediaKey =
          method === "packMedia" || method === "attachmentPreview"
            ? JSON.stringify([method, args[0], args[1]])
            : undefined;
        const media = mediaKey ? (mediaCaches.get(client) ?? createMediaCache()) : undefined;
        if (media && mediaKey) {
          mediaCaches.set(client, media);
          const cached = media.read(mediaKey);
          if (cached) return cached;
        }
        if (method === "packMedia") args[2] = controller.signal;
        if (method === "attachmentPreview")
          args[1] = { ...(args[1] as object), signal: controller.signal };
        if (method === "widgetAvatar") args[1] = controller.signal;
        if (method === "mediaPacks") {
          const [room, kind, available] = args as Parameters<MatrixClient["mediaPacks"]>;
          const packs = await client.mediaPacks(room, kind, available);
          const groups = new Map<string, typeof packs>();
          for (const pack of packs) {
            const group = groups.get(pack.roomId);
            if (group) group.push(pack);
            else groups.set(pack.roomId, [pack]);
          }
          await Promise.all(
            [...groups].map(async ([source, group]) => {
              const keys = await readState<string[]>(client.store, mediaPackOrderKey(source, kind));
              if (!keys?.length) return;
              const ranks = new Map(keys.map((key, index) => [key, index]));
              group.sort((a, b) => (ranks.get(a.key) ?? Infinity) - (ranks.get(b.key) ?? Infinity));
            }),
          );
          const indices = new Map<string, number>();
          const orderedPacks = packs.map((pack) => {
            const index = indices.get(pack.roomId) ?? 0;
            indices.set(pack.roomId, index + 1);
            return groups.get(pack.roomId)?.[index] ?? pack;
          });
          if (kind !== "sound") return orderedPacks;
          return Promise.all(
            orderedPacks.map(async (pack) => {
              const soundOrder = await readState<string[]>(
                client.store,
                soundOrderKey(pack.roomId, pack.key),
              );
              return soundOrder ? { ...pack, soundOrder } : pack;
            }),
          );
        }
        const result: unknown = await Reflect.apply(client[method], client, args);
        if (
          media &&
          mediaKey &&
          result instanceof Blob &&
          active === client &&
          !controller.signal.aborted
        )
          media.store(mediaKey, result);
        if (method === "historyPage" && args[1] === undefined)
          await saveHistory(client.store, String(args[0]), result as HistoryPage);
        return result;
      } finally {
        controllers.delete(id);
      }
    }
  }
}

self.addEventListener("message", ({ data }: MessageEvent<{ id: number; request: Request }>) => {
  const { id, request } = data;
  void receive(id, request).then(
    (value) => report({ id, value }),
    (error: unknown) => {
      const errcode = error instanceof Error && "errcode" in error ? error.errcode : undefined;
      const httpStatus =
        error instanceof Error && "httpStatus" in error ? error.httpStatus : undefined;
      report({
        id,
        error: failure(error),
        ...(typeof errcode === "string" && { errcode }),
        ...(typeof httpStatus === "number" && { httpStatus }),
      });
    },
  );
});

function mediaPackOrderKey(room: string, kind: string) {
  return "media-pack-order:" + JSON.stringify([room, kind]);
}

function soundOrderKey(room: string, pack: string) {
  return "sound-order:" + JSON.stringify([room, pack]);
}
