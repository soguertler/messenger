import { SpaceRooms } from "@/components/default/space/rooms";
import {
  WidgetSettings,
  type WidgetSettingsProps,
} from "@/components/default/room/settings/widgets";
import type { RoomWidgets } from "@/hooks/use-room-widgets";
import { useMessengerSession } from "@/session-context";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { RoomSettings } from "@messenger/bindings/client";
import { useRoomSettings } from "@/hooks/use-room-settings";
import { GeneralSettings } from "@/components/default/room/settings/general";
import { MediaPacks, type MediaPacksProps } from "@/components/default/room/settings/media-packs";
import { PeopleSettings } from "@/components/default/room/settings/people";
import { AccessSettings, PreferenceSettings } from "@/components/default/room/settings/access";
import {
  SettingsOverview,
  settingsPages,
  type SettingsPage,
  type OverviewProps,
} from "@/components/default/room/settings/overview";
import type { ComponentType } from "react";
import { X } from "lucide-react";
import { useMessengerComponents } from "@/globals";
import type { Room } from "@/lib/types";
export interface SettingsProps {
  room: Room;
  onClose: () => void;
  initialPage?: SettingsPage | undefined;
  roomWidgets?: RoomWidgets | undefined;
  components?: {
    Overview?: ComponentType<OverviewProps>;
    General?: ComponentType<SettingsPanelProps>;
    Widgets?: ComponentType<WidgetSettingsProps>;
    Packs?: ComponentType<MediaPacksProps>;
    People?: ComponentType<SettingsPanelProps>;
    Rooms?: ComponentType<SettingsPanelProps>;
    Access?: ComponentType<SettingsPanelProps>;
    Preferences?: ComponentType<SettingsPanelProps>;
  };
}
export interface SettingsEditorProps extends Pick<SettingsProps, "room"> {
  settings: RoomSettings;
  updateSettings: (changes: Partial<RoomSettings>) => void;
}
export interface SettingsPanelProps extends SettingsEditorProps {
  onSaved: () => void;
}

export function Settings({
  room,
  onClose,
  roomWidgets,
  initialPage,
  components: {
    Overview = SettingsOverview,
    General = GeneralSettings,
    Widgets = WidgetSettings,
    Packs = MediaPacks,
    People = PeopleSettings,
    Rooms = SpaceRooms,
    Access = AccessSettings,
    Preferences = PreferenceSettings,
  } = {},
}: SettingsProps) {
  const { client } = useMessengerSession();
  const { Button } = useMessengerComponents();
  const [page, setPage] = useState<SettingsPage | undefined>(initialPage);
  const { settings, error, retry, updateSettings } = useRoomSettings(client, room.id);
  const title = room.isSpace ? "Space settings" : "Room settings";
  const Panel =
    page && page !== "Widgets"
      ? { General, People, Rooms, Access, Preferences, Packs }[page]
      : undefined;
  return (
    <div
      role="complementary"
      aria-label={title}
      className="flex h-full min-h-0 w-full flex-col bg-background"
    >
      <div className="room-heading">
        <strong>{title}</strong>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Close ${title.toLowerCase()}`}
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-4">
        {error && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
            <Button variant="outline" onClick={retry}>
              Retry
            </Button>
          </div>
        )}
        {settings ? (
          page ? (
            <>
              <Button variant="ghost" className="mb-4" onClick={() => setPage(undefined)}>
                <ArrowLeft />
                {room.isSpace ? "Space overview" : "Room overview"}
              </Button>
              <h2 className="mb-4 text-lg font-semibold">
                {settingsPages.find((row) => row.key === page)?.label}
              </h2>
              {page === "Widgets" ? (
                <Widgets roomId={room.id} roomWidgets={roomWidgets} />
              ) : (
                Panel && (
                  <Panel
                    room={room}
                    settings={settings}
                    updateSettings={updateSettings}
                    onSaved={onClose}
                  />
                )
              )}
            </>
          ) : (
            <Overview
              room={room}
              settings={settings}
              updateSettings={updateSettings}
              onSelect={setPage}
            />
          )
        ) : (
          !error && <p role="status">Loading {title.toLowerCase()}…</p>
        )}
      </div>
    </div>
  );
}
