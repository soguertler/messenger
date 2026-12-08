import { useRef, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@messenger/shadcn/ui";
import { VideoRoomChat, type VideoRoomChatProps } from "@/components/default/room/video-room/chat";

const inlineChatQuery = "(min-width: 40rem)";

function subscribeToInlineChat(listener: () => void) {
  const media = window.matchMedia(inlineChatQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

export interface VideoRoomProps {
  call: ReactNode;
  chat?: VideoRoomChatProps;
  components?: { Chat?: ComponentType<VideoRoomChatProps> };
}

export function VideoRoom({
  call,
  chat,
  components: { Chat = VideoRoomChat } = {},
}: VideoRoomProps) {
  const inlineChat = useSyncExternalStore(
    subscribeToInlineChat,
    () => window.matchMedia(inlineChatQuery).matches,
    () => false,
  );
  const chatWidth = useRef<string | number>("35%");
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <ResizablePanelGroup orientation="horizontal" className="min-w-0" style={{ height: "auto" }}>
        <ResizablePanel id="video-room-call" minSize="35%">
          <section
            aria-label="Video room"
            className="flex h-full min-h-0 min-w-0 flex-col bg-muted/35"
          >
            {call}
          </section>
        </ResizablePanel>
        {inlineChat && chat && (
          <>
            <ResizableHandle
              withHandle
              aria-label="Resize video room chat"
              className="hover:bg-ring focus-visible:bg-ring"
            />
            <ResizablePanel
              id="video-room-chat"
              defaultSize={chatWidth.current}
              minSize="25%"
              maxSize="65%"
              onResize={(size) => {
                if (size.inPixels > 0) chatWidth.current = size.inPixels;
              }}
            >
              <Chat {...chat} />
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
      {!inlineChat && chat && (
        <div className="absolute inset-y-0 right-0 z-10 w-80 max-w-full border-l bg-background shadow-md">
          <Chat {...chat} />
        </div>
      )}
    </div>
  );
}
