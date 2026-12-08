import type { ComponentType } from "react";
import { Settings, type SettingsProps } from "@/components/default/room/settings";
import type { Room } from "@/lib/types";

export interface SpaceSettingsProps {
  space: Room;
  onClose: () => void;
  components?: { Settings?: ComponentType<SettingsProps> };
}

export function SpaceSettings({
  space,
  onClose,
  components: { Settings: Panel = Settings } = {},
}: SpaceSettingsProps) {
  return <Panel room={space} onClose={onClose} />;
}
