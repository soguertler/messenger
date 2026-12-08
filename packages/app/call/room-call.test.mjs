import { chromium } from "playwright-core";

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error("Set " + name);
  return value;
}

const app = required("CALL_TEST_APP");
const homeserver = required("CALL_TEST_HOMESERVER");
const room = required("CALL_TEST_ROOM");
const accounts = ["A", "B"].map((suffix) => ({
  username: required("CALL_TEST_USER_" + suffix),
  password: required("CALL_TEST_PASSWORD_" + suffix),
}));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: [
    "--autoplay-policy=no-user-gesture-required",
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--auto-select-desktop-capture-source=Entire screen",
  ],
});
try {
  const participants = [];
  for (const account of accounts) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(app);
    await page.getByLabel("Homeserver").fill(homeserver);
    await page.getByLabel("Username").fill(account.username);
    await page.getByLabel("Password").fill(account.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("button", { name: room, exact: true }).click();
    const joinStarted = performance.now();
    await page.getByRole("button", { name: "Room call", exact: true }).click();
    const details = page.getByRole("button", { name: "Call connection details" });
    try {
      await details.waitFor({ timeout: 60000 });
    } finally {
      const phases = await page.evaluate(() =>
        performance
          .getEntries()
          .filter((entry) => entry.name.startsWith("messenger.call."))
          .map(({ name, startTime, duration }) => ({
            phase: name.slice("messenger.call.".length),
            startMs: Math.round(startTime),
            elapsedMs: Math.round(duration),
          })),
      );
      console.log(
        `Participant ${participants.length + 1} join after ${Math.round(performance.now() - joinStarted)} ms`,
      );
      console.table(phases);
    }
    await details.click();
    await page.getByText("End-to-end encrypted", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    participants.push(page);
  }
  for (const page of participants) await waitForAudio(page, true);
  const [first, second] = participants;
  for (const [start, stop] of [
    ["Turn camera on", "Turn camera off"],
    ["Share screen", "Stop sharing screen"],
  ]) {
    for (const [sender, receiver] of [
      [second, first],
      [first, second],
    ]) {
      await sender
        .getByRole("region", { name: "Current call" })
        .getByRole("button", { name: start, exact: true })
        .click();
      await receiver.waitForFunction(() =>
        [...document.querySelectorAll("video")].some(
          (video) => video.videoWidth > 0 && video.currentTime > 0,
        ),
      );
      await sender
        .getByRole("region", { name: "Room call" })
        .getByRole("button", { name: stop, exact: true })
        .click();
      await receiver.waitForFunction(() => !document.querySelector("video"));
    }
  }
  await first
    .locator("footer")
    .getByRole("button", { name: "Mute microphone", exact: true })
    .click();
  const peerMuted = second.getByText("Microphone muted", { exact: true }).first();
  await peerMuted.waitFor({ state: "attached" });
  await waitForAudio(second, false);
  await first
    .getByRole("region", { name: "Room call" })
    .getByRole("button", { name: "Unmute microphone", exact: true })
    .click();
  await peerMuted.waitFor({ state: "detached" });
  await waitForAudio(second, true);
  for (const page of participants) {
    await page
      .getByRole("region", { name: "Current call" })
      .getByRole("button", { name: "Leave call" })
      .click();
    await page.getByRole("button", { name: "Room call", exact: true }).waitFor();
  }
} finally {
  await browser.close();
}

async function waitForAudio(page, audible) {
  await page.waitForFunction(
    async (audible) => {
      const audio = [...document.querySelectorAll("audio")].find(
        (el) => el.srcObject?.getAudioTracks().length,
      );
      if (!audio) return false;
      const context = new AudioContext();
      try {
        const meter = context.createAnalyser();
        context.createMediaStreamSource(audio.srcObject).connect(meter);
        await context.resume();
        const samples = new Float32Array(meter.fftSize);
        for (let i = 0; i < 20; i++) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          meter.getFloatTimeDomainData(samples);
          if (Math.max(...samples) > 0.001) return audible;
        }
        return !audible;
      } finally {
        await context.close();
      }
    },
    audible,
    { timeout: 60000 },
  );
}
