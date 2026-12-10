import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const root = new URL("../", import.meta.url);
const fixture = fileURLToPath(new URL("widget-navigation-fixture.js", root));
const server = await createServer({
  configFile: false,
  root: fileURLToPath(root),
  oxc: { jsx: { runtime: "automatic" } },
  resolve: { alias: { "@": fileURLToPath(new URL("src", root)) } },
  server: { host: "127.0.0.1", port: 0 },
  plugins: [
    {
      name: "widget-navigation-test",
      enforce: "pre",
      configureServer({ middlewares }) {
        middlewares.use("/widget-test", (_request, response) => {
          response.setHeader("Content-Type", "text/html");
          response.end(
            '<div id="root"></div><script type="module" src="/@vite/client"></script><script type="module" src="/widget-navigation-fixture.js"></script>',
          );
        });
      },
      resolveId(id) {
        if (id === "/widget-navigation-fixture.js") return fixture;
        if (/\/lib\/call\/session(?:\.ts)?$/.test(id)) return "\0widget-test-call";
      },
      load(id) {
        if (id === "\0widget-test-call")
          return `
        export async function runCall({ ready, participants, signal }) {
          participants([{ id: "local", local: true, screen: false, speaking: false, name: "You" }]);
          ready(false, { setOutput() {}, async setMicrophoneMuted() {} });
          await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
        }
      `;
        if (id !== fixture) return;
        return `
        import { createElement, useState } from "react";
        import { createRoot } from "react-dom/client";
        import { Workspace } from "@/components/default/shell/workspace";
        import { Room } from "@/components/default/room";
        import { MessengerSessionContext } from "@/session-context";

        const rooms = [
          { id: "!call:test", name: "Video room", isVideo: true },
          { id: "!chat:test", name: "Chat room" },
        ];
        const widget = { id: "widget", url: "https://widget.test/page", waitForLoad: true, name: "Widget fixture" };
        const snapshot = { joinedRooms: rooms, invites: [], synced: true };
        window.widgetSessions = { opened: 0, closed: 0 };
        let savedPermission;
        const client = {
          store: "test",
          userId: "@alice:test",
          subscribeRooms: () => () => {},
          subscribeNotifications: () => () => {},
          getRooms: () => snapshot,
          async *timelineUpdates() {},
          roomWidgets: async () => ({ widgets: [widget], canEdit: false }),
          widgetPermission: async (_room, _id, _url, permission) => {
            if (permission && window.failPermissionWrite) throw new Error("Storage unavailable");
            if (permission) savedPermission = permission;
            return savedPermission;
          },
          roomWidgetRelations: async (room, eventId, type, from, limit) => {
            window.relationRead = {room, eventId, type, from, limit};
            return {chunk:[{event_id:"$snapshot"}],next_batch:"next-page"};
          },
          roomWidgetState: async (room, type, keys) => {
            window.stateReads = [...(window.stateReads ?? []), {room, type, keys}];
            return [{room_id:room, type, state_key:keys?.[0], content:{documentId:"$existing-board"}}];
          },
          roomWidgetUrl: async (_room, _widget, url) => url,
          widgetTurnServers: async () => ({ username: "test", password: "relay", uris: ["turn:test"], ttl: 60 }),
          uploadWidgetFile: async (file) => "mxc://test/" + await file.text(),
          startRoomWidget: async (_room, _widget, roomEvents, roomMessages, extra) => {
            window.widgetPermissions = { roomEvents, roomMessages, ...extra };
            window.widgetSessions.opened++;
            const ended = Promise.withResolvers();
            const negotiated = Promise.withResolvers();
            let step = 0;
            return {
              receive() {
                step++;
                if (step === 2) return Promise.race([negotiated.promise, ended.promise]);
                if (step > 2) return ended.promise;
                return Promise.resolve(JSON.stringify({
                  api: "toWidget", action: "capabilities", widgetId: "widget", requestId: "initial",
                }));
              },
              send(json) {
                const request = JSON.parse(json);
                if (request.requestId === "history") window.widgetHistoryLimit = request.data.limit;
                if (request.action !== "capabilities") return;
                const requested = [
                  "org.matrix.msc2762.receive.state_event:m.room.name",
                  "org.matrix.msc2762.receive.state_event:net.nordeck.whiteboard#fixture",
                  "org.matrix.msc2762.receive.event:net.nordeck.whiteboard.document.snapshot",
                ];
                negotiated.resolve(JSON.stringify({
                  api: "toWidget", action: "notify_capabilities", widgetId: "widget",
                  data: { approved: roomEvents ? requested : [], requested },
                }));
              },
              close() {
                if (step < 0) return;
                step = -1;
                window.widgetSessions.closed++;
                ended.resolve();
              },
            };
          },
        };
        const roomComponents = {
          Layout: ({ children }) => children,
          Header: ({ room }) => createElement("h1", null, room.name),
          Timeline: () => null,
          MessageInput: () => null,
        };
        const components = {
          Sidebar: ({ select, footer }) => createElement("nav", null,
            ...rooms.map(({ id, name }) => createElement("button", { key: id, onClick: () => select(id) }, name)),
            createElement("button", { onClick: footer.call.toggleCall }, "Hang up from sidebar"),
          ),
          Room: (props) => createElement(Room, {
            ...props,
            components: roomComponents,
          }),
        };
        function App() {
          const [location, go] = useState({ room: "!chat:test" });
          return createElement(MessengerSessionContext.Provider, { value: { client } },
            createElement(Workspace, { components, navigation: { location, go } }),
          );
        }
        createRoot(document.querySelector("#root")).render(createElement(App));
      `;
      },
    },
  ],
});

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  await server.listen();
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error(error));
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(30000);
  let loads = 0;
  await page.route("https://widget.test/page*", (route) => {
    if (route.request().isNavigationRequest()) loads++;
    return route.fulfill({
      contentType: "text/html",
      body: `<title>Loaded widget</title><script>
        const origin = new URL(location.href).searchParams.get("parentUrl");
        const upload = "org.matrix.msc4039.upload_file";
        addEventListener("message", ({data}) => {
          if (data.action === "capabilities") {
            parent.postMessage({...data, response: {capabilities: [upload, "town.robin.msc3846.turn_servers", "org.matrix.msc4039.get_media_config"]}}, origin);
          } else if (data.action === "notify_capabilities") {
            for (const [requestId, room_id] of [["snapshot", undefined], ["foreign-snapshot", "!other:test"]])
              parent.postMessage({
                api:"fromWidget", widgetId:"widget", action:"org.matrix.msc3869.read_relations", requestId,
                data:{room_id, event_id:"$document", rel_type:"m.reference", event_type:"net.nordeck.whiteboard.document.snapshot", limit:Number.MAX_SAFE_INTEGER},
              }, origin);
            parent.postMessage({
              api:"fromWidget", widgetId:"widget", action:"org.matrix.msc2876.read_events", requestId:"history",
              data:{type:"net.nordeck.whiteboard.document.snapshot",limit:Number.MAX_SAFE_INTEGER},
            }, origin);
            for (const [requestId, opts] of [
              ["board", {state_key:true}],
              ["other-key", {state_key:"other"}],
              ["other-room", {state_key:true, room_ids:["!other:test"]}],
            ]) parent.postMessage({
              api: "fromWidget", widgetId: "widget", action: "org.matrix.msc2876.read_events", requestId,
              data: {type:"net.nordeck.whiteboard", ...opts},
            }, origin);
            parent.postMessage({
              api: "fromWidget", widgetId: "widget", action: "watch_turn_servers", requestId: "turn",
            }, origin);
            parent.postMessage({
              api: "fromWidget", widgetId: "widget", action: upload, requestId: "upload",
              data: {file: new Blob(["fixture"], {type: "text/plain"})},
            }, origin);
          } else if (data.requestId === "snapshot") {
            document.body.dataset.snapshot = data.response.chunk[0].event_id;
          } else if (data.requestId === "foreign-snapshot") {
            document.body.dataset.foreignSnapshot = data.response.error ? "denied" : "allowed";
          } else if (data.requestId === "board") {
            document.body.dataset.board = data.response.events?.[0]?.content.documentId;
          } else if (data.requestId === "other-key") {
            document.body.dataset.otherKey = data.response.error ? "denied" : "allowed";
          } else if (data.requestId === "other-room") {
            document.body.dataset.otherRoom = data.response.error ? "denied" : "allowed";
          } else if (data.action === "update_turn_servers") {
            document.body.dataset.relay = data.data.uris.join(",");
          } else if (data.requestId === "upload") {
            document.body.textContent = data.response.content_uri ?? "Upload denied";
          }
        });
      </script><body></body>`,
    });
  });
  await page.goto(new URL("/widget-test", server.resolvedUrls.local[0]).href);
  await page.getByRole("button", { name: "Video room", exact: true }).click();
  await page.getByRole("button", { name: "Choose widgets" }).click();
  await page.getByRole("button", { name: "Widget fixture", exact: true }).click();
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("switch").count(), 0);
  assert.equal(loads, 0);
  await page.getByRole("button", { name: "Load widget" }).click();
  const events = page.getByRole("switch", { name: "Allow room widget events" });
  await events.waitFor({ state: "attached" });
  assert.equal(await events.getAttribute("aria-checked"), "false");
  assert.equal(await page.getByRole("switch", { name: "Allow room messages" }).count(), 0);
  assert.equal(
    await page.getByRole("switch", { name: "Allow room permission changes" }).count(),
    0,
  );
  await events.press("Space");
  assert.equal(await events.getAttribute("aria-checked"), "true");
  await page.getByRole("button", { name: "Allow all" }).click();
  await page.getByRole("button", { name: "Load widget" }).click();
  const widget = page.locator('iframe[title="Widget fixture"]');
  await widget.contentFrame().locator("title").waitFor({ state: "attached" });
  assert.deepEqual(await page.evaluate(() => window.widgetPermissions), {
    roomEvents: true,
    roomMessages: false,
    media: true,
    deviceMessages: false,
    roomPermissions: false,
    identity: false,
    rtc: true,
  });
  await widget.contentFrame().getByText("mxc://test/fixture", { exact: true }).waitFor();
  await widget.contentFrame().locator('body[data-relay="turn:test"]').waitFor();
  await widget
    .contentFrame()
    .locator(
      'body[data-board="$existing-board"][data-other-key="denied"][data-other-room="denied"]',
    )
    .waitFor();
  assert.deepEqual(await page.evaluate(() => window.stateReads), [
    {
      room: "!call:test",
      type: "net.nordeck.whiteboard",
      keys: ["fixture"],
    },
  ]);
  await widget
    .contentFrame()
    .locator('body[data-snapshot="$snapshot"][data-foreign-snapshot="denied"]')
    .waitFor();
  assert.deepEqual(await page.evaluate(() => window.relationRead), {
    room: "!call:test",
    eventId: "$document",
    type: "net.nordeck.whiteboard.document.snapshot",
    from: undefined,
    limit: 50,
  });
  assert.equal(await page.evaluate(() => window.widgetHistoryLimit), 250);
  const frame = await widget.elementHandle().then((element) => element.contentFrame());
  await frame.evaluate(() => {
    window.keepAliveMarker = true;
  });
  assert.equal(loads, 2);

  await page.getByRole("button", { name: "Chat room", exact: true }).click();
  await page.getByRole("heading", { name: "Chat room" }).waitFor();
  await widget.waitFor({ state: "hidden" });
  assert.equal(await frame.evaluate(() => window.keepAliveMarker), true);
  assert.deepEqual(await page.evaluate(() => window.widgetSessions), { opened: 2, closed: 1 });

  await page.getByRole("button", { name: "Video room", exact: true }).click();
  await widget.waitFor({ state: "visible" });
  assert.equal(await frame.evaluate(() => window.keepAliveMarker), true);
  assert.equal(loads, 2);

  await page.getByRole("button", { name: "Chat room", exact: true }).click();
  await page.getByRole("button", { name: "Hang up from sidebar" }).click();
  await widget.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => window.widgetSessions.closed > 0), true);

  await page.getByRole("button", { name: "Video room", exact: true }).click();
  await page.getByRole("button", { name: "Choose widgets" }).click();
  await page.getByRole("button", { name: "Widget fixture", exact: true }).click();
  await page.keyboard.press("Escape");
  await widget.contentFrame().getByText("mxc://test/fixture", { exact: true }).waitFor();
  assert.equal(loads, 3);
  const reopened = await widget.elementHandle().then((element) => element.contentFrame());
  await reopened.evaluate(() => {
    const origin = new URL(location.href).searchParams.get("parentUrl");
    parent.postMessage(
      {
        api: "fromWidget",
        widgetId: "widget",
        action: "org.matrix.msc2974.request_capabilities",
        requestId: "more",
        data: { capabilities: ["org.matrix.msc2762.receive.event:m.room.message#m.text"] },
      },
      origin,
    );
  });
  const permissions = page.getByRole("button", { name: "Widget permissions" });
  assert.equal(await permissions.getAttribute("title"), "Review ungranted permissions");
  await permissions.click();
  await page.getByText("Requested permissions (7)", { exact: true }).click();
  const status = (capability) => page.getByRole("listitem").filter({ hasText: capability });
  await status("org.matrix.msc4039.get_media_config")
    .getByText("Not granted", { exact: true })
    .waitFor();
  await status("org.matrix.msc2762.receive.state_event:m.room.name")
    .getByText("Granted", { exact: true })
    .waitFor();
  await status("org.matrix.msc2762.receive.event:m.room.message#m.text")
    .getByText("Not granted", { exact: true })
    .waitFor();
  assert.equal(await page.getByRole("switch", { name: "Allow room messages" }).count(), 0);

  const media = page.getByRole("switch", { name: "Allow Matrix files" });
  await page.getByText("Matrix files", { exact: true }).click();
  await page.getByText(/Known media links/).waitFor();
  await media.press("Space");
  await page.getByRole("button", { name: "Load widget" }).click();
  await widget.contentFrame().getByText("Upload denied", { exact: true }).waitFor();

  const otherTab = await context.newPage();
  await otherTab.route("https://widget.test/**", (route) => route.fulfill({ body: "" }));
  await otherTab.goto(page.url());
  await otherTab.getByRole("button", { name: "Video room", exact: true }).click();
  await otherTab.getByRole("button", { name: "Choose widgets" }).click();
  await otherTab.getByRole("button", { name: "Widget fixture", exact: true }).click();
  await otherTab.keyboard.press("Escape");
  await otherTab.getByRole("button", { name: "Load widget" }).click();
  await widget.waitFor({ state: "detached" });
  await otherTab.close();
  await page.evaluate(() => {
    window.failPermissionWrite = true;
  });
  await page.getByRole("button", { name: "Load widget" }).click();
  await page.getByRole("alert").filter({ hasText: "Could not save widget permissions" }).waitFor();
  assert.equal(await widget.count(), 0);
} finally {
  await browser.close();
  await server.close();
}
