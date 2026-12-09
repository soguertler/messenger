import assert from "node:assert/strict";
import { test, after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const widgetOrigin = "https://widget.test";
const hostOrigin = "https://host.test";
const duration = 20;
let browser;

before(async () => {
  const executablePath = process.env["PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH"];
  browser = await chromium.launch({
    ...(executablePath && { executablePath }),
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
});

after(async () => {
  await browser?.close();
});

function matrixHost(origin) {
  const room_id = "!room:test";
  const viewers = new Map();
  const history = [];
  let request = 0;
  let delay = 0;
  let hideHistory = false;
  const waitingForCapabilities = new Set();
  let holdCapabilities = false;

  let delayedLeavesEnabled = false;
  const delayedLeaves = new Map();
  const restartedLeaves = [];

  function send(frame, action, data = {}) {
    frame.postMessage(
      { api: "toWidget", widgetId: "watch", requestId: String(++request), action, data },
      origin,
    );
  }

  window.addEventListener("message", ({ origin: senderOrigin, data, source }) => {
    if (senderOrigin !== origin || !viewers.has(source) || data?.widgetId !== "watch") return;
    if (data.api === "toWidget" && data.action === "capabilities" && data.response) {
      const approved = data.response.capabilities.filter(
        (capability) => delayedLeavesEnabled || !capability.startsWith("org.matrix.msc4157."),
      );
      send(source, "notify_capabilities", { approved });
      return;
    }
    if (data.api !== "fromWidget" || data.response) return;
    const reply = (response) => source.postMessage({ ...data, response }, origin);
    switch (data.action) {
      case "content_loaded":
        reply({});
        if (holdCapabilities) waitingForCapabilities.add(source);
        else send(source, "capabilities");
        break;
      case "supported_api_versions":
        reply({ supported_versions: ["org.matrix.msc2871", "org.matrix.msc4039"] });
        break;
      case "org.matrix.msc4039.download_file":
        reply({
          file: new Blob([
            Uint8Array.from(
              atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"),
              (byte) => byte.charCodeAt(0),
            ),
          ]),
        });
        break;
      case "org.matrix.msc2876.read_events":
        reply({
          events: hideHistory
            ? []
            : history.filter((event) => event.type === data.data.type).toReversed(),
        });
        break;
      case "org.matrix.msc4157.update_delayed_event": {
        const { delay_id, action } = data.data;
        const leave = delayedLeaves.get(delay_id);
        if (!leave) {
          reply({ error: { message: "Unknown delayed event" } });
          break;
        }
        clearTimeout(leave.timer);
        if (action === "restart") {
          restartedLeaves.push(leave.event.sender);
          leave.timer = setTimeout(() => leave.emit(), leave.delay);
        } else {
          leave.emit();
        }
        reply({});
        break;
      }
      case "send_event": {
        const event = {
          ...data.data,
          room_id,
          event_id: "$" + ++request,
          origin_server_ts: Date.now(),
          sender: viewers.get(source),
        };
        if (data.data.delay) {
          const delayId = "delayed-" + request;
          const emit = () => {
            delayedLeaves.delete(delayId);
            event.origin_server_ts = Date.now();
            history.push(event);
            for (const viewer of viewers.keys()) send(viewer, "send_event", event);
          };
          const delay = data.data.delay;
          delayedLeaves.set(delayId, { event, delay, emit, timer: setTimeout(emit, delay) });
          reply({ delay_id: delayId });
          break;
        }
        history.push(event);
        const acknowledge = () => reply({ room_id, event_id: event.event_id });
        if (event.type.endsWith(".playback") && delay > 0) setTimeout(acknowledge, delay);
        else acknowledge();
        for (const viewer of viewers.keys())
          if (viewer !== source) send(viewer, "send_event", event);
        break;
      }
    }
  });

  window.host = {
    enableDelayedLeaves() {
      delayedLeavesEnabled = true;
    },
    restartedLeaves() {
      return restartedLeaves;
    },
    disconnect(name) {
      const frame = document.getElementById(name);
      viewers.delete(frame.contentWindow);
      frame.remove();
    },
    holdConnection() {
      holdCapabilities = true;
    },
    releaseConnection() {
      holdCapabilities = false;
      for (const viewer of waitingForCapabilities) send(viewer, "capabilities");
      waitingForCapabilities.clear();
    },
    updateAvatar(name, avatarUrl) {
      for (const viewer of viewers.keys())
        send(viewer, "update_state", {
          state: [
            {
              type: "m.room.member",
              room_id,
              state_key: "@" + name + ":test",
              content: { membership: "join", avatar_url: avatarUrl },
            },
          ],
        });
    },
    add(name) {
      const room = new URL("/", origin);
      room.search = new URLSearchParams({ widgetId: "watch", parentUrl: location.origin });
      room.hash = new URLSearchParams({
        matrix_room_id: room_id,
        matrix_user_id: "@" + name + ":test",
      }).toString();
      const frame = document.createElement("iframe");
      frame.id = name;
      frame.width = "700";
      frame.height = "600";
      frame.sandbox =
        "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox";
      frame.allow = "autoplay; clipboard-write; fullscreen";
      frame.src = room.href;
      document.body.append(frame);
      viewers.set(frame.contentWindow, "@" + name + ":test");
    },
    reopen(name) {
      const frame = document.getElementById(name);
      viewers.delete(frame.contentWindow);
      const replacement = frame.cloneNode();
      frame.replaceWith(replacement);
      viewers.set(replacement.contentWindow, "@" + name + ":test");
    },
    sentTypes() {
      return [...new Set(history.map((event) => event.type))];
    },
    disableHistory() {
      hideHistory = true;
    },
    delayPlayback(milliseconds) {
      delay = milliseconds;
    },
    playback() {
      return history
        .filter((event) => event.type.endsWith(".playback"))
        .map((event) => event.content);
    },
  };
}

function silentWave() {
  const rate = 8000;
  const samples = duration * rate;
  const wave = Buffer.alloc(44 + samples);
  wave.write("RIFF", 0);
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write("WAVEfmt ", 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(rate, 24);
  wave.writeUInt32LE(rate, 28);
  wave.writeUInt16LE(1, 32);
  wave.writeUInt16LE(8, 34);
  wave.write("data", 36);
  wave.writeUInt32LE(samples, 40);
  wave.fill(128, 44);
  return wave;
}

async function fixture(t) {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const dist = new URL("../dist/", import.meta.url);
  await page.route(widgetOrigin + "/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const file = pathname === "/" ? "index.html" : pathname.slice(1);
    return route.fulfill({ path: fileURLToPath(new URL(file, dist)) });
  });
  const wave = silentWave();
  await page.route("https://media.test/**", (route) => {
    const headers = { "Accept-Ranges": "bytes" };
    const start = /^bytes=(\d+)-/.exec(route.request().headers()["range"] ?? "")?.[1];
    if (!start) return route.fulfill({ contentType: "audio/wav", body: wave, headers });
    return route.fulfill({
      status: 206,
      contentType: "audio/wav",
      headers: { ...headers, "Content-Range": `bytes ${start}-${wave.length - 1}/${wave.length}` },
      body: wave.subarray(Number(start)),
    });
  });
  await page.route(hostOrigin + "/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><body><script>(${matrixHost.toString()})(${JSON.stringify(widgetOrigin)})</script>`,
    }),
  );
  await page.goto(hostOrigin);
  return { page, errors };
}

async function addMedia(frame, url) {
  await frame.getByRole("textbox", { name: "Media URL or queue search" }).fill(url);
  await frame.getByRole("button", { name: "Add to queue" }).click();
}

void test("opens and copies the original media link from the sandboxed queue", async (t) => {
  const { page, errors } = await fixture(t);
  const url = "https://media.test/audio.wav?example=1#start";
  await page
    .context()
    .route("https://media.test/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>Media source</title>" }),
    );
  await page.evaluate(() => window.host.add("alice"));
  const frame = page.frameLocator("#alice");
  await addMedia(frame, url);
  await frame.getByRole("button", { name: `Copy link for ${url}` }).click();
  const copyStatus = frame.getByRole("region", { name: "Queue" }).getByRole("status");
  assert.equal(await copyStatus.textContent(), "Link copied.");
  await page.context().grantPermissions(["clipboard-read"], { origin: hostOrigin });
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), url);

  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    frame.getByRole("link", { name: `Open link for ${url}` }).click(),
  ]);
  await popup.waitForURL(url);
  assert.equal(await popup.evaluate(() => window.opener), null);
  await popup.close();
  assert.deepEqual(errors, []);
});

void test("shares speed while volume, captions, and fullscreen stay local", async (t) => {
  const { page, errors } = await fixture(t);
  await page.evaluate(() => {
    window.host.add("alice");
    window.host.add("bob");
  });
  const alice = page.frameLocator("#alice");
  const bob = page.frameLocator("#bob");
  await addMedia(alice, "https://media.test/audio.wav");
  await bob.getByRole("button", { name: "Pause for room" }).waitFor();

  const aliceVideo = alice.locator("video");
  const bobVideo = bob.locator("video");
  const [screen, controls, footer] = await Promise.all(
    [".screen", ".controls", ".viewer-row"].map((selector) =>
      alice.locator(selector).evaluate((element) => element.getBoundingClientRect().toJSON()),
    ),
  );
  assert.ok(screen.height >= 300, `Expected a full-height player, got ${screen.height}px`);
  assert.ok(controls.bottom <= footer.top && footer.top - controls.bottom <= 12);
  const [seekCenter, volumeCenter] = await Promise.all(
    ["Seek for room", "Volume"].map((name) =>
      alice.getByRole("slider", { name, exact: true }).evaluate((slider) => {
        const { top, height } = slider.getBoundingClientRect();
        return top + height / 2;
      }),
    ),
  );
  assert.ok(Math.abs(seekCenter - volumeCenter) < 1);
  const overlapping = await bob.getByRole("list", { name: "In the widget" }).evaluate((list) => {
    const [first, second] = [...list.children].map((item) => item.getBoundingClientRect());
    return second.left < first.right && second.left > first.left;
  });
  assert.equal(overlapping, true);

  const volume = alice.getByRole("slider", { name: "Volume" });
  await volume.fill("0.5");
  assert.ok(Math.abs((await aliceVideo.evaluate((video) => video.volume)) - 1 / 11) < 0.001);
  await alice.getByRole("button", { name: "Mute", exact: true }).click();
  assert.equal(await aliceVideo.evaluate((video) => video.muted), true);
  assert.equal(await bobVideo.evaluate((video) => video.muted), false);
  await alice.getByRole("button", { name: "Unmute", exact: true }).click();
  assert.equal(await volume.inputValue(), "0.5");

  await aliceVideo.evaluate((video) => {
    video.addTextTrack("subtitles", "English", "en");
  });
  await alice.getByLabel("Player settings", { exact: true }).click();
  await alice.getByRole("checkbox", { name: "Subtitles" }).check();
  assert.equal(await aliceVideo.evaluate((video) => video.textTracks[0].mode), "showing");
  await alice.getByRole("combobox", { name: "Playback speed" }).selectOption("1.5");
  await bobVideo.evaluate((video) => {
    if (video.playbackRate === 1.5) return;
    return new Promise((resolve) => video.addEventListener("ratechange", resolve, { once: true }));
  });
  assert.equal(await bobVideo.evaluate((video) => video.playbackRate), 1.5);

  await alice.getByRole("button", { name: "Fullscreen", exact: true }).click();
  await alice.getByRole("button", { name: "Exit fullscreen" }).click();
  await alice.getByRole("button", { name: "Fullscreen", exact: true }).waitFor();
  assert.deepEqual(errors, []);
});

void test("uses current Matrix member state for viewer and queue avatars", async (t) => {
  const { page, errors } = await fixture(t);
  await page.evaluate(() => window.host.add("alice"));
  const frame = page.frameLocator("#alice");
  const viewer = frame.getByRole("list", { name: "In the widget" }).getByTitle("@alice:test", {
    exact: true,
  });
  const viewerIcon = viewer.locator(".viewer-icon");
  await viewerIcon.getByText("AL", { exact: true }).waitFor();
  await addMedia(frame, "https://media.test/audio.wav");
  const queueIcon = frame.getByRole("region", { name: "Queue" }).locator(".viewer-icon");
  await queueIcon.getByText("AL", { exact: true }).waitFor();

  await page.evaluate(() => window.host.updateAvatar("alice", "mxc://test/alice"));
  for (const icon of [viewerIcon, queueIcon]) {
    assert.equal(
      await icon.locator("img").evaluate((image) => image.decode().then(() => image.naturalWidth)),
      1,
    );
  }

  await page.evaluate(() => window.host.updateAvatar("alice", undefined));
  await viewerIcon.getByText("AL", { exact: true }).waitFor();
  await queueIcon.getByText("AL", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
});

void test(
  "refreshes the scheduled leave and lets it expire when the iframe disappears",
  { timeout: 15000 },
  async (t) => {
    const { page, errors } = await fixture(t);
    await page.clock.install();
    await page.evaluate(() => {
      window.host.enableDelayedLeaves();
      window.host.add("alice");
      window.host.add("bob");
    });
    const bob = page.frameLocator("#bob");
    const alice = bob.getByRole("list", { name: "In the widget" }).getByLabel("@alice:test");
    await alice.waitFor();
    await page.clock.fastForward(30_100);
    await page.waitForFunction(() => window.host.restartedLeaves().includes("@alice:test"));
    await page.evaluate(() => window.host.disconnect("alice"));
    await page.clock.fastForward(31_000);
    await alice.waitFor();
    await page.clock.fastForward(30_000);
    await alice.waitFor({ state: "hidden" });
    assert.deepEqual(errors, []);
  },
);

void test(
  "shows connection progress in the player until the room is ready",
  { timeout: 10000 },
  async (t) => {
    const { page, errors } = await fixture(t);
    await page.evaluate(() => {
      window.host.holdConnection();
      window.host.add("alice");
    });
    const alice = page.frameLocator("#alice");
    const player = alice.getByRole("region", { name: "Room playback" });
    const status = player.getByRole("status");
    await status.getByText("Connecting to Matrix").waitFor();
    assert.equal(await alice.getByRole("region", { name: "Queue" }).count(), 0);
    assert.equal(await player.getByText("Nothing playing yet").count(), 0);

    await page.evaluate(() => window.host.releaseConnection());
    await player.getByText("Nothing playing yet").waitFor();
    await alice.getByRole("region", { name: "Queue" }).waitFor();
    assert.equal(await status.count(), 0);
    assert.deepEqual(errors, []);
  },
);

void test(
  "queue updates synchronize and a late joiner and reopened widget restore playback",
  { timeout: 20000 },
  async (t) => {
    const { page, errors } = await fixture(t);
    await page.evaluate(() => window.host.add("alice"));
    const alice = page.frameLocator("#alice");
    const first = "https://media.test/first.wav";
    const second = "https://media.test/second.wav";
    await addMedia(alice, first);
    await alice.getByRole("button", { name: "Pause for room" }).waitFor();
    await addMedia(alice, second);
    await alice.locator(".queue-item").first().getByText(second, { exact: true }).waitFor();
    assert.equal(await alice.locator("video").getAttribute("src"), first);
    await alice.locator(".queue-item").filter({ hasText: second }).click();
    const player = alice.locator(`video[src="${second}"]`);
    await player.waitFor();
    await alice.getByRole("button", { name: "Pause for room" }).waitFor();

    const playbackPane = alice.getByRole("region", { name: "Room playback" });
    const paneWidth = () =>
      playbackPane.evaluate((element) => element.getBoundingClientRect().width);
    const expandedWidth = await paneWidth();
    await alice.getByRole("button", { name: "Hide queue" }).click();
    await alice.getByRole("region", { name: "Queue" }).waitFor({ state: "hidden" });
    assert.ok((await paneWidth()) > expandedWidth);
    await alice.getByRole("button", { name: "Show queue" }).click();
    await alice.getByRole("region", { name: "Queue" }).waitFor();

    // Let playback advance before Bob has a widget iframe or local cache.
    await player.evaluate(
      (video) =>
        new Promise((resolve) => {
          const check = () => {
            if (video.currentTime < 1.5) return;
            video.removeEventListener("timeupdate", check);
            resolve();
          };
          video.addEventListener("timeupdate", check);
          check();
        }),
    );
    assert.deepEqual((await page.evaluate(() => window.host.sentTypes())).sort(), [
      "io.github.soguertler.poryzwatch.playback",
      "io.github.soguertler.poryzwatch.presence",
      "io.github.soguertler.poryzwatch.queue",
    ]);
    await page.evaluate(() => window.host.add("bob"));
    const bob = page.frameLocator("#bob");
    await bob.getByRole("button", { name: "Pause for room" }).waitFor();
    await bob.locator(".queue-item").first().getByText(second, { exact: true }).waitFor();
    const bobVideo = bob.locator(`video[src="${second}"]`);
    await bobVideo.evaluate(
      (video) =>
        new Promise((resolve) => {
          const check = () => {
            if (video.seeking || video.paused || video.currentTime < 1) return;
            video.removeEventListener("timeupdate", check);
            resolve();
          };
          video.addEventListener("timeupdate", check);
          check();
        }),
    );
    assert.ok(
      Math.abs(
        (await player.evaluate((video) => video.currentTime)) -
          (await bobVideo.evaluate((video) => video.currentTime)),
      ) < 1.5,
    );

    await alice.getByRole("button", { name: "Pause for room" }).click();
    await bob.getByRole("button", { name: "Play for room" }).waitFor();
    const paused = (await page.evaluate(() => window.host.playback())).at(-1).position;
    await alice.getByRole("button", { name: `Move ${first} up` }).click();
    await bob.locator(".queue-item").first().getByText(first, { exact: true }).waitFor();
    await alice.getByRole("button", { name: `Remove ${first}` }).click();
    await alice
      .getByRole("region", { name: "Queue" })
      .getByText(first, { exact: true })
      .waitFor({ state: "hidden" });
    await page.evaluate(() => {
      window.host.disableHistory();
      window.host.reopen("alice");
    });
    await alice.getByRole("button", { name: "Play for room" }).waitFor();
    await player.evaluate(
      (video) =>
        new Promise((resolve) => {
          if (video.currentTime > 1 && !video.seeking) resolve();
          else video.addEventListener("seeked", resolve, { once: true });
        }),
    );
    const restored = await player.evaluate((video) => ({
      time: video.currentTime,
      paused: video.paused,
    }));
    assert.equal(restored.paused, true);
    assert.ok(Math.abs(restored.time - paused) < 0.3);
    assert.equal(
      await alice.getByRole("region", { name: "Queue" }).getByText(first, { exact: true }).count(),
      0,
    );
    await alice.getByRole("button", { name: "Play for room" }).click();
    await bob.getByRole("button", { name: "Pause for room" }).waitFor();
    await alice.getByRole("button", { name: `Remove ${second}` }).click();
    await alice.getByText("Nothing playing yet").waitFor();
    await bob.getByText("Nothing playing yet").waitFor();
    await page.evaluate(() => window.host.reopen("alice"));
    await alice.getByText("Nothing playing yet").waitFor();
    await addMedia(alice, second);
    await bob.getByRole("button", { name: "Pause for room" }).waitFor();
    assert.deepEqual(errors, []);
  },
);

void test(
  "keeps the seek thumb in place until Matrix acknowledges the change",
  { timeout: 15000 },
  async (t) => {
    const { page, errors } = await fixture(t);
    await page.evaluate(() => window.host.add("alice"));
    const alice = page.frameLocator("#alice");
    await addMedia(alice, "https://media.test/first.wav");
    await alice.getByRole("button", { name: "Pause for room" }).waitFor();
    await page.evaluate(() => window.host.delayPlayback(650));
    const slider = alice.getByRole("slider", { name: "Seek for room" });
    await slider.press("End");
    assert.equal(Number(await slider.inputValue()), duration);
    assert.equal(await slider.getAttribute("aria-disabled"), "true");
    await alice.getByRole("button", { name: "Play for room" }).waitFor();
    assert.equal(Number(await slider.inputValue()), duration);
    assert.deepEqual(errors, []);
  },
);

function mockYouTube() {
  window.YT = {
    Player: class {
      constructor(frame, { events }) {
        this.state = -1;
        this.time = 0;
        this.frame = frame;
        this.events = events;
        this.onMessage = ({ source, data }) => {
          if (source !== frame.contentWindow || data !== "native-pause") return;
          this.time = 12;
          this.pauseVideo();
        };
        window.addEventListener("message", this.onMessage);
        queueMicrotask(() => events.onReady({ target: this }));
      }

      destroy() {
        window.removeEventListener("message", this.onMessage);
      }

      getPlayerState() {
        return this.state;
      }
      getCurrentTime() {
        return this.time;
      }
      getDuration() {
        return 120;
      }
      setVolume() {
        return this;
      }
      getPlaybackRate() {
        return this.rate ?? 1;
      }
      getAvailablePlaybackRates() {
        return [1, 1.5, 2];
      }
      setPlaybackRate(rate) {
        this.rate = rate;
      }
      mute() {}
      unMute() {}
      getOptions() {
        return ["captions"];
      }
      getOption(_module, option) {
        return option === "tracklist" ? [{ languageCode: "en" }] : (this.caption ?? {});
      }
      setOption(_module, _option, track) {
        this.caption = track;
        this.frame.dataset["subtitle"] = track.languageCode ?? "";
      }
      seekTo(time) {
        this.time = time;
        if (this.state === 2) this.frame.dataset["pausedAt"] = String(time);
      }
      cueVideoById({ startSeconds }) {
        if (this.state === 1) this.frame.dataset["recuedDuringPlayback"] = "true";
        this.time = startSeconds;
      }

      playVideo() {
        this.change(1);
      }
      pauseVideo() {
        setTimeout(() => this.change(2), 80);
      }

      change(state) {
        if (state === this.state) return;
        this.state = state;
        queueMicrotask(() => this.events.onStateChange({ data: state, target: this }));
      }
    },
  };
  window.onYouTubeIframeAPIReady();
}

void test(
  "loads YouTube metadata and shares native pause without echoing remote controls",
  { timeout: 15000 },
  async (t) => {
    const { page, errors } = await fixture(t);
    const id = "LoLYw--s-5w";
    const title = "A YouTube test video";
    const thumbnail = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    const requestedUrls = [];
    await page.route("https://www.youtube.com/oembed?**", (route) => {
      requestedUrls.push(new URL(route.request().url()).searchParams.get("url"));
      return route.fulfill({
        headers: { "Access-Control-Allow-Origin": widgetOrigin },
        json: { title: " " + title + " ", thumbnail_url: thumbnail },
      });
    });
    await page.route(thumbnail, (route) =>
      route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=",
          "base64",
        ),
      }),
    );
    await page.route("https://www.youtube.com/iframe_api", (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: `(${mockYouTube.toString()})();`,
      }),
    );
    await page.route(`https://www.youtube-nocookie.com/embed/${id}?**`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<button onclick=\"parent.postMessage('native-pause', 'https://widget.test')\">Native pause</button>",
      }),
    );
    await page.evaluate(() => {
      window.host.add("alice");
      window.host.add("bob");
    });
    const alice = page.frameLocator("#alice");
    const bob = page.frameLocator("#bob");
    const url = `https://youtu.be/${id}?si=shared`;
    await addMedia(alice, url);
    const card = alice.getByRole("region", { name: "Queue" }).locator(".queue-item");
    await card.getByText(title, { exact: true }).waitFor();
    assert.equal(await card.locator("img").getAttribute("src"), thumbnail);
    assert.ok(requestedUrls.length > 0);
    assert.ok(requestedUrls.every((value) => value === `https://www.youtube.com/watch?v=${id}`));

    await bob.getByRole("button", { name: "Pause for room" }).waitFor();
    await alice.getByLabel("Player settings", { exact: true }).click();
    const subtitles = alice.getByRole("checkbox", { name: "Subtitles" });
    await subtitles.check();
    await alice.locator('.screen iframe[data-subtitle="en"]').waitFor();
    await subtitles.uncheck();
    await alice.locator('.screen iframe[data-subtitle=""]').waitFor();
    await alice.getByRole("slider", { name: "Volume" }).press("ArrowLeft");
    await alice
      .frameLocator(".screen iframe")
      .getByRole("button", { name: "Native pause" })
      .click();
    await bob.getByRole("button", { name: "Play for room" }).waitFor();
    await alice.getByRole("button", { name: "Play for room" }).waitFor();
    const playback = await page.evaluate(() => window.host.playback());
    assert.deepEqual(
      playback.map((snapshot) => snapshot.playing),
      [true, false],
    );
    assert.ok(playback.every((snapshot) => snapshot.source === url));
    assert.equal(playback.at(-1).position, 12);
    await bob.locator('.screen iframe[data-paused-at="12"]').waitFor();
    assert.equal(
      await bob.locator(".screen iframe").getAttribute("data-recued-during-playback"),
      null,
    );
    assert.deepEqual(errors, []);
  },
);
