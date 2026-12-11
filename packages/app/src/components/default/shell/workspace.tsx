import type { RoomMenuActions } from "@/components/default/sidebar/room-menu";
import { LoaderCircle } from "lucide-react";
import { GlobalSearch, type GlobalSearchProps } from "@/components/default/shell/global-search";
import { useDesktopNotifications } from "@/hooks/use-desktop-notifications";
import { useMessengerSession } from "@/session-context";
import { useState, useEffect, useSyncExternalStore, type ComponentType } from "react";
import { Sidebar, type SidebarProps } from "@/components/default/sidebar";
import { Room, type RoomProps } from "@/components/default/room";
import { MatrixLinkNavigation } from "@/components/default/shell/matrix-link-navigation";
import { useRoomCall } from "@/hooks/use-room-call";
import { SpaceHome, type SpaceHomeProps } from "@/components/default/space/home";
import { workspaceRooms } from "@/lib/workspace-rooms";
import type { Room as MatrixRoom } from "@/lib/types";

export interface WorkspaceLocation {
  room?: string | undefined;
  space?: string | undefined;
  event?: string | undefined;
  panel?: "settings" | undefined;
}

export interface WorkspaceProps {
  navigation?: {
    location: WorkspaceLocation;
    go: (location: WorkspaceLocation, replace?: boolean) => void;
  };
  sessionError?: string;
  components?: {
    GlobalSearch?: ComponentType<GlobalSearchProps>;
    Sidebar?: ComponentType<SidebarProps>;
    Room?: ComponentType<RoomProps>;
    SpaceHome?: ComponentType<SpaceHomeProps>;
  };
}
export function Workspace({
  sessionError = "",
  navigation,
  components: {
    Sidebar: SidebarView = Sidebar,
    GlobalSearch: SearchView = GlobalSearch,
    Room: RoomView = Room,
    SpaceHome: SpaceHomeView = SpaceHome,
  } = {},
}: WorkspaceProps) {
  const { client } = useMessengerSession();
  const {
    joinedRooms,
    invites,
    synced,
    error: roomError,
  } = useSyncExternalStore(client.subscribeRooms, client.getRooms, client.getRooms);
  const [chatRequest, setChatRequest] = useState<{ room: string }>();
  const [searchJump, setSearchJump] = useState(0);
  const [localLocation, setLocalLocation] = useState<WorkspaceLocation>();
  const location = navigation?.location ?? localLocation ?? {};
  const go = navigation?.go ?? setLocalLocation;
  const [pendingOpen, setPendingOpen] = useState<{ id: string; parentId?: string }>();
  const parentOf = (id: string) =>
    joinedRooms.find((room) => room.isSpace && room.children.includes(id))?.id;
  const spaceId = location.space ?? (location.room && parentOf(location.room)) ?? "";
  const {
    rooms,
    spaces,
    activeVideoSpaces,
    unreadSpaces,
    root,
    space,
    subspaces,
    resolveSelection,
  } = workspaceRooms(joinedRooms, spaceId);
  const spaceHome = !!space && !location.room;
  const selectedId = spaceHome ? "" : resolveSelection(location.room ?? "");
  useDesktopNotifications(selectedId, (id) => {
    const room = joinedRooms.find((entry) => entry.id === id);
    if (!room) return;
    go({ space: parentOf(id), room: id });
  });
  function selectRoom(id: string) {
    setChatRequest(undefined);
    go({ space: space?.id ?? parentOf(id), room: id });
    const target = rooms.find((item) => item.id === id);
    if (target?.isVideo) joinCallRoom(target);
  }
  function selectSpace(id: string) {
    setChatRequest(undefined);
    go({ space: id || undefined });
  }
  function openWhenJoined(id: string) {
    setPendingOpen({ id });
  }

  useEffect(() => {
    if (navigation) return;
    let active = true;
    void client
      .selection()
      .catch(() => undefined)
      .then((value) => {
        if (active) setLocalLocation((current) => current ?? value ?? {});
      });
    return () => {
      active = false;
    };
  }, [client, navigation]);

  useEffect(() => {
    if (navigation || !localLocation) return;
    void client
      .selection({
        room: localLocation.room,
        space: localLocation.space,
        panel: localLocation.panel,
      })
      .catch(() => undefined);
  }, [client, localLocation, navigation]);

  useEffect(() => {
    if (pendingOpen) {
      const { id, parentId } = pendingOpen;
      const created = joinedRooms.find((room) => room.id === id);
      if (parentId && !joinedRooms.find((room) => room.id === parentId)?.children.includes(id))
        return;
      if (created) {
        const target = created.isSpace
          ? { space: created.id }
          : {
              space:
                parentId ??
                (space?.children.includes(created.id) ? space.id : parentOf(created.id)),
              room: created.id,
            };
        if (location.space === target.space && location.room === target.room && !location.panel)
          setPendingOpen(undefined);
        else go(target);
      }
      return;
    }
    if (!synced || (!navigation && !localLocation)) return;
    const roomId = selectedId || undefined;
    const panel = spaceHome || (roomId && roomId === location.room) ? location.panel : undefined;
    if (location.space !== space?.id || location.room !== roomId || panel !== location.panel)
      go(
        {
          space: space?.id,
          room: roomId,
          panel,
          event: roomId === location.room ? location.event : undefined,
        },
        true,
      );
  }, [
    pendingOpen,
    joinedRooms,
    go,
    synced,
    selectedId,
    spaceHome,
    space,
    location,
    navigation,
    localLocation,
  ]);

  const room = rooms.find((room) => room.id === selectedId);
  const [callRoom, setCallRoom] = useState<MatrixRoom>();
  const { audio, call, connectionStats, joinCall } = useRoomCall(client, callRoom?.id ?? "");
  const activeCall = call.state.phase !== "idle";
  const activeVideoRoom =
    activeCall && callRoom?.isVideo ? joinedRooms.find(({ id }) => id === callRoom.id) : undefined;
  // Keep the call room first so navigation cannot move its live iframes in the DOM.
  const waitingForRooms = !synced && joinedRooms.length === 0;
  const displayedRooms = waitingForRooms
    ? []
    : activeVideoRoom
      ? [activeVideoRoom, ...(!spaceHome && room?.id !== activeVideoRoom.id ? [room] : [])]
      : spaceHome
        ? []
        : [room];
  function joinCallRoom(target: MatrixRoom) {
    if (activeCall && target.id === callRoom?.id) return;
    setCallRoom(target);
    joinCall();
  }
  function roomLocation(target: MatrixRoom) {
    if (target.isSpace) return { space: target.id };
    return {
      room: target.id,
      space: space && rooms.some(({ id }) => id === target.id) ? space.id : parentOf(target.id),
    };
  }
  const roomMenu: RoomMenuActions = {
    setFavourite: (target, value) =>
      client.setRoomPriority(target.id, value ? "favourite" : "normal"),
    openSettings: (target) => go({ ...roomLocation(target), panel: "settings" }),
    openChat: (target) => {
      setChatRequest({ room: target.id });
      go(roomLocation(target));
    },
  };
  const error = sessionError || roomError;
  const syncStatus = !synced && (
    <div
      role="status"
      className="flex items-center justify-center gap-2 text-sm text-muted-foreground"
    >
      {!roomError && (
        <LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" />
      )}
      {roomError ? "Couldn’t sync rooms. Retrying…" : "Syncing rooms…"}
    </div>
  );

  return (
    <MatrixLinkNavigation onOpen={openWhenJoined}>
      <SidebarView
        search={
          <>
            <SearchView
              rooms={joinedRooms}
              openRoom={(target, event) => {
                if (target.isSpace) selectSpace(target.id);
                else {
                  if (event) setSearchJump((jump) => jump + 1);
                  go({ room: target.id, space: parentOf(target.id), event });
                }
              }}
            />
            {!waitingForRooms && syncStatus}
          </>
        }
        spaceNavigation={{
          spaces,
          activeVideoSpaces,
          unreadSpaces,
          root,
          space,
          subspaces,
          selectSpace,
          roomMenu,
        }}
        roomMenu={roomMenu}
        joinedSpaceIds={joinedRooms.filter((room) => room.isSpace).map((room) => room.id)}
        onSpaceAdded={openWhenJoined}
        footer={{
          call,
          connectionStats,
          room: callRoom,
          spaceName:
            callRoom &&
            joinedRooms.find((entry) => entry.isSpace && entry.children.includes(callRoom.id))
              ?.name,
          openCallRoom: () => {
            if (callRoom) go({ room: callRoom.id, space: parentOf(callRoom.id) });
          },
        }}
        onCreated={openWhenJoined}
        invites={invites}
        rooms={rooms}
        selectedId={selectedId}
        select={selectRoom}
      />
      {spaceHome && space && (
        <SpaceHomeView
          key={space.id}
          space={space}
          settingsOpen={location.panel === "settings"}
          onSettingsChange={(open) => go({ space: space.id, panel: open ? "settings" : undefined })}
          joined={joinedRooms}
          invitedIds={invites.map((invite) => invite.id)}
          onOpen={(id, isSpace) => (isSpace ? selectSpace(id) : selectRoom(id))}
          onJoined={openWhenJoined}
          onCreated={(id) => setPendingOpen({ id, parentId: space.id })}
        />
      )}
      {waitingForRooms && (
        <section className="messenger-room min-w-0 flex-1 items-center justify-center gap-2 px-4 text-center">
          {syncStatus}
        </section>
      )}
      {displayedRooms.map((displayedRoom) => {
        const visible = !spaceHome && displayedRoom?.id === room?.id;
        const callInRoom = !!displayedRoom && displayedRoom.id === callRoom?.id;
        return (
          <div
            key={displayedRoom?.id ?? ""}
            className={visible ? "contents" : "hidden"}
            hidden={!visible}
          >
            <RoomView
              emptyMessage={space ? "No joined rooms in this space" : "No rooms outside spaces"}
              chatRequest={
                visible && chatRequest?.room === displayedRoom?.id ? chatRequest : undefined
              }
              targetEvent={visible ? location.event : undefined}
              targetRevision={searchJump}
              onClearTarget={() => go({ ...location, event: undefined })}
              settingsOpen={visible && location.panel === "settings"}
              onSettingsChange={(open) => {
                if (visible)
                  go({
                    room: selectedId,
                    space: space?.id,
                    panel: open ? "settings" : undefined,
                  });
              }}
              room={displayedRoom}
              call={{
                state: callInRoom ? call.state : { phase: "idle" },
                available: callInRoom || !activeCall,
                toggleCall: callInRoom
                  ? call.toggleCall
                  : () => {
                      if (displayedRoom && !activeCall) joinCallRoom(displayedRoom);
                    },
                ...(callInRoom && { controls: call, toggleMute: call.toggleMute }),
              }}
              error={error}
            />
          </div>
        );
      })}
      <div ref={audio} hidden />
    </MatrixLinkNavigation>
  );
}
