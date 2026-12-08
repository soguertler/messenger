import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import init, { WasmRtcClient } from "../../bindings/pkg/messenger_bindings.js";
import { joinRoomCall } from "../../bindings/src-ts/call.ts";

await init({
  module_or_path: await readFile(
    new URL("../../bindings/pkg/messenger_bindings_bg.wasm", import.meta.url),
  ),
});

function join(scheduleLeave, overrides = {}) {
  const calls = [];
  const started = Promise.withResolvers();
  const slot = {
    event_type: "m.rtc.slot",
    event_id: "$slot",
    encryption: { kind: "cleartext" },
    sender: "@alice:test",
    state_key: "m.call#ROOM",
    origin_server_ts: Date.now(),
    content: { status: "open", application: { type: "m.call" } },
  };
  const backend = {
    user_id: () => "@alice:test",
    device_id: () => "ALICE",
    supports_sticky: async () => true,
    start_sticky_sync: async () => {},
    rtc_transports: async () => JSON.stringify([{ type: "m.livekit", url: "https://sfu.test" }]),
    encrypted: async () => false,
    members: async () => '["@alice:test"]',
    state: async (type) => JSON.stringify(type === slot.event_type ? [slot] : []),
    sticky_events: async () => "[]",
    room_updates: async () => undefined,
    take_messages: async () => "[]",
    async delay_sticky() {
      calls.push("schedule leave");
      started.resolve();
      return scheduleLeave();
    },
    async send_sticky(_type, body, lifetime) {
      const content = JSON.parse(body);
      calls.push({ membership: content.member.membership, lifetime });
      return "$member";
    },
    async update_delay(id, restart) {
      if (!restart) calls.push({ cancelled: id });
    },
    close() {},
    ...overrides,
  };
  const controller = new AbortController();
  const result = joinRoomCall(
    backend,
    "!room:test",
    undefined,
    controller.signal,
    (error) => {
      throw error;
    },
    (host) => new WasmRtcClient(host),
  );
  return { calls, result, started: started.promise };
}

function membershipDuration() {
  const [entry] = performance.getEntriesByName("messenger.call.matrix-membership", "measure");
  assert.ok(entry, "Matrix membership phase was recorded");
  return entry.duration;
}

test("joins while the delayed leave request is pending", { timeout: 5000 }, async (t) => {
  performance.clearMeasures("messenger.call.matrix-membership");
  const reply = Promise.withResolvers();
  const { calls, result, started } = join(() => reply.promise);
  const session = await result;
  t.after(() => session.leave());
  await started;
  assert.deepEqual(calls, [{ membership: "join", lifetime: 300000 }, "schedule leave"]);
  assert.ok(membershipDuration() < 2000);
  t.diagnostic(`Matrix membership took ${Math.round(membershipDuration())} ms`);
});

test("cancels the scheduled leave after hanging up", { timeout: 5000 }, async () => {
  const { calls, result, started } = join(async () => "delay1");
  const session = await result;
  await started;
  // Let the Rust state machine record the returned delay ID.
  await new Promise((resolve) => setTimeout(resolve, 0));
  await session.leave();
  assert.deepEqual(calls, [
    { membership: "join", lifetime: 300000 },
    "schedule leave",
    { membership: "leave", lifetime: 300000 },
    { cancelled: "delay1" },
  ]);
});

test(
  "legacy membership joins after a short wait and cancels a late delayed leave",
  { timeout: 5000 },
  async (t) => {
    const reply = Promise.withResolvers();
    const cancelled = Promise.withResolvers();
    const events = [];
    const { result } = join(async () => "unused", {
      supports_sticky: async () => false,
      async delay_state() {
        events.push("schedule leave");
        return reply.promise;
      },
      async send_state(_type, _key, content) {
        if (Object.keys(JSON.parse(content)).length) events.push("join");
        return "$member";
      },
      async update_delay(id, restart) {
        if (!restart) cancelled.resolve(id);
      },
    });
    const session = await result;
    t.after(() => session.leave());
    assert.deepEqual(events, ["schedule leave", "join"]);
    reply.resolve("late");
    assert.equal(await cancelled.promise, "late");
  },
);

test(
  "keeps incoming media keys queued until call membership is ready",
  { timeout: 5000 },
  async (t) => {
    const membership = Promise.withResolvers();
    const publishing = Promise.withResolvers();
    const drained = Promise.withResolvers();
    let reads = 0;
    const { result } = join(async () => "delay1", {
      async send_sticky(_type, body) {
        if (JSON.parse(body).member.membership === "join") {
          publishing.resolve();
          await membership.promise;
        }
        return "$member";
      },
      async take_messages() {
        reads++;
        drained.resolve();
        return "[]";
      },
    });
    await publishing.promise;
    const readsWhileJoining = reads;
    membership.resolve();
    const session = await result;
    t.after(() => session.leave());
    await drained.promise;
    assert.equal(readsWhileJoining, 0);
    assert.equal(reads, 1);
  },
);
