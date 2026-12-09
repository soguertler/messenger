import { useMessengerSession } from "@/session-context";
import { useState } from "react";
import { Check, Link, Star } from "lucide-react";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";
import { roomPermalink } from "@/lib/matrix-room-link";
import type { SettingsEditorProps } from "@/components/default/room/settings";

export function QuickActions({ room, settings, updateSettings }: SettingsEditorProps) {
  const { client } = useMessengerSession();
  const { Button } = useMessengerComponents();
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const favourite = settings.priority === "favourite";

  async function toggleFavourite() {
    setSaving(true);
    setError("");
    const priority = favourite ? "normal" : "favourite";
    try {
      await client.setRoomPriority(room.id, priority);
      updateSettings({ priority });
    } catch (e) {
      setError(failure(e));
    } finally {
      setSaving(false);
    }
  }
  async function copyLink() {
    setError("");
    try {
      await navigator.clipboard.writeText(roomPermalink(settings.alias || room.id));
      setCopied(true);
    } catch (e) {
      setError(failure(e));
    }
  }
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button
        variant={favourite ? "secondary" : "outline"}
        aria-pressed={favourite}
        disabled={saving}
        onClick={toggleFavourite}
      >
        <Star aria-hidden className={favourite ? "fill-current" : undefined} />
        Favourite
      </Button>
      <Button variant="outline" onClick={copyLink}>
        {copied ? <Check aria-hidden /> : <Link aria-hidden />}
        {copied ? "Link copied" : "Copy link"}
      </Button>
      {error && (
        <p role="alert" className="col-span-full text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
