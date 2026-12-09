import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@messenger/shadcn/ui";
import { LockKeyhole } from "lucide-react";
import { useMessengerSession } from "@/session-context";
import { useId, useState, type SubmitEvent } from "react";
import type { RoomSettings } from "@messenger/bindings/client";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";
import type { SettingsEditorProps } from "@/components/default/room/settings";

function SettingChoice<T extends string>({
  label,
  description,
  value,
  options,
  editable = true,
  save,
}: {
  label: string;
  description?: string;
  value: T;
  options: Record<T, string>;
  editable?: boolean;
  save: (value: T) => Promise<void>;
}) {
  const { Button } = useMessengerComponents();
  const labelId = useId();
  const descriptionId = useId();
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || value === draft || !editable) return;
    setBusy(true);
    try {
      await save(draft);
      setStatus("Saved");
    } catch (error) {
      setStatus(failure(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="grid min-w-0 gap-2 p-3">
      <p id={labelId} className="text-sm font-medium">
        {label}
      </p>
      {description && (
        <p id={descriptionId} className="text-xs text-muted-foreground">
          {description}
        </p>
      )}
      <Select<T>
        value={draft}
        disabled={!editable || busy}
        onValueChange={(next) => {
          if (next === null) return;
          setDraft(next);
          setStatus("");
        }}
      >
        <SelectTrigger
          aria-labelledby={labelId}
          aria-describedby={description ? descriptionId : undefined}
          className="w-full"
        >
          <SelectValue>{options[draft] ?? draft}</SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {!Object.hasOwn(options, value) && <SelectItem value={value}>{value}</SelectItem>}
          {Object.entries<string>(options).map(([key, text]) => (
            <SelectItem key={key} value={key}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {editable && draft !== value && (
        <Button type="submit" size="sm" className="justify-self-end" disabled={busy}>
          Save {label.toLowerCase()}
        </Button>
      )}
      {status && (
        <span role="status" className="text-sm">
          {status}
        </span>
      )}
    </form>
  );
}

export function AccessSettings({ room, settings, updateSettings }: SettingsEditorProps) {
  const { client } = useMessengerSession();
  return (
    <div className="divide-y rounded-xl border">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-sidebar p-3 text-sm first:rounded-t-xl">
        <span className="flex items-center gap-2 font-medium">
          <LockKeyhole aria-hidden className="size-4 text-muted-foreground" />
          End-to-end encryption
        </span>
        <span className="text-muted-foreground">{settings.encrypted ? "Enabled" : "Off"}</span>
      </div>
      <SettingChoice
        label="Who can join"
        value={settings.joinRule}
        editable={settings.canEditAccess}
        options={{
          invite: "Invited people",
          knock: "People who request to join",
          public: "Anyone",
        }}
        save={async (v) => {
          await client.setJoinRule(room.id, v);
          updateSettings({ joinRule: v });
        }}
      />
      <SettingChoice
        label="Message history"
        description="Changes apply to future messages."
        value={settings.historyVisibility}
        editable={settings.canEditHistory}
        options={{
          joined: "Since joining",
          invited: "Since invitation",
          shared: "All history for members",
          world_readable: "Anyone, including non-members",
        }}
        save={async (v) => {
          await client.setHistoryVisibility(room.id, v);
          updateSettings({ historyVisibility: v });
        }}
      />
    </div>
  );
}

export function PreferenceSettings({ room, settings, updateSettings }: SettingsEditorProps) {
  const { client } = useMessengerSession();
  return (
    <div className="divide-y rounded-xl border">
      <SettingChoice<RoomSettings["notifications"]>
        label="Notifications"
        value={settings.notifications}
        options={{
          default: "Use account default",
          all: "All messages",
          mentions: "Mentions and keywords",
          mute: "Mute",
        }}
        save={async (v) => {
          await client.setRoomNotifications(room.id, v);
          updateSettings({ notifications: v });
        }}
      />
      <SettingChoice<RoomSettings["priority"]>
        label={room.isSpace ? "Space list priority" : "Room list priority"}
        value={settings.priority}
        options={{ normal: "Normal", favourite: "Favourite", low: "Low priority" }}
        save={async (priority) => {
          await client.setRoomPriority(room.id, priority);
          updateSettings({ priority });
        }}
      />
    </div>
  );
}
