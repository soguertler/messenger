import assert from "node:assert/strict";
import { test } from "node:test";
import {
  latestSnapshot,
  parseSource,
  playbackEvent,
  playbackPosition,
  readSnapshot,
  youtubeVideoId,
} from "../src/playback.ts";

const playback = {
  version: 2,
  widgetId: "watch",
  source: "https://www.youtube.com/watch?v=p5wTH5wFEwg",
  playing: true,
  position: 15,
  sentAt: 1000,
};

const message = {
  type: playbackEvent,
  event_id: "$event",
  room_id: "!room:example.org",
  content: playback,
};

void test("a history result arriving after live playback cannot rewind the room", () => {
  const snapshot = readSnapshot(message, "watch", "!room:example.org", 2000);
  assert.ok(snapshot);
  const old = { ...snapshot, eventId: "$old", sentAt: 750 };
  const concurrent = { ...snapshot, eventId: "$later" };
  assert.equal(latestSnapshot(snapshot, old), snapshot);
  assert.equal(latestSnapshot(snapshot, concurrent), concurrent);
  assert.equal(latestSnapshot(concurrent, snapshot), concurrent);
  assert.equal(latestSnapshot(snapshot, snapshot), snapshot);
});

void test("accepts only playback messages for this room and widget", () => {
  assert.equal(readSnapshot(message, "other", "!room:example.org"), undefined);
  assert.equal(readSnapshot(message, "watch", "!other:example.org"), undefined);
  assert.equal(
    readSnapshot({ ...message, state_key: "" }, "watch", "!room:example.org"),
    undefined,
  );
  for (const patch of [
    { position: Infinity },
    { sentAt: Number.MAX_SAFE_INTEGER },
    { source: "javascript:alert(1)" },
  ]) {
    const event = { ...message, content: { ...playback, ...patch } };
    assert.equal(readSnapshot(event, "watch", "!room:example.org", 2000), undefined);
  }
});

void test("restores a playing position from the shared clock and clamps to duration", () => {
  assert.equal(playbackPosition(playback, 4000), 18);
  assert.equal(playbackPosition({ ...playback, rate: 1.5 }, 4000), 19.5);
  assert.equal(playbackPosition(playback, 4000, 16), 16);
  assert.equal(playbackPosition(playback, 500), 15);
  assert.equal(playbackPosition({ ...playback, playing: false }, 9000), 15);
});

void test("preserves complete HTTPS URLs in playback messages", () => {
  const links = [
    "https://youtu.be/p5wTH5wFEwg?t=10",
    "https://www.youtube.com/shorts/p5wTH5wFEwg",
    "https://media.example.org/clip.mp4?token=example#t=10",
  ];
  for (const source of links) {
    assert.equal(parseSource(source), source);
    const event = { ...message, content: { ...playback, source } };
    assert.equal(readSnapshot(event, "watch", "!room:example.org")?.source, source);
  }
  assert.equal(parseSource("https://name:password@media.example.org/clip.mp4"), undefined);
  assert.equal(parseSource("https://www.youtube.com/watch?v=unknown"), undefined);
});

void test("rejects older event names and playback payloads", () => {
  const legacyEvent = {
    ...message,
    type: "io.github.soguertler.messenger.watch_together.playback",
  };
  const legacyPayload = {
    ...message,
    content: { ...playback, version: 1, source: { kind: "youtube", id: "p5wTH5wFEwg" } },
  };
  assert.equal(readSnapshot(legacyEvent, "watch", "!room:example.org"), undefined);
  assert.equal(readSnapshot(legacyPayload, "watch", "!room:example.org"), undefined);
});

void test("recognizes the supported YouTube link variants", () => {
  const id = "LoLYw--s-5w";
  for (const url of [
    `https://www.youtube.com/watch?v=${id}&t=30`,
    `https://youtu.be/${id}?si=shared`,
    `https://m.youtube.com/shorts/${id}`,
    `https://youtube.com/live/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
  ]) {
    assert.equal(parseSource(url), url);
    assert.equal(youtubeVideoId(new URL(url)), id);
  }
  assert.equal(youtubeVideoId(new URL(`https://youtube.com.example.org/watch?v=${id}`)), undefined);
  for (const url of [
    "https://youtube.com/playlist?list=x",
    "https://youtu.be/invalid",
    `ftp://youtu.be/${id}`,
  ]) {
    assert.equal(parseSource(url), undefined);
  }
});
