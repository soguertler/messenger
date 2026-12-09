import type { ComponentType } from "react";
import {
  Bell,
  ChevronRight,
  LockKeyhole,
  Layers,
  Puzzle,
  SettingsIcon,
  Shield,
  SmilePlus,
  Users,
} from "lucide-react";
import { useMessengerComponents } from "@/globals";
import { LeaveRoom, type LeaveRoomProps } from "@/components/default/room/settings/leave-room";
import { QuickActions } from "@/components/default/room/settings/quick-actions";
import { RoomTopic } from "@/components/shared/room-topic";
import type { SettingsEditorProps } from "@/components/default/room/settings";
export const settingsPages = [
  { key: "Rooms", label: "Rooms", icon: Layers },
  { key: "General", label: "General", icon: SettingsIcon },
  { key: "People", label: "People and invites", icon: Users },
  { key: "Access", label: "Security and access", icon: Shield },
  { key: "Preferences", label: "Notifications and priority", icon: Bell },
  { key: "Widgets", label: "Widgets", icon: Puzzle },
  { key: "Packs", label: "Sound and image packs", icon: SmilePlus },
] as const;

export type SettingsPage = (typeof settingsPages)[number]["key"];
export function availableSettingsPages(
  room: SettingsEditorProps["room"],
  settings: SettingsEditorProps["settings"],
) {
  return settingsPages.filter(
    ({ key }) => key !== "Rooms" || (room.isSpace && settings.canEditChildren),
  );
}

export interface OverviewProps extends SettingsEditorProps {
  onSelect: (page: SettingsPage) => void;
  components?: {
    QuickActions?: ComponentType<SettingsEditorProps>;
    LeaveRoom?: ComponentType<LeaveRoomProps>;
  };
}
export function SettingsOverview({
  room,
  settings,
  updateSettings,
  onSelect,
  components: { QuickActions: Actions = QuickActions, LeaveRoom: Leave = LeaveRoom } = {},
}: OverviewProps) {
  const { Button } = useMessengerComponents();
  const pages = availableSettingsPages(room, settings);
  const groups = [
    pages.filter(({ key }) => key !== "Widgets" && key !== "Packs"),
    pages.filter(({ key }) => key === "Widgets" || key === "Packs"),
  ];

  return (
    <div className="grid gap-4">
      {(settings.topic || settings.canEditTopic || settings.encrypted) && (
        <div className="grid justify-items-start gap-2">
          {settings.topic ? (
            <RoomTopic topic={settings.topic} className="self-stretch text-start" />
          ) : settings.canEditTopic ? (
            <Button variant="link" className="h-auto p-0" onClick={() => onSelect("General")}>
              Add topic
            </Button>
          ) : null}
          {settings.encrypted && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <LockKeyhole aria-hidden className="size-3.5" />
              End-to-end encrypted
            </p>
          )}
        </div>
      )}
      <Actions room={room} settings={settings} updateSettings={updateSettings} />
      <nav aria-label="Settings sections" className="grid gap-3">
        {groups.map((group) => (
          <ul key={group[0]?.key} className="divide-y rounded-xl border bg-background">
            {group.map(({ key, label, icon: Icon }) => (
              <li key={key} className="p-0.5">
                <Button
                  variant="ghost"
                  className="h-auto min-h-10 w-full justify-start gap-3 px-2.5 py-2 text-start whitespace-normal"
                  onClick={() => onSelect(key)}
                >
                  <Icon aria-hidden className="text-muted-foreground" />
                  <span className="flex-1">{label}</span>
                  <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                </Button>
              </li>
            ))}
          </ul>
        ))}
      </nav>
      <div className="border-t pt-2">
        <Leave room={room} />
      </div>
    </div>
  );
}
