import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const root = new URL("../", import.meta.url);
const fixture = fileURLToPath(new URL("voice-output-fixture.js", root));
const server = await createServer({
  configFile: false,
  root: fileURLToPath(root),
  oxc: { jsx: { runtime: "automatic" } },
  resolve: { alias: { "@": fileURLToPath(new URL("src", root)) } },
  server: { host: "127.0.0.1", port: 0 },
  plugins: [
    {
      name: "voice-output-test",
      configureServer({ middlewares }) {
        middlewares.use("/voice-test", (_request, response) => {
          response.setHeader("Content-Type", "text/html");
          response.end(
            '<div id="root"></div><script type="module" src="/@vite/client"></script><script type="module" src="/voice-output-fixture.js"></script>',
          );
        });
      },
      resolveId(id) {
        if (id === "/voice-output-fixture.js") return fixture;
      },
      load(id) {
        if (id !== fixture) return;
        return `
        import { createElement, useState } from "react";
        import { createRoot } from "react-dom/client";
        import { CallStatus } from "@/components/default/room/call/status";
        import { MessengerSessionContext } from "@/session-context";
        import { createVoiceOutput } from "@/lib/call/voice-output";
        import { createSoundboard } from "@/lib/call/soundboard";

        const users = ["Alice", "Bob"];
        const client = { memberProfile: async () => ({}), mediaPacks: async () => [] };
        const roster = new Map(users.map((user) => ["rtc:" + user, user]));
        const mixer = createVoiceOutput((identity) => roster.get(identity));
        const analysers = [];
        let board;
        window.startAudio = async () => {
          const context = new AudioContext();
          const wav = new Uint8Array(44 + 192000);
          const header = new DataView(wav.buffer);
          for (const [offset, text] of [[0, "RIFF"], [8, "WAVEfmt "], [36, "data"]])
            wav.set(new TextEncoder().encode(text), offset);
          for (const [offset, value] of [[4, wav.length - 8], [16, 16], [24, 48000], [28, 96000], [40, wav.length - 44]])
            header.setUint32(offset, value, true);
          for (const [offset, value] of [[20, 1], [22, 1], [32, 2], [34, 16]])
            header.setUint16(offset, value, true);
          for (let i = 0; i < 96000; i++)
            header.setInt16(44 + i * 2, 10000 * Math.sin(i * Math.PI / 48), true);
          const sound = new Blob([wav], { type: "audio/wav" });
          const url = URL.createObjectURL(sound);
          for (const user of users) {
            const player = new Audio(url);
            player.loop = true;
            const analyser = context.createAnalyser();
            context.createMediaElementSource(player).connect(analyser).connect(context.destination);
            mixer.add(player, "rtc:" + user);
            analysers.push(analyser);
            await player.play();
          }
          const boardMeter = context.createAnalyser();
          boardMeter.connect(context.destination);
          analysers.push(boardMeter);
          const boardContext = new Proxy(context, {
            get(target, key) {
              if (key === "destination") return boardMeter;
              const value = Reflect.get(target, key, target);
              return typeof value === "function" ? value.bind(target) : value;
            },
          });
          board = createSoundboard({ packMedia: async () => sound }, new AbortController().signal, boardContext);
        };
        window.playSoundboard = (user) => board.play(user, "mxc://test/sound");
        window.audioLevels = async () => {
          await new Promise((resolve) => setTimeout(resolve, 150));
          return analysers.map((analyser) => {
            const samples = new Float32Array(analyser.fftSize);
            analyser.getFloatTimeDomainData(samples);
            return Math.sqrt(samples.reduce((sum, sample) => sum + sample ** 2, 0) / samples.length);
          });
        };
        const toggled = (previous, user, checked) => {
          const next = new Set(previous);
          if (checked) next.add(user);
          else next.delete(user);
          return next;
        };
        function App() {
          const [voiceVolumes, setVoiceVolumes] = useState({});
          const [mutedMembers, setMutedMembers] = useState(new Set());
          const [mutedSoundboards, setMutedSoundboards] = useState(new Set());
          const [volume, setOutput] = useState(1);
          const [soundboardVolume, setSoundboardVolume] = useState(1);
          const audio = {
            voiceVolumes, mutedMembers, mutedSoundboards,
            setVoiceVolume(user, value) {
              mixer.setVolume(user, value);
              setVoiceVolumes((previous) => ({ ...previous, [user]: value }));
            },
            setMemberMuted(user, checked) {
              mixer.setMuted(user, checked);
              setMutedMembers((previous) => toggled(previous, user, checked));
            },
            setSoundboardMuted(user, checked) {
              board.setMuted(user, checked);
              setMutedSoundboards((previous) => toggled(previous, user, checked));
            },
          };
          return createElement(MessengerSessionContext.Provider, { value: { client } },
            createElement(CallStatus, {
              roomId: "!fixture:test", roomName: "Call fixture",
              state: { phase: "connected", encrypted: false, muted: false },
              tiles: users.map((name) => ({
                id: name, userId: name, name, local: false, speaking: false, screen: false,
              })),
              participantAudio: audio,
              output: volume,
              soundboardVolume,
              setSoundboardVolume(value) {
                board.setSoundboardVolume(value);
                setSoundboardVolume(value);
              },
              setCallOutput(value) {
                mixer.setOutput(value);
                board.setOutput(value);
                setOutput(value);
              },
            }),
          );
        }
        createRoot(document.querySelector("#root")).render(createElement(App));
      `;
      },
    },
  ],
});

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
try {
  await server.listen();
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(new URL("/voice-test", server.resolvedUrls.local[0]).href);
  await page.getByText("Alice", { exact: true }).waitFor();
  await page.evaluate(() => window.startAudio());
  const levels = () => page.evaluate(() => window.audioLevels());
  const [alice, bob] = await levels();
  assert.ok(alice > 0.1 && bob > 0.1);

  await page.getByRole("button", { name: "Focus Alice" }).click({ button: "right" });
  const volume = page.getByRole("slider", { name: "Alice volume" });
  await volume.press("Home");
  await volume.press("PageUp");
  const selected = Number(await volume.inputValue()) / 100;
  assert.ok(selected > 0 && selected < 1);
  const [quieter, unchanged] = await levels();
  assert.ok(Math.abs(quieter / alice - selected) < 0.03);
  assert.ok(Math.abs(unchanged / bob - 1) < 0.03);
  await volume.press("End");
  assert.equal(await volume.inputValue(), "100");
  assert.ok(Math.abs((await levels())[0] / alice - 1) < 0.03);
  await volume.press("Home");
  await volume.press("PageUp");

  const soundboard = page.getByRole("menuitemcheckbox", { name: "Mute soundboard" });
  await page.evaluate(() => window.playSoundboard("Alice"));
  assert.ok((await levels())[2] > 0.1);
  await soundboard.click();
  assert.equal(await soundboard.getAttribute("aria-checked"), "true");
  const [voiceAfterBoardMute, , mutedClip] = await levels();
  assert.equal(mutedClip, 0);
  assert.ok(Math.abs(voiceAfterBoardMute / quieter - 1) < 0.05);
  await page.evaluate(() => window.playSoundboard("Bob"));
  assert.ok((await levels())[2] > 0.1);
  const voice = page.getByRole("menuitemcheckbox", { name: "Mute voice" });
  await voice.click();
  assert.equal((await levels())[0], 0);
  assert.ok(Math.abs((await levels())[1] / bob - 1) < 0.03);
  await voice.click();
  assert.ok(Math.abs((await levels())[0] / quieter - 1) < 0.05);
  assert.equal(await soundboard.getAttribute("aria-checked"), "true");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Focus Alice" }).press("Shift+F10");
  await volume.waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Mute call output" }).hover();
  await page.getByRole("slider", { name: "Call output volume" }).waitFor();
  assert.equal(await page.getByRole("slider").count(), 1);
  assert.equal(await page.getByRole("menuitemcheckbox").count(), 0);

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Soundboard", exact: true }).press("Enter");
  const clipVolume = page.getByRole("slider", { name: "Soundboard volume" });
  await clipVolume.press("Home");
  await clipVolume.press("PageUp");
  const clipGain = Number(await clipVolume.inputValue()) / 100;
  assert.ok(clipGain > 0 && clipGain < 1);
  await page.waitForFunction(async () => (await window.audioLevels())[2] === 0);
  await page.evaluate(() => window.playSoundboard("Charlie"));
  const [aliceWithClip, bobWithClip, quietClip] = await levels();
  await clipVolume.press("End");
  const [, , fullClip] = await levels();
  assert.ok(fullClip > 0.1);
  assert.ok(Math.abs(quietClip / fullClip - clipGain) < 0.03);
  assert.ok(Math.abs(aliceWithClip / quieter - 1) < 0.05);
  assert.ok(Math.abs(bobWithClip / bob - 1) < 0.03);
} finally {
  await browser.close();
  await server.close();
}
