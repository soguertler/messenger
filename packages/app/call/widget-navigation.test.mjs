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
          ready(false, {});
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
        const widget = { id: "widget", url: "https://widget.test/page", waitForLoad: false, name: "Widget fixture" };
        const snapshot = { joinedRooms: rooms, invites: [], synced: true };
        window.widgetSessions = { opened: 0, closed: 0 };
        let savedPermission;
        const client = {
          store: "test",
          userId: "@alice:test",
          subscribeRooms: () => () => {},
          getRooms: () => snapshot,
          async *timelineUpdates() {},
          roomWidgets: async () => ({ widgets: [widget], canEdit: false }),
          widgetPermission: async (_room, _id, _url, permission) => {
            if (permission) savedPermission = permission;
            return savedPermission;
          },
          roomWidgetUrl: async (_room, _widget, url) => url,
          startRoomWidget: async (_room, _widget, roomEvents, roomMessages) => {
            window.widgetPermissions = { roomEvents, roomMessages };
            window.widgetSessions.opened++;
            const ended = Promise.withResolvers();
            return {
              receive: () => ended.promise,
              send() {},
              close() { window.widgetSessions.closed++; ended.resolve(); },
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
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error(error));
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(30000);
  let loads = 0;
  await page.route("https://widget.test/page*", (route) => {
    if (route.request().isNavigationRequest()) loads++;
    return route.fulfill({ contentType: "text/html", body: "<title>Loaded widget</title>" });
  });
  await page.goto(new URL("/widget-test", server.resolvedUrls.local[0]).href);
  await page.getByRole("button", { name: "Video room", exact: true }).click();
  await page.getByRole("button", { name: "Choose widgets" }).click();
  await page.getByRole("button", { name: "Widget fixture", exact: true }).click();
  await page.keyboard.press("Escape");
  const events = page.getByRole("switch", { name: "Allow room widget events" });
  const messages = page.getByRole("switch", { name: "Allow room messages" });
  assert.equal(await events.getAttribute("aria-checked"), "false");
  assert.equal(await messages.getAttribute("aria-checked"), "false");
  await events.press("Space");
  assert.equal(await events.getAttribute("aria-checked"), "true");
  assert.equal(await messages.getAttribute("aria-checked"), "false");
  await page.getByRole("button", { name: "Allow all" }).click();
  assert.equal(await events.getAttribute("aria-checked"), "true");
  assert.equal(await messages.getAttribute("aria-checked"), "true");
  assert.equal(loads, 0);
  await page.getByRole("button", { name: "Load widget" }).click();
  const widget = page.locator('iframe[title="Widget fixture"]');
  await widget.contentFrame().locator("title").waitFor({ state: "attached" });
  assert.deepEqual(await page.evaluate(() => window.widgetPermissions), {
    roomEvents: true,
    roomMessages: true,
  });
  const frame = await widget.elementHandle().then((element) => element.contentFrame());
  await frame.evaluate(() => {
    window.keepAliveMarker = true;
  });
  assert.equal(loads, 1);

  await page.getByRole("button", { name: "Chat room", exact: true }).click();
  await page.getByRole("heading", { name: "Chat room" }).waitFor();
  await widget.waitFor({ state: "hidden" });
  assert.equal(await frame.evaluate(() => window.keepAliveMarker), true);
  assert.deepEqual(await page.evaluate(() => window.widgetSessions), { opened: 1, closed: 0 });

  await page.getByRole("button", { name: "Video room", exact: true }).click();
  await widget.waitFor({ state: "visible" });
  assert.equal(await frame.evaluate(() => window.keepAliveMarker), true);
  assert.equal(loads, 1);

  await page.getByRole("button", { name: "Chat room", exact: true }).click();
  await page.getByRole("button", { name: "Hang up from sidebar" }).click();
  await widget.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => window.widgetSessions.closed > 0), true);

  await page.getByRole("button", { name: "Video room", exact: true }).click();
  await page.getByRole("button", { name: "Choose widgets" }).click();
  await page.getByRole("button", { name: "Widget fixture", exact: true }).click();
  await page.keyboard.press("Escape");
  await widget.contentFrame().locator("title").waitFor({ state: "attached" });
  assert.equal(loads, 2);
} finally {
  await browser.close();
  await server.close();
}
