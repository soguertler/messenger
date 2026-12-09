import { useRef, useSyncExternalStore, type ReactNode } from "react";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@messenger/shadcn/ui";

const desktop = "(min-width: 64rem)";
function subscribe(listener: () => void) {
  const media = window.matchMedia(desktop);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
export interface RoomLayoutProps {
  children: ReactNode;
  settings?: ReactNode;
  settingsLabel?: string;
}
export function RoomLayout({
  children,
  settings,
  settingsLabel = "Resize room settings",
}: RoomLayoutProps) {
  const wide = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(desktop).matches,
    () => false,
  );
  const width = useRef(340);
  return (
    <div className="relative flex h-dvh max-[600px]:h-full min-h-0 min-w-0 flex-1">
      <ResizablePanelGroup orientation="horizontal" style={{ height: "auto" }}>
        <ResizablePanel id="chat" minSize={wide ? "16rem" : 0}>
          {children}
        </ResizablePanel>
        {wide && settings && (
          <ResizableHandle
            withHandle
            aria-label={settingsLabel}
            className="hover:bg-ring focus-visible:bg-ring"
          />
        )}
        {wide && settings && (
          <ResizablePanel
            id="settings"
            defaultSize={width.current}
            minSize="16rem"
            maxSize="65%"
            onResize={(size) => {
              if (size.inPixels > 0) width.current = size.inPixels;
            }}
          >
            {settings}
          </ResizablePanel>
        )}
      </ResizablePanelGroup>
      {!wide && settings && (
        <div className="absolute inset-y-0 right-0 z-10 w-85 max-w-full border-l bg-background max-sm:w-full max-sm:border-l-0">
          {settings}
        </div>
      )}
    </div>
  );
}
