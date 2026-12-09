import type { ComponentType } from "react";
import {
  Bell,
  ChevronRight,
  Eye,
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
import { RoomTopic } from "@/components/default/room/settings/topic";
import type { SettingsEditorProps } from "@/components/default/room/settings";
export const settingsPages = [
  { key: "Rooms", label: "Rooms", icon: Layers },
  { key: "People", label: "People and invites", icon: Users },
  { key: "General", label: "General settings", icon: SettingsIcon },
  { key: "Access", label: "Security and access", icon: Shield },
  { key: "Widgets", label: "Widgets", icon: Puzzle },
  { key: "Packs", label: "Sound and image packs", icon: SmilePlus },
  { key: "Preferences", label: "Notifications and priority", icon: Bell },
] as const;

export type SettingsPage = (typeof settingsPages)[number]["key"];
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
  const { Button, RoomIcon } = useMessengerComponents();
  return (
    <>
      <div className="flex flex-col items-center gap-3 pb-5 text-center [&_[data-slot=avatar]]:size-16 [&_[data-slot=avatar-fallback]]:text-2xl">
        <RoomIcon room={room} />
        <h2 className="max-w-full text-xl font-semibold wrap-anywhere">
          {settings.name || room.name}
        </h2>
        <div className="flex flex-wrap justify-center gap-2 text-xs">
          {settings.encrypted && (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-1 text-accent-foreground">
              <LockKeyhole size={13} />
              Encrypted
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1">
            <Eye size={13} />
            {{
              joined: "History since joining",
              invited: "History since invitation",
              shared: "Members can see history",
              world_readable: "Public history",
            }[settings.historyVisibility] ?? settings.historyVisibility}
          </span>
        </div>
        {settings.topic ? (
          <RoomTopic topic={settings.topic} />
        ) : (
          settings.canEditTopic && (
            <Button variant="link" onClick={() => onSelect("General")}>
              Add topic
            </Button>
          )
        )}
      </div>
      <Actions room={room} settings={settings} updateSettings={updateSettings} />
      <div className="grid py-3">
        {settingsPages
          .filter(({ key }) => key !== "Rooms" || (room.isSpace && settings.canEditChildren))
          .map(({ key, label, icon: Icon }) => (
            <Button
              key={key}
              variant="ghost"
              className="h-11 w-full justify-start"
              onClick={() => onSelect(key)}
            >
              <Icon />
              {label}
              <ChevronRight className="ml-auto text-muted-foreground" />
            </Button>
          ))}
      </div>
      <Leave room={room} />
    </>
  );
}
