import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import "./prepare.mjs";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: [
    "--autoplay-policy=no-user-gesture-required",
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
const assets = new Set([
  "/microphone.js",
  "/noise-suppressor.js",
  "/rnnoise/workletProcessor.js",
  "/rnnoise.wasm",
  "/rnnoise_simd.wasm",
]);
const server = createServer(async (request, response) => {
  if (request.url === "/") {
    response.setHeader("Content-Type", "text/html");
    response.end("<title>Microphone test</title>");
  } else if (assets.has(request.url)) {
    response.setHeader(
      "Content-Type",
      request.url.endsWith(".js") ? "text/javascript" : "application/wasm",
    );
    response.end(await readFile(new URL("../public/room-call" + request.url, import.meta.url)));
  } else {
    response.writeHead(404).end();
  }
});
try {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await page.evaluate(async () => {
    const devices = navigator.mediaDevices;
    const capture = devices.getUserMedia.bind(devices);
    let raw;
    let fixture;
    devices.getUserMedia = async (constraints) => {
      const stream = fixture ?? (await capture(constraints));
      [raw] = stream.getAudioTracks();
      return stream;
    };
    const { captureMicrophone } = await import("/microphone.js");
    const { stream } = await captureMicrophone();
    const [track] = stream.getAudioTracks();
    const peer = new RTCPeerConnection();
    const sender = peer.addTrack(track, stream);
    const ctx = new AudioContext({ sampleRate: 48000 });
    const analyser = ctx.createAnalyser();
    ctx.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let peak = 0;
    for (let i = 0; i < 100 && !peak; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      analyser.getFloatTimeDomainData(samples);
      peak = Math.max(...samples);
    }
    const processed = sender.track === track && track.id !== raw.id;
    track.enabled = false;
    const muted = !sender.track.enabled;
    track.stop();
    peer.close();
    const released = raw.readyState === "ended";
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 1;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      data[i] = (data[i - 1] ?? 0) * 0.96 + (seed / 2147483648) * 0.03;
    }
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const destination = ctx.createMediaStreamDestination();
    destination.channelCount = 1;
    source.connect(destination);
    source.start();
    fixture = destination.stream;
    const { stream: filtered, setNoiseSuppression } = await captureMicrophone();
    const [filteredTrack] = filtered.getAudioTracks();
    const meter = ctx.createAnalyser();
    ctx.createMediaStreamSource(filtered).connect(meter);
    const rawMeter = ctx.createAnalyser();
    source.connect(rawMeter);
    const energy = (analyser) => {
      analyser.getFloatTimeDomainData(samples);
      return samples.reduce((sum, sample) => sum + sample * sample, 0);
    };
    async function energyRatio() {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      let inputEnergy = 0;
      let outputEnergy = 0;
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        inputEnergy += energy(rawMeter);
        outputEnergy += energy(meter);
      }
      return outputEnergy / inputEnergy;
    }
    const attenuated = (await energyRatio()) < 0.5;
    filteredTrack.enabled = false;
    setNoiseSuppression(false);
    const mutePreserved = !filteredTrack.enabled;
    filteredTrack.enabled = true;
    const bypassed = (await energyRatio()) > 0.8;
    setNoiseSuppression(true);
    const resumed = (await energyRatio()) < 0.5;
    const trackPreserved = filtered.getAudioTracks()[0] === filteredTrack;
    filteredTrack.stop();
    source.stop();
    await ctx.close();
    return {
      processed,
      attenuated,
      bypassed,
      resumed,
      trackPreserved,
      mutePreserved,
      muted,
      audible: peak > 0,
      released,
    };
  });
  assert.deepEqual(result, {
    processed: true,
    attenuated: true,
    bypassed: true,
    resumed: true,
    trackPreserved: true,
    mutePreserved: true,
    muted: true,
    audible: true,
    released: true,
  });
} finally {
  server.close();
  await browser.close();
}
