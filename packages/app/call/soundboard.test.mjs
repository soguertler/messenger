import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const assets = new Map([
  ["/livekit.mjs", import.meta.resolve("livekit-client")],
  ["/e2ee-worker.mjs", import.meta.resolve("livekit-client/e2ee-worker")],
]);
const server = createServer(async (request, response) => {
  const asset = assets.get(request.url);
  if (asset) {
    response.setHeader("Content-Type", "text/javascript");
    response.end(await readFile(new URL(asset)));
  } else {
    response.setHeader("Content-Type", "text/html");
    response.end("<title>Soundboard delivery test</title>");
  }
});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await page.evaluate(async () => {
    const {
      BaseKeyProvider,
      createKeyMaterialFromBuffer,
      DataPacket_Kind,
      Encryption_Type,
      Room,
      RoomEvent,
    } = await import("/livekit.mjs");
    class Keys extends BaseKeyProvider {
      setSenderKey(key) {
        this.onSetEncryptionKey(key, "sender", 0);
      }
    }
    const workers = [];
    function room() {
      const worker = new Worker("/e2ee-worker.mjs", { type: "module" });
      workers.push(worker);
      const keys = new Keys({ sharedKey: false });
      return { room: new Room({ encryption: { keyProvider: keys, worker } }), keys };
    }
    const sender = room();
    const receiver = room();
    try {
      const key = await createKeyMaterialFromBuffer(
        crypto.getRandomValues(new Uint8Array(32)).buffer,
      );
      sender.room.localParticipant.identity = "sender";
      sender.keys.setSenderKey(key);
      receiver.keys.setSenderKey(key);
      async function enableEncryption(enabled) {
        const status = new Promise((resolve) => {
          sender.room.once(RoomEvent.ParticipantEncryptionStatusChanged, resolve);
        });
        await sender.room.setE2EEEnabled(enabled);
        await status;
      }
      await enableEncryption(true);
      receiver.room.remoteParticipants.set("sender", { identity: "sender", emit() {} });
      const received = [];
      receiver.room.on(RoomEvent.DataReceived, (bytes, peer, kind, topic, encryption) => {
        received.push({
          content: new TextDecoder().decode(bytes),
          peer: peer?.identity,
          reliable: kind === DataPacket_Kind.RELIABLE,
          topic,
          encrypted: encryption === Encryption_Type.GCM,
        });
      });

      // Relay the real SDK's serialized data channel packets as the SFU would.
      const engine = sender.room.engine;
      const send = engine.sendDataPacket.bind(engine);
      let packetType;
      engine.sendDataPacket = (packet, kind) => {
        packetType = packet.constructor;
        return send(packet, kind);
      };
      engine.ensurePublisherConnected = async () => {};
      let markedEncrypted = false;
      let omitEncryptionType = false;
      engine.reliableChannel.send = async (bytes) => {
        const packet = packetType.fromBinary(bytes);
        packet.participantIdentity = "sender";
        if (packet.value.case === "encryptedPacket") {
          markedEncrypted ||= packet.value.value.encryptionType === Encryption_Type.GCM;
          if (omitEncryptionType) packet.value.value.encryptionType = Encryption_Type.NONE;
        }
        await receiver.room.engine.handleDataMessage({ data: packet.toBinary().buffer });
      };

      const topic = "moe.crafty.soundboard";
      const content = '{"url":"mxc://test/sound"}';
      const payload = new TextEncoder().encode(content);
      await sender.room.localParticipant.publishData(payload, { reliable: true, topic });
      omitEncryptionType = true;
      await sender.room.localParticipant.publishData(payload, { reliable: true, topic });
      await enableEncryption(false);
      await sender.room.localParticipant.publishData(payload, { reliable: true, topic });
      return {
        received,
        markedEncrypted,
        expected: { content, peer: "sender", reliable: true, topic },
      };
    } finally {
      for (const worker of workers) worker.terminate();
    }
  });
  assert.equal(result.markedEncrypted, true, "outgoing encrypted packets carry the GCM flag");
  assert.deepEqual(result.received, [
    { ...result.expected, encrypted: true },
    { ...result.expected, encrypted: true },
    { ...result.expected, encrypted: false },
  ]);
} finally {
  server.close();
  await browser.close();
}
