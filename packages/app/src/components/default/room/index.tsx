import { AttachmentsDialog, ChatDropTarget } from "@/components/default/room/attachments";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@messenger/shadcn/ui";
import { EmojiRoomContext, formatCustomEmoji } from "@/lib/custom-emoji";
import { packItems, shortcodePattern, type PackItem } from "@/lib/media-packs";
import { useMessengerSession } from "@/session-context";
import { useRoomWidgets } from "@/hooks/use-room-widgets";
import { useRoomCall, type CallControls } from "@/hooks/use-room-call";
import { CallStatus, type CallStatusProps } from "@/components/default/room/call/status";
import { RoomLayout, type RoomLayoutProps } from "@/components/default/room/layout";
import { RoomCall, type RoomCallProps } from "@/components/default/room/call";
import { BugIcon, LoaderCircle, MessageSquare, MessageSquareOff, SettingsIcon } from "lucide-react";
import { useMessengerComponents } from "@/globals";
import { Settings, type SettingsProps } from "@/components/default/room/settings";
import { useCallback, useEffect, useId, useRef, useState, type ComponentType } from "react";
import type { Room as MatrixRoom } from "@/lib/types";
import { RoomHeader, type RoomHeaderProps } from "@/components/default/room/header";
import { Composer, type ComposerProps } from "@/components/default/room/composer";

import { Timeline, type TimelineProps } from "@/components/default/room/timeline";
import { useRoomHistory } from "@/hooks/use-room-history";
import { RoomProfilesContext, useRoomProfiles } from "@/hooks/use-room-profiles";

import { VideoRoom, type VideoRoomProps } from "@/components/default/room/video-room";

export interface RoomCallControls extends RoomCallProps {
  controls?: CallControls;
}

export interface RoomProps {
  call?: RoomCallControls;
  room: MatrixRoom | undefined;
  error?: string;
  emptyMessage?: string;
  chatRequest?: object | undefined;
  targetEvent?: string | undefined;
  targetRevision?: number | undefined;
  onClearTarget?: () => void;
  settingsOpen?: boolean;
  onSettingsChange?: (open: boolean) => void;
  components?: {
    Layout?: ComponentType<RoomLayoutProps>;
    VideoRoom?: ComponentType<VideoRoomProps>;
    CallStatus?: ComponentType<CallStatusProps>;
    Call?: ComponentType<RoomCallProps>;
    Settings?: ComponentType<SettingsProps>;
    Header?: ComponentType<RoomHeaderProps>;
    MessageInput?: ComponentType<ComposerProps>;
    Timeline?: ComponentType<TimelineProps>;
  };
}

export function Room(props: RoomProps) {
  if (!props.room)
    return (
      <section className="messenger-room">
        {props.error && <div role="status">{props.error}</div>}
        <div role="status">{props.emptyMessage ?? "No joined rooms loaded"}</div>
      </section>
    );
  if (props.call)
    return <ActiveRoom key={props.room.id} {...props} room={props.room} call={props.call} />;
  return <LocalCallRoom key={props.room.id} {...props} room={props.room} />;
}

function LocalCallRoom(props: RoomProps & { room: MatrixRoom }) {
  const { client } = useMessengerSession();
  const { audio, call } = useRoomCall(client, props.room.id);
  return (
    <>
      <ActiveRoom
        {...props}
        call={{
          state: call.state,
          available: true,
          toggleCall: call.toggleCall,
          toggleMute: call.toggleMute,
          controls: call,
        }}
      />
      <div ref={audio} hidden />
    </>
  );
}

function ActiveRoom({
  room,
  call: { controls, ...call },
  error,
  settingsOpen: controlledSettings,
  chatRequest,
  targetEvent,
  targetRevision,
  onClearTarget,
  onSettingsChange,
  components: {
    Layout = RoomLayout,
    VideoRoom: VideoView = VideoRoom,
    Call = RoomCall,
    CallStatus: Status = CallStatus,
    Settings: SettingsView = Settings,
    Header = RoomHeader,
    Timeline: TimelineView = Timeline,
    MessageInput = Composer,
  } = {},
}: RoomProps & { room: MatrixRoom; call: RoomCallControls }) {
  const { client } = useMessengerSession();
  const { Button } = useMessengerComponents();
  const callHeight = useRef("40%");
  const [chatOpen, setChatOpen] = useState(false);
  useEffect(() => {
    if (room.isVideo && (targetEvent || chatRequest)) setChatOpen(true);
  }, [room.isVideo, targetEvent, targetRevision, chatRequest]);
  const chatId = useId();
  const inCall = call.state.phase !== "idle";
  const [debugEvents, setDebugEvents] = useState(false);
  const [widgetSettingsRequest, setWidgetSettingsRequest] = useState(0);
  const [localSettings, setLocalSettings] = useState(false);
  const settingsOpen = controlledSettings ?? localSettings;
  function setSettingsOpen(open: boolean) {
    if (!open) setWidgetSettingsRequest(0);
    if (controlledSettings === undefined) setLocalSettings(open);
    onSettingsChange?.(open);
  }
  const [attachments, setAttachments] = useState<File[]>([]);
  const [draft, setDraft] = useState("");
  const [selectedEmoji, setSelectedEmoji] = useState<ReadonlyMap<string, PackItem>>(
    () => new Map(),
  );

  function insertEmoji(item: PackItem, range = { start: draft.length, end: draft.length }) {
    const before = draft.slice(0, range.start);
    const after = draft.slice(range.end);
    const base = shortcodePattern.test(item.shortcode) ? item.shortcode : "emoji";
    let code = base;
    let suffix = 2;
    // A draft token can resolve to only one image when the message is formatted.
    while ((before + after).includes(`:${code}:`) && selectedEmoji.get(code)?.url !== item.url) {
      const ending = `-${suffix++}`;
      code = base.slice(0, 100 - ending.length) + ending;
    }

    setSelectedEmoji(new Map(selectedEmoji).set(code, item));
    const text = `:${code}:` + (/^\s/.test(after) ? "" : " ");
    setDraft(before + text + after);
    return before.length + text.length;
  }

  function updateDraft(value: string) {
    setDraft(value);
    if (selectedEmoji.size)
      setSelectedEmoji(new Map([...selectedEmoji].filter(([code]) => value.includes(`:${code}:`))));
  }

  const profiles = useRoomProfiles(room.id);
  const {
    error: historyError,
    sendMessage,
    targetContext,
    targetLoading,
    ...history
  } = useRoomHistory(client, room.id, targetEvent);

  const canSend = room.canSendMessages !== false;
  useEffect(() => {
    if (!canSend) setAttachments((current) => (current.length ? [] : current));
  }, [canSend]);

  function send() {
    if (!canSend || !draft.trim()) return;
    sendMessage(draft, async () => {
      const emoji = new Map<string, PackItem>();
      if (/:[a-zA-Z0-9_-]{1,100}:/.test(draft)) {
        const packs = await client.mediaPacks(room.id, "emoji").catch(() => []);
        for (const pack of packs)
          for (const item of packItems(pack, "emoji"))
            if (!emoji.has(item.shortcode)) emoji.set(item.shortcode, item);
        for (const [code, item] of selectedEmoji) emoji.set(code, item);
      }
      return formatCustomEmoji(client, draft, emoji);
    });
    setSelectedEmoji(new Map());
    setDraft("");
  }
  const roomWidgets = useRoomWidgets(
    room.id,
    settingsOpen || (!!room.isVideo && controls?.state.phase === "connected"),
  );
  const callStatus = controls && (
    <Status
      {...controls}
      roomId={room.id}
      roomName={room.name}
      availableWidgets={room.isVideo ? roomWidgets.widgets : undefined}
      openWidgetSettings={() => {
        setWidgetSettingsRequest((request) => request + 1);
        setSettingsOpen(true);
      }}
    />
  );
  const markRead = useCallback(
    (event: string) => client.markRead(room.id, event),
    [client, room.id],
  );
  const timeline = (
    <RoomProfilesContext.Provider value={profiles}>
      <EmojiRoomContext.Provider value={room.id}>
        {targetLoading ? (
          <div
            role="status"
            className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"
          >
            <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />
            Opening message…
          </div>
        ) : targetContext !== undefined ? (
          <>
            <div className="flex items-center justify-between gap-2 border-b px-3 py-1 text-sm">
              {targetContext.error && <span role="status">{targetContext.error}</span>}
              <Button className="ms-auto" variant="ghost" size="sm" onClick={onClearTarget}>
                Back to latest
              </Button>
            </div>
            <TimelineView
              key="context"
              {...targetContext}
              keepPositionAtBottom
              targetEvent={targetEvent}
              targetRevision={targetRevision}
            />
          </>
        ) : (
          <TimelineView
            {...history}
            targetEvent={targetEvent}
            targetRevision={targetRevision}
            markRead={markRead}
            debugEvents={debugEvents}
          />
        )}
      </EmojiRoomContext.Provider>
    </RoomProfilesContext.Provider>
  );
  const composer = canSend ? (
    <MessageInput
      room={room}
      draft={draft}
      setDraft={updateDraft}
      sending={false}
      send={send}
      insertEmoji={insertEmoji}
      selectedEmoji={selectedEmoji}
      attachFiles={setAttachments}
      sendSticker={(item) => client.sendSticker(room.id, item.url, item.label, item.info ?? {})}
    />
  ) : (
    <footer className="shrink-0 border-t border-border px-3 py-2">
      <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <MessageSquareOff aria-hidden className="size-4 shrink-0" />
        You don’t have permission to post in this room.
      </div>
    </footer>
  );
  return (
    <Layout
      settings={
        settingsOpen && (
          <SettingsView
            key={widgetSettingsRequest}
            initialPage={widgetSettingsRequest ? "Widgets" : undefined}
            room={room}
            roomWidgets={roomWidgets}
            onClose={() => setSettingsOpen(false)}
          />
        )
      }
    >
      <section className="messenger-room" style={{ height: "100%" }}>
        <header className="room-heading">
          <Header room={room} />
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Debug timeline events"
              title="Debug timeline events"
              aria-pressed={debugEvents}
              onClick={() => setDebugEvents(!debugEvents)}
            >
              <BugIcon />
            </Button>
            {room.isVideo ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={chatOpen ? "Hide chat" : "Show chat"}
                title={chatOpen ? "Hide chat" : "Show chat"}
                aria-expanded={chatOpen}
                aria-controls={chatOpen ? chatId : undefined}
                onClick={() => setChatOpen(!chatOpen)}
              >
                <MessageSquare className={chatOpen ? "fill-primary/15 text-primary" : ""} />
              </Button>
            ) : (
              <Call {...call} />
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label="Room settings"
              aria-expanded={settingsOpen}
              onClick={() => {
                setWidgetSettingsRequest(0);
                setSettingsOpen(!settingsOpen);
              }}
            >
              <SettingsIcon />
            </Button>
          </div>
        </header>
        {error && <div role="status">{error}</div>}
        {room.isVideo ? (
          <VideoView
            call={
              inCall ? (
                callStatus
              ) : (
                <div className="m-auto grid justify-items-center gap-3 p-4 text-center">
                  {callStatus}
                  <Call {...call} videoRoom />
                </div>
              )
            }
            {...(chatOpen && {
              chat: {
                id: chatId,
                onClose: () => setChatOpen(false),
                children: (
                  <ChatDropTarget attach={canSend ? setAttachments : undefined}>
                    {timeline}
                    {historyError && <div role="status">{historyError}</div>}
                    {composer}
                  </ChatDropTarget>
                ),
              },
            })}
          />
        ) : (
          <>
            {!inCall && callStatus}
            <ResizablePanelGroup
              orientation="vertical"
              className="min-h-0 flex-1"
              style={{ height: "auto" }}
            >
              {inCall && (
                <>
                  <ResizablePanel
                    id="call"
                    defaultSize={callHeight.current}
                    minSize="20%"
                    maxSize="80%"
                    onResize={(size) => {
                      if (size.inPixels > 0) callHeight.current = `${size.asPercentage}%`;
                    }}
                  >
                    <div className="flex h-full min-h-0 flex-col overflow-auto">{callStatus}</div>
                  </ResizablePanel>
                  <ResizableHandle
                    withHandle
                    aria-label="Resize call window"
                    className="hover:bg-ring focus-visible:bg-ring"
                  />
                </>
              )}
              <ResizablePanel id="timeline" minSize={inCall ? "20%" : "0%"}>
                <div className="flex h-full min-h-0 flex-col">
                  <ChatDropTarget attach={canSend ? setAttachments : undefined}>
                    {timeline}
                    {historyError && <div role="status">{historyError}</div>}
                  </ChatDropTarget>
                </div>
              </ResizablePanel>
            </ResizablePanelGroup>
            {composer}
          </>
        )}
        {canSend && attachments.length > 0 && (
          <AttachmentsDialog
            initialFiles={attachments}
            roomName={room.name}
            send={(file, transactionId) => client.sendAttachment(room.id, file, transactionId)}
            close={() => setAttachments([])}
          />
        )}
      </section>
    </Layout>
  );
}
