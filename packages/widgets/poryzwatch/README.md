# PoryZwatch

PoryZwatch is a Matrix room widget for YouTube videos and direct HTTPS audio
or video files supported by the browser. The room shares the media link, play
and pause, and the seek position. You can add links to the shared queue, reorder
them, and see who added each link and who has the widget open. Joining viewers
load the current media and catch up to the shared timestamp. Volume is local. If autoplay is blocked, click the
YouTube player or select **Resume here** for a direct media file.

## Build and install

The Messenger container bundles PoryZwatch at `/widgets/poryzwatch/`. For a
standalone deployment, run `pnpm -F @messenger/poryzwatch build` and serve this
package's `dist` directory. Serve the widget over HTTPS on an origin separate
from Messenger. Add its URL in room settings, open it in a call, and grant
room access. See the [Messenger container setup](../../../README.md#container).

For another Matrix widget host, configure the widget, room, and user ID
substitutions in the widget URL. Messenger supplies them automatically. A URL
template for a host that expands the standard variables is:

```text
https://widgets.example.com/watch-together/?widgetId=$matrix_widget_id&roomId=$matrix_room_id&userId=$matrix_user_id&displayName=$matrix_display_name
```

The host must grant send and receive capabilities for the
`playback`, `queue`, and `presence` events under
`io.github.soguertler.poryzwatch` in the current room. Encrypted rooms and late-join
history depend on the client's widget event support.

## Playback sync

Each change sends a custom Matrix timeline message with a complete playback
snapshot scoped to the widget ID. The widget listens for live changes while
reading up to 50 playback events and 250 queue changes from room history.
The widget also keeps the recent queue and playback state in this browser for the
current Matrix account, room, and widget. Messenger can restore events it can decrypt
from recent encrypted room history. Controls work while history is unavailable. The widget announces viewer presence
when opened and refreshes it every 30 seconds. When the client and homeserver
support delayed events, it refreshes a server-scheduled leave that fires after 60
seconds without a refresh. Messenger uses this in unencrypted rooms. Otherwise,
viewers expire locally after 90 seconds. Closing normally also signals a leave
when the host can receive it.
Viewer avatars appear beside queue items and in the header when the host grants
room-member state and media download access. Initials appear when an avatar is
unavailable.
Viewers fetch media directly from its provider. Full media URLs and presence
messages are included in room history.

Run `just dev-poryzwatch` for the Vite development server.

## Tests

Run `pnpm -F @messenger/poryzwatch test` for the unit tests. For browser tests,
install Chromium with `pnpm -F @messenger/poryzwatch exec playwright-core install chromium`
and run `pnpm -F @messenger/poryzwatch test:browser`. Set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to use an existing Chromium installation.
The browser suite uses a mock Matrix host and mocked YouTube endpoints.
