import { isFavourite } from "@/lib/workspace-rooms";
import { SidebarRoomMenu, type RoomMenuActions } from "@/components/default/sidebar/room-menu";
import { House } from "lucide-react";
import { useMessengerComponents } from "@/globals";
import {
  CreateRoom,
  type CreateRoomProps,
} from "@/components/default/sidebar/room-list/create-room";
import {
  InviteEntry,
  type InviteEntryProps,
} from "@/components/default/sidebar/room-list/invite-entry";
import type { RoomInvite } from "@messenger/bindings/client";
import type { SpaceNavigation } from "@/components/default/sidebar/rail/space-switcher";
import type { Room } from "@/lib/types";
import type { ComponentType } from "react";
import {
  RoomListEntry,
  type RoomListEntryProps,
} from "@/components/default/sidebar/room-list/entry";

export interface RoomListProps {
  rooms: readonly Room[];
  roomMenu?: RoomMenuActions | undefined;
  invites?: readonly RoomInvite[];
  spaceNavigation?: SpaceNavigation | undefined;
  components?: {
    CreateRoom?: ComponentType<CreateRoomProps>;
    InviteEntry?: ComponentType<InviteEntryProps>;
    RoomListEntry?: ComponentType<RoomListEntryProps>;
  };
  onCreated?: (id: string) => void;
  selectedId: string;
  select: (id: string) => void;
}

export function RoomList({
  rooms,
  roomMenu,
  invites = [],
  spaceNavigation,
  selectedId,
  select,
  onCreated = select,
  components: {
    CreateRoom: Create = CreateRoom,
    RoomListEntry: Entry = RoomListEntry,
    InviteEntry: Invite = InviteEntry,
  } = {},
}: RoomListProps) {
  const { Button } = useMessengerComponents();
  const space = spaceNavigation?.space;
  const heading = space?.name ?? "Home";
  const regularRooms = rooms.filter((room) => !isFavourite(room));
  const favourites = [...rooms, ...(spaceNavigation?.subspaces ?? [])].filter(isFavourite);
  const groups = [
    ...(favourites.length
      ? [
          {
            title: "Favourites",
            rooms: favourites,
            select: (id: string) => {
              if (spaceNavigation?.subspaces.some((room) => room.id === id))
                spaceNavigation.selectSpace(id);
              else select(id);
            },
          },
        ]
      : []),
    { title: "People", rooms: regularRooms.filter((room) => room.isDirect), select },
    {
      title: space ? "Rooms" : "Groups",
      rooms: regularRooms.filter((room) => !room.isDirect && !room.isVideo),
      select,
    },
    { title: "Video rooms", rooms: regularRooms.filter((room) => room.isVideo), select },
  ];
  if (space && spaceNavigation) {
    groups.push({
      title: "Spaces",
      rooms: spaceNavigation.subspaces.filter((room) => !isFavourite(room)),
      select: spaceNavigation.selectSpace,
    });
  }
  return (
    <nav aria-label="Rooms">
      <div className="flex min-w-0 items-center justify-between gap-1 px-2 pb-2">
        <h2 className="truncate text-base font-semibold" title={heading}>
          {heading}
        </h2>
        {space && spaceNavigation && (
          <div className="flex shrink-0 items-center gap-1">
            <SidebarRoomMenu room={space} actions={roomMenu}>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                data-space-home
                title="Space home"
                aria-label="Space home"
                aria-pressed={!selectedId}
                onClick={() => spaceNavigation.selectSpace(space.id)}
              >
                <House />
              </Button>
            </SidebarRoomMenu>
          </div>
        )}
      </div>
      {!space && invites.length > 0 && (
        <div role="group" aria-label="Invitations">
          <h2 className="px-2 text-sm font-semibold text-muted-foreground">Invitations</h2>
          {invites.map((invite) => (
            <Invite key={invite.id} invite={invite} />
          ))}
        </div>
      )}
      {groups
        .filter((group) => !space || group.rooms.length > 0)
        .map((group) => (
          <div
            key={group.title}
            role="group"
            aria-label={group.title === "Spaces" ? "Subspaces" : group.title}
            className="grid min-w-0 content-start gap-1 max-[600px]:flex max-[600px]:items-center"
          >
            <div className="flex items-center justify-between gap-1 px-2">
              <h2 className="text-sm font-semibold whitespace-nowrap text-muted-foreground">
                {group.title}
              </h2>
              {!space && group.title !== "Favourites" && (
                <Create
                  direct={group.title === "People"}
                  video={group.title === "Video rooms"}
                  onCreated={onCreated}
                />
              )}
            </div>
            {group.rooms.map((room) => (
              <SidebarRoomMenu key={room.id} room={room} actions={roomMenu}>
                <Entry
                  room={room}
                  unread={room.isSpace ? spaceNavigation?.unreadSpaces?.get(room.id) : room}
                  selected={room.id === selectedId}
                  onSelect={() => group.select(room.id)}
                />
              </SidebarRoomMenu>
            ))}
          </div>
        ))}
    </nav>
  );
}
