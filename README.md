# Matrix messenger

Install rustup, wasm-pack, pnpm, and just. Run `just install` and `just dev`. The app builds its WebAssembly bindings before starting Vite. Open the printed URL and sign in to an HTTPS Matrix homeserver that supports password login and browser requests.

The browser loads the Matrix Rust SDK on sign-in or session restoration. The SDK connects directly to the homeserver and keeps its state and encryption store in IndexedDB. Session credentials persist in local storage until sign-out, so reopening the app in the same browser profile restores the same Matrix device. After a reload, the app restores the selected room and shows its cached timeline while it syncs. The account’s SQLite store keeps recent history and up to 48 older pages for five minutes. The worker also keeps a bounded in-memory cache for downloaded media previews and pack assets.

When a message cannot be decrypted, the SDK attempts to fetch its room key from the account’s available key backup. The timeline retries unresolved encrypted events with backoff. Live timeline events arrive through the existing room sync. Opening a room, scrolling into older history, and recovering a sync gap use the history endpoint.

## Container

```sh
docker build -t messenger .
docker run --rm -p 8080:80 messenger
```

Open http://localhost:8080. For deployment on a non-localhost origin, serve Messenger behind HTTPS so browser storage and call media work. The GitHub Actions workflow publishes `ghcr.io/<owner>/<repository>:latest` and a commit-specific `sha-<commit>` tag on pushes to `main`.

The container accepts HTTP/1.1 and cleartext HTTP/2 (h2c) on port 80. Enable HTTP/2 on the HTTPS reverse proxy to use it for browser connections.

Host PoryZwatch on a separate HTTPS origin and register its URL in room settings. See the [standalone widget build instructions](packages/widgets/poryzwatch/README.md#build-and-install).

## Matrix client

Import `MatrixClient` from `@messenger/bindings/client` to use the Rust SDK from TypeScript. The wrapper initializes WebAssembly on login or restore and validates room lists and history pages as they cross the binding boundary.

```ts
import { MatrixClient, type Credentials } from "@messenger/bindings/client";

async function openRoom(credentials: Credentials, store: string, roomId: string) {
  const client = await MatrixClient.login(credentials, store);
  await client.syncRooms();
  const { events, older } = await client.historyPage(roomId);
  return { client, events, older };
}
```

Pass the `older` token to `historyPage(roomId, older)` for the preceding page when the token is available. Custom events retain their Matrix type and content. Media methods return browser `Blob` objects.

## Customize the tree

Each parent accepts its immediate child views in an optional `components` object. For example, `Sidebar` accepts `RoomList`, and `Room` accepts `Layout`, `Header`, `Timeline`, `MessageInput`, and `Settings`. Each prop defaults to the corresponding built-in component.

To customize a sidebar for the messenger, compose the defaults at the relevant boundaries:

```tsx
import {
  Messenger,
  Workspace,
  Sidebar,
  type WorkspaceProps,
  type SidebarProps,
} from "@messenger/app";
import { MyRoomList } from "./my-room-list";

function MySidebar(props: SidebarProps) {
  return <Sidebar {...props} components={{ ...props.components, RoomList: MyRoomList }} />;
}

function MyWorkspace(props: WorkspaceProps) {
  return <Workspace {...props} components={{ ...props.components, Sidebar: MySidebar }} />;
}

export function App() {
  return <Messenger components={{ Workspace: MyWorkspace }} />;
}
```

`MessengerGlobals` provides the shared `Button`, `Input`, `Textarea`, `RoomIcon`, and `UserAvatar` components. Set `<MessengerGlobals components={{ UserAvatar: MyAvatar }}>` to use the same avatar in message headers and membership updates. An explicit timeline avatar override takes precedence. Install additional primitives with `just shadcn add <component>`. The CLI uses the Base Nova style configured in `packages/shadcn/components.json`. Icons use Lucide.

Edit the Tailwind `@theme` block in `packages/shadcn/src/styles.css` to change the palette. Semantic utilities such as `bg-primary`, `text-primary-foreground`, and `border-input` work in replacement components too.

## Timeline event renderers

Pass a renderer keyed by the Matrix event's `type` to extend the default timeline. The component receives the event envelope and a ready-to-render `sender` element. Set `components.Sender` on the timeline to customize names and avatars in messages and membership summaries. Membership summaries pass `avatarOnly` for each affected user. The message and encrypted-event renderers accept `components.MessageHeader` to customize how the sender and timestamp appear together. The default sender uses the room member profile and falls back to the Matrix ID and an initial. Use `DefaultEventType.RoomMessage`, `DefaultEventType.RoomMember`, or `DefaultEventType.RoomEncrypted` from `@messenger/app` to override a built-in renderer. Additional event types use plain string keys. Events without a registered renderer are hidden by default. Supply `components.Fallback` to display them.

```tsx
import { Timeline, type EventRendererProps, type TimelineProps } from "@messenger/app";

function TopicEvent({ event }: EventRendererProps) {
  const { topic } = event.content;
  return <p>{typeof topic === "string" ? topic : "Room topic unavailable"}</p>;
}

function MyTimeline(props: TimelineProps) {
  return (
    <Timeline
      {...props}
      components={{
        ...props.components,
        renderers: { ...props.components?.renderers, "m.room.topic": TopicEvent },
      }}
    />
  );
}
```

Register a plain component for individual events. For consecutive events, register the component with a `groupBy` array. All listed fields must match. The renderer receives the first event through its usual props and the rest in `consecutive`. An empty array disables grouping. A different registration or local day starts a new row.

```tsx
import {
  DefaultEventType,
  GroupBy,
  MemberEvent,
  MessageEvent,
  type EventRenderers,
} from "@messenger/app";

const renderers: EventRenderers = {
  [DefaultEventType.RoomMember]: {
    render: MemberEvent,
    groupBy: [GroupBy.EventType],
  },
  [DefaultEventType.RoomMessage]: {
    render: MessageEvent,
    groupBy: [GroupBy.EventType, GroupBy.Sender],
  },
};
```

A grouped registration can also supply `canGroup(previous, next)` to narrow the rule further.

Room messages display Markdown or sanitized Matrix-formatted HTML. Images load the original inline. Other attachments use Matrix thumbnails when supplied. Select **Load file** for a text, audio, or video preview. Use the attachment’s hover or keyboard-accessible download action to open its download dialog. The SDK fetches the media and decrypts encrypted attachments locally.

To add a single action while keeping the built-ins, import `defaultMessageActions` from `@messenger/app` and pass `components={{ ...defaultMessageActions, Bookmark: MyBookmark }}`.

Omitting the toolbar’s `components` prop uses React, Copy, Download, and View source. View source displays the timeline event as indented JSON. Pass `components={{ Bookmark: MyBookmark }}` to show only Bookmark, or `components={{ Copy: CopyAction, Download: MyDownload }}` to keep Copy and replace Download. Each action receives `MessageActionProps` and can return `null` for messages it does not support. A custom action can render `<MessageActionButton icon={Bookmark} label="Bookmark message" onClick={() => bookmark(event)} />` to use the built-in toolbar styling and accessible label. Pass the configured toolbar as `components.MessageActions` on `MessageEvent`. To keep the default download eligibility and filename handling, pass a custom `components.Dialog` to `DownloadAction`.

## Verify

Run `just test` to build the bindings and both application bundles and typecheck the workspace. Use `just generate` to build only the bindings. Run `just fmt` and `just lint` with oxfmt, oxlint, and tsgolint installed.

## Room calls

Select **Room call** in a joined room to publish microphone audio through LiveKit. Use the call panel to mute, turn on your camera, share a screen, or leave. Shared screens appear above participant tiles. RNNoise processes the microphone at 48 kHz. The pinned `matrix-rtc-wasm` crate manages room membership and per-participant keys through the authenticated Matrix Rust SDK session. Encrypted calls require browser support for encoded transforms.

Serve the app and its generated `/room-call/` assets at the origin root over HTTPS. Permit microphone access, AudioWorklet, WebAssembly and WebRTC. MSC calls discover the advertised `m.livekit` SFU and request a token from the homeserver. For room-state compatibility mode, `VITE_MATRIXRTC_AUTH_URL` can override discovery with an HTTPS MatrixRTC authorization service. On homeservers advertising sticky events, the app opens the room-wide `m.call#ROOM` slot used by existing implementations and synchronizes MSC4143 membership through the MSC4354 sticky-events extension. Opening the first slot requires permission to send slot state. The SDK uses expiring membership when a delayed sticky leave is unavailable. Older homeservers use room-state compatibility mode and require participants to be allowed to send `org.matrix.msc3401.call.member`.

Run `pnpm -F @messenger/app test:call-media` with Playwright Chromium installed or `CHROMIUM_PATH` set to a Chromium executable. The test exercises microphone replacement, noise attenuation, mute and capture cleanup.

For a two-account encrypted call, run `pnpm -F @messenger/app test:room-call`. Set `CALL_TEST_APP` and `CALL_TEST_HOMESERVER` to the app and homeserver URLs, `CALL_TEST_ROOM` to the unique display name of an encrypted room both accounts have joined, and `CALL_TEST_USER_A`, `CALL_TEST_PASSWORD_A`, `CALL_TEST_USER_B` and `CALL_TEST_PASSWORD_B` to their credentials. The test signs in through the messenger and checks decoded remote microphone audio for both participants, mute, camera and screen-share playback, and hang-up.

The two-account test prints browser timings for each join. To measure Matrix membership with a simulated homeserver, build the bindings with `just generate-dev` and run `pnpm -F @messenger/app test:call-join-timing`. A phase with a start mark and no corresponding duration was still pending when the test collected timings.

MatrixRTC defines room-scoped sessions and participant membership. The LiveKit transport defines SFU authorization and WebRTC media exchange. See [MSC4143, MatrixRTC](https://github.com/matrix-org/matrix-spec-proposals/blob/main/proposals/4143-matrix-rtc.md) and [MSC4195, LiveKit transport for MatrixRTC](https://github.com/matrix-org/matrix-spec-proposals/blob/main/proposals/4195-matrixrtc-livekit.md).

The room header’s **Debug timeline events** button displays each loaded timeline event independently, including edits and reactions. A custom timeline fallback renderer also applies in debug mode.
