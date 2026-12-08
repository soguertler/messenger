import { useMessengerSession } from "@/session-context";
import { useState, type SubmitEvent } from "react";
import type { RoomSettings } from "@messenger/bindings/client";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";
import type { SettingsEditorProps } from "@/components/default/room/settings";

function SettingChoice<T extends string>({
  label,
  value,
  options,
  editable = true,
  save,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  editable?: boolean;
  save: (value: T) => Promise<void>;
}) {
  const { Button } = useMessengerComponents();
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
    <form onSubmit={submit} className="grid gap-2">
      <label>
        {label}
        <select
          className="rounded-md border border-input bg-background p-2"
          value={draft}
          disabled={!editable || busy}
          onChange={(e) => {
            setDraft(e.target.value as T);
            setStatus("");
          }}
        >
          {!Object.hasOwn(options, value) && <option value={value}>{value}</option>}
          {Object.entries<string>(options).map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </select>
      </label>
      {editable && draft !== value && (
        <Button type="submit" className="justify-self-start" disabled={busy}>
          Save {label.toLowerCase()}
        </Button>
      )}
      {status && <span role="status">{status}</span>}
    </form>
  );
}

export function AccessSettings({ room, settings, updateSettings }: SettingsEditorProps) {
  const { client } = useMessengerSession();
  return (
    <div className="grid gap-4">
      <p>End-to-end encryption: {settings.encrypted ? "Enabled" : "Off"}</p>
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
    <div className="grid gap-4">
      <SettingChoice<RoomSettings["priority"]>
        label="Room list priority"
        value={settings.priority}
        options={{ normal: "Normal", favourite: "Favourite", low: "Low priority" }}
        save={async (priority) => {
          await client.setRoomPriority(room.id, priority);
          updateSettings({ priority });
        }}
      />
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
    </div>
  );
}
