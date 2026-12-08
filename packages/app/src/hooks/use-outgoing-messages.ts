import { useEffect, useSyncExternalStore } from "react";
import { failure, type MatrixClient } from "@/lib/matrix";
import type { TimelineEvent } from "@/lib/types";

export type OutgoingStatus =
  | { state: "sending" | "sent" }
  | { state: "failed"; error: string; retry: () => void };

type OutgoingMessage = {
  event: TimelineEvent;
  transactionId: string;
  serverId?: string;
  status: OutgoingStatus;
};

class OutgoingMessages {
  private snapshot: {
    messages: ReadonlyMap<string, OutgoingMessage>;
    eventKeys: ReadonlyMap<string, string>;
  } = { messages: new Map(), eventKeys: new Map() };
  private listeners = new Set<() => void>();
  private preparing = Promise.resolve();

  constructor(
    private client: MatrixClient,
    private roomId: string,
  ) {}

  getSnapshot = () => this.snapshot;

  private get messages() {
    return this.snapshot.messages;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  send(body: string, format: () => Promise<string | undefined>) {
    const transactionId = crypto.randomUUID();
    const event: TimelineEvent = {
      event_id: "$local-" + transactionId,
      sender: this.client.userId,
      origin_server_ts: Date.now(),
      type: "m.room.message",
      content: { msgtype: "m.text", body },
    };
    const id = event.event_id;
    const update = (changes: Partial<OutgoingMessage>) => {
      const current = this.messages.get(id);
      if (current) this.publish(new Map(this.messages).set(id, { ...current, ...changes }));
    };
    const rejected = (error: unknown) =>
      update({ status: { state: "failed", error: failure(error), retry } });
    const start = () => {
      this.preparing = this.preparing.then(async () => {
        try {
          const html = await format();
          if (html !== undefined)
            update({
              event: {
                ...event,
                content: {
                  ...event.content,
                  format: "org.matrix.custom.html",
                  formatted_body: html,
                },
              },
            });
          void this.client
            .sendMessage(this.roomId, body, html, transactionId)
            .then((serverId) => update({ serverId, status: { state: "sent" } }), rejected);
        } catch (error) {
          rejected(error);
        }
      });
    };
    const retry = () => {
      if (this.messages.get(id)?.status.state !== "failed") return;
      update({ status: { state: "sending" } });
      start();
    };
    this.publish(
      new Map(this.messages).set(id, { event, transactionId, status: { state: "sending" } }),
    );
    start();
  }

  confirm(delivered: ReadonlyMap<string, string>) {
    const next = new Map(this.messages);
    const eventKeys = new Map(this.snapshot.eventKeys);
    // Keep the mounted row when its local event ID is replaced by the server ID.
    for (const [serverId, localId] of delivered) {
      if (next.delete(localId)) eventKeys.set(serverId, localId);
    }
    if (next.size !== this.messages.size) this.publish(next, eventKeys);
  }

  private publish(
    messages: ReadonlyMap<string, OutgoingMessage>,
    eventKeys = this.snapshot.eventKeys,
  ) {
    this.snapshot = { messages, eventKeys };
    this.listeners.forEach((listener) => listener());
  }
}

const stores = new WeakMap<MatrixClient, Map<string, OutgoingMessages>>();

function outgoingMessages(client: MatrixClient, roomId: string) {
  let rooms = stores.get(client);
  if (!rooms) stores.set(client, (rooms = new Map()));
  let store = rooms.get(roomId);
  if (!store) rooms.set(roomId, (store = new OutgoingMessages(client, roomId)));
  return store;
}

export function useOutgoingMessages(
  client: MatrixClient,
  roomId: string,
  confirmed: readonly TimelineEvent[],
) {
  const store = outgoingMessages(client, roomId);
  const { messages, eventKeys } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const localEvents: TimelineEvent[] = [];
  const statuses = new Map<string, OutgoingStatus>();
  const delivered = new Map<string, string>();
  const ownMessages = messages.size
    ? confirmed.filter((event) => event.sender === client.userId && event.type === "m.room.message")
    : [];
  for (const [id, message] of messages) {
    const serverEvent = ownMessages.find(
      (event) =>
        event.event_id === message.serverId ||
        event.unsigned?.["transaction_id"] === message.transactionId,
    );
    if (serverEvent) {
      delivered.set(serverEvent.event_id, id);
    } else {
      localEvents.push(message.event);
      statuses.set(id, message.status);
    }
  }
  useEffect(() => {
    if (delivered.size) store.confirm(delivered);
  }, [store, delivered]);
  return {
    localEvents,
    outgoing: statuses,
    eventKeys: delivered.size ? new Map([...eventKeys, ...delivered]) : eventKeys,
    store,
  };
}
