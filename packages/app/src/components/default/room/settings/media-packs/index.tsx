import type { ComponentType } from "react";
import type { PackKind } from "@messenger/bindings/client";
import { AudioLines, Smile } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@messenger/shadcn/ui";
import { useMediaPackEditor } from "@/hooks/use-media-pack-editor";
import {
  PackEditor,
  type PackEditorProps,
} from "@/components/default/room/settings/media-packs/editor";
import { RoomPacksSwitch } from "@/components/default/room/settings/media-packs/sharing";
import type { SettingsPanelProps } from "@/components/default/room/settings";

export interface MediaPacksProps extends SettingsPanelProps {
  components?: { Editor?: ComponentType<PackEditorProps> };
}

export function MediaPacks({
  room,
  settings,
  components: { Editor = PackEditor } = {},
}: MediaPacksProps) {
  return (
    <Tabs key={room.id} defaultValue="sound" className="min-w-0 flex-col items-stretch gap-4">
      <RoomPacksSwitch
        roomId={room.id}
        label={room.isSpace ? "Use space packs everywhere" : "Use room packs everywhere"}
      />
      <TabsList aria-label="Pack type" className="h-8 max-w-full shrink-0 self-start">
        <TabsTrigger value="sound" className="h-full px-2.5">
          <AudioLines aria-hidden /> Sounds
        </TabsTrigger>
        <TabsTrigger value="emoji" className="h-full px-2.5">
          <Smile aria-hidden /> Images
        </TabsTrigger>
      </TabsList>
      <TabsContent value="sound" keepMounted>
        <RoomPackEditor
          roomId={room.id}
          kind="sound"
          editable={settings.canEditSounds}
          Editor={Editor}
        />
      </TabsContent>
      <TabsContent value="emoji" keepMounted>
        <RoomPackEditor
          roomId={room.id}
          kind="emoji"
          editable={settings.canEditEmoji}
          Editor={Editor}
        />
      </TabsContent>
    </Tabs>
  );
}

function RoomPackEditor({
  roomId,
  kind,
  editable,
  Editor,
}: {
  roomId: string;
  kind: PackKind;
  editable: boolean;
  Editor: ComponentType<PackEditorProps>;
}) {
  const editor = useMediaPackEditor(roomId, kind);
  return <Editor kind={kind} editable={editable} editor={editor} />;
}
