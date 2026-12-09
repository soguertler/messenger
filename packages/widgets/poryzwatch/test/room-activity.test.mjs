import assert from "node:assert/strict";
import { test } from "node:test";
import { buildQueue, presenceEvent, queueEvent, readActivity } from "../src/room-activity.ts";

const roomId = "!room:example.org";
const widgetId = "watch";

function event(id, time, content, type = queueEvent) {
  return {
    type,
    event_id: id,
    origin_server_ts: time,
    room_id: roomId,
    sender: "@alice:example.org",
    content: { version: 1, widgetId, name: " Alice ", ...content },
  };
}

void test("replays unordered queue history with moves, removals and stable item IDs", () => {
  const events = [
    event("$new", 6000, { action: "add", url: "https://example.org/new.mp4", placement: "top" }),
    event("$remove", 5000, { action: "remove", itemId: "$one" }),
    event("$three", 3000, { action: "add", url: "https://example.org/third.mp4" }),
    event("$one", 1000, { action: "add", url: "https://example.org/first.mp4" }),
    event("$move", 4000, { action: "move", itemId: "$three", before: "$two" }),
    event("$two", 2000, { action: "add", url: "https://youtu.be/LoLYw--s-5w?si=shared" }),
  ];
  const queue = buildQueue(
    events.map((value) => {
      const activity = readActivity(value, roomId, widgetId);
      assert.equal(activity?.kind, "queue");
      return activity;
    }),
  );
  assert.deepEqual(
    queue.map(({ id }) => id),
    ["$new", "$three", "$two"],
  );
  assert.equal(queue[2].url, "https://youtu.be/LoLYw--s-5w?si=shared");
  assert.deepEqual(queue[2].addedBy, { userId: "@alice:example.org", name: "Alice" });
});

void test("ignores queue operations and presence outside the widget scope", () => {
  const added = event("$one", 1000, { action: "add", url: "https://example.org/first.mp4" });
  assert.equal(readActivity(added, roomId, "other"), undefined);
  assert.equal(readActivity(added, "!other:example.org", widgetId), undefined);
  assert.equal(readActivity({ ...added, state_key: "" }, roomId, widgetId), undefined);
  assert.equal(
    readActivity(
      event("$bad", 1000, { action: "add", url: "javascript:alert(1)" }),
      roomId,
      widgetId,
    ),
    undefined,
  );

  const closed = event("$close", 1200, { session: "tab-one", open: false }, presenceEvent);
  assert.deepEqual(readActivity(closed, roomId, widgetId), {
    kind: "presence",
    session: "tab-one",
    time: 1200,
    viewer: { userId: "@alice:example.org", name: "Alice" },
    open: false,
  });
  assert.equal(readActivity(closed, roomId, "other"), undefined);
});
