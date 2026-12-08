import { useMessengerSession } from "@/session-context";
import { useState, type SubmitEvent } from "react";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";
import type { SettingsPanelProps } from "@/components/default/room/settings";

export function GeneralSettings({ room, settings, updateSettings, onSaved }: SettingsPanelProps) {
  const { client } = useMessengerSession();
  const { Button, Input, Textarea } = useMessengerComponents();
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
      <label>
        {room.isSpace ? "Space name" : "Room name"}
        <Input
          value={name}
          readOnly={!settings.canEditName}
          disabled={saving}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Topic
        <Textarea
          value={topic}
          readOnly={!settings.canEditTopic}
          disabled={saving}
          onChange={(e) => setTopic(e.target.value)}
        />
      </label>
      {settings.canEditAvatar && (
        <label>
          {room.isSpace ? "Space avatar" : "Room avatar"}
          <Input
            type="file"
            accept="image/*"
            disabled={saving}
            onChange={(e) => setAvatar(e.target.files?.[0])}
          />
        </label>
      )}
      <dl className="grid gap-2 text-sm">
        <div>
          <dt>{room.isSpace ? "Space ID" : "Room ID"}</dt>
          <dd className="select-all wrap-anywhere text-muted-foreground">{room.id}</dd>
        </div>
        {settings.alias && (
          <div>
            <dt>{room.isSpace ? "Space address" : "Room address"}</dt>
            <dd className="select-all wrap-anywhere text-muted-foreground">{settings.alias}</dd>
          </div>
        )}
        {settings.version && (
          <div>
            <dt>{room.isSpace ? "Space version" : "Room version"}</dt>
            <dd>{settings.version}</dd>
          </div>
        )}
      </dl>
      {error && <p role="alert">{error}</p>}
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
          Your room permissions allow viewing these settings only.
        </p>
      )}
    </form>
  );
}
