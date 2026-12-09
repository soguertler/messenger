import type { MatrixClient } from "@messenger/bindings/client";
import { requireSession, withDatabase } from "./database";
import { actions, type Action } from "./protocol";

type Receipt = { result: unknown; error: string | null };
type Submission = {
  id: string;
  method: Action;
  args: string;
  file: Uint8Array | null;
};
type Waiter = {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};

const outboxes = new WeakMap<MatrixClient, Outbox>();

function outbox(client: MatrixClient) {
  let queue = outboxes.get(client);
  if (!queue) {
    queue = new Outbox(client);
    outboxes.set(client, queue);
  }
  return queue;
}

export function enqueue(client: MatrixClient, method: Action, args: unknown[]) {
  return outbox(client).enqueue(method, args);
}

export function resumeActions(client: MatrixClient, onError: (message: string) => void) {
  outbox(client).resume(onError);
}

class Outbox {
  private readonly waiters = new Map<string, Waiter>();
  private readonly submissions: Submission[] = [];
  private inserting = false;
  private running = false;
  private requested = false;
  private recoveryError: ((message: string) => void) | undefined;

  constructor(private readonly client: MatrixClient) {}

  async enqueue(method: Action, args: unknown[]) {
    const transactionId =
      method === "sendMessage"
        ? args[3]
        : method === "sendSticker"
          ? args[4]
          : method === "sendAttachment"
            ? args[2]
            : undefined;
    const id =
      typeof transactionId === "string" && transactionId ? transactionId : crypto.randomUUID();
    const fileAt = args.findIndex((value) => value instanceof File);
    const file = args[fileAt];
    const content = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : null;
    const serialized = args.map((value, index) =>
      file instanceof File && index === fileAt
        ? { name: file.name, type: file.type, lastModified: file.lastModified }
        : value,
    );
    return new Promise<unknown>((resolve, reject) => {
      this.waiters.set(id, { resolve, reject });
      this.submissions.push({
        id,
        method,
        args: JSON.stringify({
          args: serialized,
          fileAt,
          omitted: args.flatMap((value, index) => (value === undefined ? [index] : [])),
        }),
        file: content,
      });
      if (!this.inserting) void this.insert();
    });
  }

  private async insert() {
    this.inserting = true;
    const account = this.client.store;
    while (this.submissions.length) {
      let batch: Submission[] | undefined;
      try {
        await withDatabase((database) => {
          batch = this.submissions.splice(0, 64);
          database.transaction(() => {
            requireSession(database, account);
            const statement = database.prepare(
              "INSERT INTO actions (account, id, method, args, file, updated) VALUES (?, ?, ?, ?, ?, ?)",
            );
            try {
              const now = Date.now();
              for (const { id, method, args, file } of batch ?? [])
                statement.bind([account, id, method, args, file, now]).stepReset();
            } finally {
              statement.finalize();
            }
          });
        });
        this.schedule();
      } catch (error) {
        for (const { id } of batch ?? this.submissions.splice(0, 64)) {
          this.waiters.get(id)?.reject(error);
          this.waiters.delete(id);
        }
      }
    }
    this.inserting = false;
  }

  resume(onError: (message: string) => void) {
    this.recoveryError = onError;
    void withDatabase((database) => {
      database.exec({
        sql: "DELETE FROM actions WHERE account = ? AND status = 'settled' AND updated < ?",
        bind: [this.client.store, Date.now() - 86400000],
      });
    }).then(
      () => this.schedule(),
      (error: unknown) => onError(failure(error)),
    );
  }

  private schedule() {
    this.requested = true;
    if (this.running) return;
    this.running = true;
    void this.drain();
  }

  private async drain() {
    const account = this.client.store;
    try {
      do {
        this.requested = false;
        while (
          await navigator.locks.request("messenger.actions." + account, () => this.process())
        ) {
          // Yield the account lock between actions so another tab can collect its receipts.
        }
      } while (this.requested);
    } catch (error) {
      this.recoveryError?.(failure(error));
      for (const waiter of this.waiters.values()) waiter.reject(error);
      this.waiters.clear();
    } finally {
      this.running = false;
      this.recoveryError = undefined;
    }
  }

  private async process() {
    const account = this.client.store;
    const { receipts, row } = await withDatabase((database) =>
      database.transaction(() => {
        requireSession(database, account);
        const receipts = this.waiters.size
          ? database.selectObjects(
              `SELECT id, result, error FROM actions
               WHERE account = ? AND status = 'settled' AND id IN (SELECT value FROM json_each(?))`,
              [account, JSON.stringify([...this.waiters.keys()])],
            )
          : [];
        for (const receipt of receipts) {
          database.exec({ sql: "DELETE FROM actions WHERE id = ?", bind: [receipt["id"] ?? null] });
        }
        const row = database.selectObject(
          "SELECT id, method, args, file, status FROM actions WHERE account = ? AND status != 'settled' ORDER BY sequence LIMIT 1",
          [account],
        );
        if (typeof row?.["id"] === "string")
          database.exec({
            sql: "UPDATE actions SET status = 'running' WHERE id = ?",
            bind: [row["id"]],
          });
        return { receipts, row };
      }),
    );
    for (const receipt of receipts) {
      if (typeof receipt["id"] === "string")
        this.reply(receipt["id"], {
          result: typeof receipt["result"] === "string" ? JSON.parse(receipt["result"]) : undefined,
          error: typeof receipt["error"] === "string" ? receipt["error"] : null,
        });
    }
    if (!row) return false;

    const id = row["id"];
    const payload = row["args"];
    if (typeof id !== "string" || typeof payload !== "string")
      throw new Error("Unreadable outbox row.");
    const receipt = await this.execute(
      id,
      row["method"] as Action,
      row["status"],
      payload,
      row["file"],
    );
    const local = this.waiters.has(id);
    await withDatabase((database) => {
      if (local) {
        database.exec({ sql: "DELETE FROM actions WHERE id = ?", bind: [id] });
      } else {
        database.exec({
          sql: "UPDATE actions SET status = 'settled', result = ?, error = ?, args = '', file = NULL, updated = ? WHERE id = ?",
          bind: [
            receipt.result === undefined ? null : JSON.stringify(receipt.result),
            receipt.error,
            Date.now(),
            id,
          ],
        });
      }
    });
    this.reply(id, receipt);
    return true;
  }

  private async execute(
    id: string,
    method: Action,
    status: unknown,
    payload: string,
    file: unknown,
  ): Promise<Receipt> {
    try {
      if (!actions.includes(method)) throw new Error("Unknown queued action.");
      if (
        status === "running" &&
        method !== "sendMessage" &&
        method !== "sendSticker" &&
        method !== "enableRoomMediaPacks"
      )
        throw new Error("The action was interrupted. Check Matrix before trying again.");
      const { args, fileAt, omitted } = JSON.parse(payload) as {
        args: unknown[];
        fileAt: number;
        omitted: number[];
      };
      for (const index of omitted) args[index] = undefined;
      if (file instanceof Uint8Array) {
        const { name, ...options } = args[fileAt] as File;
        args[fileAt] = new File([new Uint8Array(file)], name, options);
      }
      if (method === "sendMessage") args[3] = id;
      if (method === "sendSticker") args[4] = id;
      if (method === "sendAttachment") args[2] = id;
      const result: unknown = await Reflect.apply(this.client[method], this.client, args);
      return { result, error: null };
    } catch (error) {
      return { result: undefined, error: failure(error) };
    }
  }

  private reply(id: string, receipt: Receipt) {
    const waiter = this.waiters.get(id);
    this.waiters.delete(id);
    if (receipt.error !== null) {
      if (waiter) waiter.reject(new Error(receipt.error));
      else this.recoveryError?.(receipt.error);
    } else {
      waiter?.resolve(receipt.result);
    }
  }
}

function failure(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
