import { useState, type ComponentType } from "react";
import { AudioLines, Smile, Sticker } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@messenger/shadcn/ui";
import { useMediaPackEditor } from "@/hooks/use-media-pack-editor";
import {
  PackEditor,
  type PackEditorProps,
} from "@/components/default/room/settings/media-packs/editor";
import { RoomPacksSwitch } from "@/components/default/room/settings/media-packs/sharing";
import type { SettingsPanelProps } from "@/components/default/room/settings";
import type { MediaPackKind } from "@/lib/media-packs";

export interface MediaPacksProps extends SettingsPanelProps {
  components?: { Editor?: ComponentType<PackEditorProps> };
}

export function MediaPacks(props: MediaPacksProps) {
  return <MediaPackTabs key={props.room.id} {...props} />;
}

function MediaPackTabs({
  room,
  settings,
  components: { Editor = PackEditor } = {},
}: MediaPacksProps) {
  const [tab, setTab] = useState<MediaPackKind>("sound");
  const imageKind = tab === "sticker" ? "sticker" : "emoji";
  const sounds = useMediaPackEditor(room.id, "sound");
  const images = useMediaPackEditor(room.id, imageKind);

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        if (value === "sound" || value === "emoji" || value === "sticker") setTab(value);
      }}
      className="min-w-0 flex-col items-stretch gap-4"
    >
      <RoomPacksSwitch
        roomId={room.id}
        label={room.isSpace ? "Use space packs everywhere" : "Use room packs everywhere"}
      />
      <TabsList aria-label="Pack type" className="grid h-8 w-full shrink-0 grid-cols-3">
        <TabsTrigger value="sound" className="h-full">
          <AudioLines aria-hidden /> Sounds
        </TabsTrigger>
        <TabsTrigger value="emoji" className="h-full">
          <Smile aria-hidden /> Emoji
        </TabsTrigger>
        <TabsTrigger value="sticker" className="h-full">
          <Sticker aria-hidden /> Stickers
        </TabsTrigger>
      </TabsList>
      <TabsContent value="sound" keepMounted>
        <Editor kind="sound" editable={settings.canEditSounds} editor={sounds} />
      </TabsContent>
      {(["emoji", "sticker"] as const).map((kind) => (
        <TabsContent key={kind} value={kind}>
          {tab === kind && <Editor kind={kind} editable={settings.canEditEmoji} editor={images} />}
        </TabsContent>
      ))}
    </Tabs>
  );
}
