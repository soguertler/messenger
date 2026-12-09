import { SpaceRooms } from "@/components/default/space/rooms";
import {
  WidgetSettings,
  type WidgetSettingsProps,
} from "@/components/default/room/settings/widgets";
import type { RoomWidgets } from "@/hooks/use-room-widgets";
import { useMessengerSession } from "@/session-context";
import { useId, useRef, useState } from "react";
import { LayoutList, X } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@messenger/shadcn/ui";
import type { RoomSettings } from "@messenger/bindings/client";
import { useRoomSettings } from "@/hooks/use-room-settings";
import { GeneralSettings } from "@/components/default/room/settings/general";
import { MediaPacks, type MediaPacksProps } from "@/components/default/room/settings/media-packs";
import { PeopleSettings } from "@/components/default/room/settings/people";
import { AccessSettings, PreferenceSettings } from "@/components/default/room/settings/access";
import {
  SettingsOverview,
  availableSettingsPages,
  type SettingsPage,
  type OverviewProps,
} from "@/components/default/room/settings/overview";
import type { ComponentType } from "react";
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
  const { Button, RoomIcon } = useMessengerComponents();
  const [page, setPage] = useState<SettingsPage | undefined>(initialPage);
  const { settings, error, retry, updateSettings } = useRoomSettings(client, room.id);
  const title = room.isSpace ? "Space settings" : "Room settings";
  const headingId = useId();
  const focusSection = useRef(false);
  const pages = settings ? availableSettingsPages(room, settings) : [];
  const activeSection = pages.find(({ key }) => key === page);
  const Panel =
    page && page !== "Widgets"
      ? { General, People, Rooms, Access, Preferences, Packs }[page]
      : undefined;
  function selectFromOverview(next: SettingsPage) {
    focusSection.current = true;
    setPage(next);
  }
  return (
    <div
      role="complementary"
      aria-label={title}
      className="flex h-full min-h-0 w-full flex-col bg-background"
    >
      <header className="flex shrink-0 items-center gap-3 border-b bg-sidebar px-4 py-3">
        <div className="shrink-0 [&_[data-slot=avatar]]:size-10 [&_[data-slot=avatar-fallback]]:text-base">
          <RoomIcon room={room} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">{title}</p>
          <p
            className="truncate text-base leading-tight font-semibold"
            title={settings?.name || room.name}
          >
            {settings?.name || room.name}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Close ${title.toLowerCase()}`}
          onClick={onClose}
        >
          <X />
        </Button>
      </header>
      {activeSection && (
        <div className="shrink-0 border-b bg-background px-4 py-2.5">
          <Select<SettingsPage | "Overview">
            value={activeSection.key}
            onValueChange={(value) =>
              setPage(value === "Overview" ? undefined : (value ?? undefined))
            }
          >
            <SelectTrigger
              aria-label="Settings section"
              className="w-full"
              ref={(trigger) => {
                if (trigger && focusSection.current) {
                  trigger.focus();
                  focusSection.current = false;
                }
              }}
            >
              <SelectValue>
                <activeSection.icon aria-hidden className="text-muted-foreground" />
                {activeSection.label}
              </SelectValue>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectItem value="Overview">
                <LayoutList aria-hidden /> Overview
              </SelectItem>
              {pages.map(({ key, label, icon: Icon }) => (
                <SelectItem key={key} value={key}>
                  <Icon aria-hidden /> {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div
        key={activeSection?.key}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4"
      >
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
          activeSection ? (
            <section aria-labelledby={headingId}>
              <h2 id={headingId} className="sr-only">
                {activeSection.label}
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
            </section>
          ) : (
            <Overview
              room={room}
              settings={settings}
              updateSettings={updateSettings}
              onSelect={selectFromOverview}
            />
          )
        ) : (
          !error && (
            <p role="status" className="text-sm text-muted-foreground">
              Loading {title.toLowerCase()}…
            </p>
          )
        )}
      </div>
    </div>
  );
}
