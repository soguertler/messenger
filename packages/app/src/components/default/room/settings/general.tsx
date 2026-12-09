import { useMessengerSession } from "@/session-context";
import { useState, type SubmitEvent } from "react";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";
import type { SettingsPanelProps } from "@/components/default/room/settings";

export function GeneralSettings({ room, settings, updateSettings, onSaved }: SettingsPanelProps) {
  const { client } = useMessengerSession();
  const { Button, Input, Textarea, RoomIcon } = useMessengerComponents();
  const [name, setName] = useState(settings.name);
  const [topic, setTopic] = useState(settings.topic);
  const [avatar, setAvatar] = useState<File>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const nameChanged = settings.canEditName && name !== settings.name;
  const topicChanged = settings.canEditTopic && topic !== settings.topic;
  async function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving || (!nameChanged && !topicChanged && !avatar)) return;
    setSaving(true);
    setError("");
    try {
      if (nameChanged) {
        await client.setRoomName(room.id, name);
        updateSettings({ name });
      }
      if (topicChanged) {
        await client.setRoomTopic(room.id, topic);
        updateSettings({ topic });
      }
      if (avatar) await client.uploadRoomAvatar(room.id, avatar);
      onSaved();
    } catch (e) {
      setError(failure(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <form className="grid gap-4" onSubmit={save}>
      <div className="grid gap-4 rounded-xl border p-3">
        <div className="flex items-center gap-3">
          <div className="shrink-0 [&_[data-slot=avatar]]:size-10 [&_[data-slot=avatar-fallback]]:text-base">
            <RoomIcon room={room} />
          </div>
          {settings.canEditAvatar && (
            <label className="min-w-0 flex-1 text-sm font-medium">
              {room.isSpace ? "Space avatar" : "Room avatar"}
              <Input
                type="file"
                accept="image/*"
                disabled={saving}
                onChange={(e) => setAvatar(e.target.files?.[0])}
              />
            </label>
          )}
        </div>
        <label className="text-sm font-medium">
          {room.isSpace ? "Space name" : "Room name"}
          <Input
            value={name}
            readOnly={!settings.canEditName}
            disabled={saving}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="text-sm font-medium">
          Topic
          <Textarea
            value={topic}
            readOnly={!settings.canEditTopic}
            disabled={saving}
            onChange={(e) => setTopic(e.target.value)}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {settings.canEditName || settings.canEditTopic || settings.canEditAvatar ? (
        <Button
          className="justify-self-end"
          type="submit"
          disabled={saving || (!nameChanged && !topicChanged && !avatar)}
        >
          {saving ? "Saving…" : "Save changes"}
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">
          You have read-only access to these settings.
        </p>
      )}
      <details className="rounded-xl border bg-sidebar p-3">
        <summary className="cursor-pointer text-sm font-medium">Matrix details</summary>
        <dl className="mt-3 grid gap-2 text-xs">
          <div>
            <dt className="font-medium">{room.isSpace ? "Space ID" : "Room ID"}</dt>
            <dd className="select-all wrap-anywhere text-muted-foreground">{room.id}</dd>
          </div>
          {settings.alias && (
            <div>
              <dt className="font-medium">{room.isSpace ? "Space address" : "Room address"}</dt>
              <dd className="select-all wrap-anywhere text-muted-foreground">{settings.alias}</dd>
            </div>
          )}
          {settings.version && (
            <div>
              <dt className="font-medium">{room.isSpace ? "Space version" : "Room version"}</dt>
              <dd>{settings.version}</dd>
            </div>
          )}
        </dl>
      </details>
    </form>
  );
}
