# Messenger design principles

Build the messenger as a tree of ordinary React components. A user should be able to replace a room list, message renderer, or call control and keep the rest of the messenger, including its Matrix behavior.

## Choose component boundaries

- Give each parent ownership of its immediate child views. Expose meaningful customization points through an optional `components` object with named `ComponentType<ChildProps>` entries. Set each default in prop destructuring so partial overrides work.
- Choose boundaries a client might reasonably redesign as a unit. A room-list entry or a message sender header qualifies. Keep its labels, timestamps, and layout markup together until they need independent behavior.
- To customize a descendant, wrap its nearest parent and pass the replacement there. Forward the parent's other props and component overrides. For example, a custom sidebar can render `<Sidebar {...props} components={{ ...props.components, RoomList: MyRoomList }} />`. The workspace only needs to know about the sidebar.
- Keep built-in feature views under `packages/app/src/components/default`, organized by their place in the UI. Use regular names such as `Room` and `Timeline`. Give a feature with children a folder and an `index.tsx` entry point. Use `@/` for imports within the app.

## Keep globals small

Use `MessengerGlobals` for primitives shared across features, such as buttons, inputs, user avatars, and room icons. Read them with `useMessengerComponents()` where they render. A parent needs a local override only when that particular usage has its own customization contract.

Use the shared shadcn primitives for standard controls, including Switch, Select, Tabs, Dialog, and Popover. Install missing primitives through `just shadcn add <component>` and import them from `@messenger/shadcn/ui`. Use Lucide icons and the semantic Tailwind tokens in `packages/shadcn/src/styles.css`. Shared surfaces, dividers, and interactive states should use the same tokens across panels.

## Put behavior where it can be reused

Keep Matrix operations in the Rust SDK bindings and expose typed methods through `@messenger/bindings/client`. Validate data at that boundary. Keep pure transformations and browser services in the app's `lib` directory. Use hooks for React state, subscriptions, retries, and cleanup.

Pass views the state and actions needed to render and interact. In the default app, `Workspace` owns `useRoomCall` and passes `CallControls` to the room and sidebar footer. A standalone `Room` can own its call session. Replacing a call view preserves the existing session.

## Persist account state in the worker

- Keep the OPFS SQLite database and action consumer in the app state worker. React subscribes to room snapshots and requests changes through the typed worker client.
- Store rooms, invites, and timeline events in separate account-scoped SQLite tables. Update changed rows and skip unchanged room lists. Keep Matrix event content as JSON because its fields depend on the event type.
- Write durable Matrix actions to the account outbox before running them. Reply as soon as the action is settled, and release the account lock between actions so other tabs can collect results. Reuse the outbox ID as the Matrix transaction ID for message sends. An interrupted action without a safe replay path needs an explicit retry.
- Use `readMessengerPreference` and `writeMessengerPreference` for browser-wide UI preferences such as theme. These JSON values are available before login and survive sign-out. Keep account-specific selections under the account store so they are cleared on sign-out.
- Keep active-session discovery, account preferences, and pending sign-out cleanup in the worker. Use browser storage only to import existing data. The Matrix SDK keeps its own crypto store. Keep recovery keys out of the outbox, and purge the SQLite rows for the account on sign-out.
- Keep WebRTC capture and rendering in the tab. Route Matrix call operations and widget messages through the worker. Live call and iframe sessions end with the tab.

## Work on calls and widgets

- Selecting a video room in the room list joins its call. Keep the session and its mounted video-room view in the workspace while users browse other rooms so live widget iframes survive navigation. The video-room view owns the resizable chat panel and its narrow-screen overlay. Use the shared resizable primitives for split panes.
- `CallStatus` owns tile focus and the selected widgets for the call view. The call stage renders those tiles, and the room settings own widget registration. Closing a widget tile removes it from the call view. Room-wide removal happens in settings.
- A new widget needs an explicit **Load widget** action. Remember that choice by account store, room, widget ID, and URL, including separate grants for widget events and room messages. Existing widget-event grants leave room messages off. Reopening its tile can reuse the saved choice. Fetch a widget favicon only after loading is authorized. Reuse account-scoped cached icons in previews and clear them on sign-out. The widget icon service worker serves cached images without contacting widget origins.
- Keep the widget iframe bridge in `packages/app/src/lib/call/widget.ts` and capability checks in `packages/bindings/src/widgets.rs`. Validate message origin, iframe source, and widget ID before handling requests. Keep both grants opt-in and scope history and media reads to the permitted room and widget. Room-message access grants reads for specific message types and posting notice replies.
- Keep the soundboard anchored to its trigger with the shared Popover. The call volume popover controls overall output. Remote participant tiles own the context menu for voice volume, voice mute, and soundboard mute. Sound uploads generate an internal pack key and display a name. Emoji shortcodes are entered by users for typing into messages.
- Soundboard packets require authenticated decryption in encrypted calls. The LiveKit patch sets the outgoing GCM flag and restores it after successful decryption when a sender omitted it. Run `pnpm -F @messenger/app test:call-soundboard` before updating LiveKit or removing the patch.
- Standalone widgets live in `packages/widgets/` and are deployed separately. Changes to their event types or history requests may also need updates in the Messenger widget host. Use [the PoryZwatch README](packages/widgets/poryzwatch/README.md) for the development server and test setup.

## Extend the timeline through renderers

Register event renderers by Matrix event type. Use `DefaultEventType` for built-ins and string keys for additional types. Leave unknown events hidden unless a caller supplies a fallback.

Let the timeline group consecutive events. A renderer declares its grouping fields, such as event type for membership updates or event type plus sender for messages. Keep each original message ID available inside a group so edits, reactions, and actions still target the correct message.

Use a renderer registration's `shouldRender` predicate to skip known events that have no visible content, such as call membership refreshes. Apply it before grouping so a hidden event produces neither a row nor a date separator. Keep the raw events available to the debug timeline.

## Keep media previews and sign-out bounded

- Prefer thumbnails for automatic attachment previews. Enforce the byte limit while streaming and abort the request when the preview unmounts. Large originals require an explicit load or download action. Keep encrypted attachment decoding at the bindings boundary.
- Sign-out clears local credentials and closes account views across tabs even when the homeserver cannot confirm revocation. Include new account-scoped browser data in sign-out cleanup alongside the SDK's IndexedDB databases and remembered widget permissions.

## Check the change

Run `just fmt` after editing and `just test lint` to build, typecheck, and lint. When changing a customization boundary, check both the built-in view and a partial override. The [README](README.md) contains working composition and renderer examples.

Use `pnpm -F @messenger/app test:call-media` for microphone behavior and `pnpm -F @messenger/app test:call-voice-output` for participant volume and mute controls. Use the README's two-account `test:room-call` setup for encrypted calls. The full check includes PoryZwatch unit tests. Run `pnpm -F @messenger/app test:call-widget-navigation` for widget permissions and iframe lifetime. Run `pnpm -F @messenger/poryzwatch test:browser` with Chromium for widget playback and Matrix-host interactions.
