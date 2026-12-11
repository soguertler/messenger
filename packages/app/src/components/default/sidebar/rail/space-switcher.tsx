import { isFavourite } from "@/lib/workspace-rooms";
import {
  UnreadMarker,
  unreadDescription,
  type UnreadState,
} from "@/components/default/sidebar/unread-marker";
import { SidebarRoomMenu, type RoomMenuActions } from "@/components/default/sidebar/room-menu";
import { House, Volume2 } from "lucide-react";
import { useMessengerComponents } from "@/globals";
import type { Room } from "@/lib/types";

export interface SpaceNavigation {
  spaces: Room[];
  roomMenu?: RoomMenuActions | undefined;
  unreadSpaces?: ReadonlyMap<string, UnreadState>;
  activeVideoSpaces?: ReadonlySet<string>;
  root: Room | undefined;
  space: Room | undefined;
  subspaces: Room[];
  selectSpace: (id: string) => void;
}
export interface SpaceSwitcherProps extends Pick<
  SpaceNavigation,
  "unreadSpaces" | "roomMenu" | "spaces" | "activeVideoSpaces" | "space" | "root" | "selectSpace"
> {}
export function SpaceSwitcher({
  spaces,
  roomMenu,
  unreadSpaces,
  activeVideoSpaces,
  space,
  root,
  selectSpace,
}: SpaceSwitcherProps) {
  const { Button, RoomIcon } = useMessengerComponents();
  const selected = space && spaces.some(({ id }) => id === space.id) ? space : root;
  return (
    <nav
      aria-label="Spaces"
      className="flex min-h-0 w-full flex-1 flex-col items-center gap-2 overflow-y-auto overscroll-contain"
    >
      <Button
        size="icon-lg"
        variant="ghost"
        aria-label="Home"
        title="Home"
        aria-pressed={!space}
        onClick={() => selectSpace("")}
      >
        <House className="size-5" />
      </Button>
      {spaces.length > 0 && <div aria-hidden className="w-6 border-t" />}
      {spaces.map((item) => (
        <SidebarRoomMenu key={item.id} room={item} actions={roomMenu}>
          <Button
            size="icon-lg"
            variant="ghost"
            aria-label={item.name}
            aria-description={
              [
                isFavourite(item) ? "Favourite" : undefined,
                activeVideoSpaces?.has(item.id) ? "Video room active" : undefined,
                unreadDescription(unreadSpaces?.get(item.id) ?? {}),
              ]
                .filter(Boolean)
                .join(". ") || undefined
            }
            title={activeVideoSpaces?.has(item.id) ? `${item.name} · Video room active` : item.name}
            aria-pressed={item.id === selected?.id}
            className="relative justify-center [&_[data-slot=avatar]]:size-9 aria-pressed:ring-1 aria-pressed:ring-border"
            onClick={() => selectSpace(item.id)}
          >
            <RoomIcon room={item} />
            <span className="pointer-events-none absolute end-0 bottom-0 flex">
              <UnreadMarker {...unreadSpaces?.get(item.id)} />
            </span>
            {activeVideoSpaces?.has(item.id) && (
              <span
                aria-hidden
                className="absolute end-0 top-0 grid size-4 place-items-center rounded-full bg-green-700 text-white ring-2 ring-background"
              >
                <Volume2 className="size-3" />
              </span>
            )}
          </Button>
        </SidebarRoomMenu>
      ))}
    </nav>
  );
}
