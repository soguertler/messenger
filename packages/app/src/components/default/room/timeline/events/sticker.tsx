import { useState } from "react";
import type { EventRendererProps } from "@/components/default/room/timeline";
import { attachmentDetails } from "@/components/default/room/timeline/events/message/attachment/details";
import { useAttachmentPreview } from "@/components/default/room/timeline/events/message/attachment/use-preview";
import { MessageHeader } from "@/components/default/room/timeline/events/message/message-header";
import { useMessengerComponents } from "@/globals";

export function StickerEvent({ event, sender }: EventRendererProps) {
  const { Button } = useMessengerComponents();
  const { original, thumbnail } = attachmentDetails({ ...event.content, msgtype: "m.image" });
  const [attempt, setAttempt] = useState(0);
  const { preview, loading, onError } = useAttachmentPreview(
    attempt ? original : (thumbnail ?? original),
    false,
    attempt,
  );
  const { body } = event.content;
  const alt = typeof body === "string" && body ? body : "Sticker";

  return (
    <>
      <MessageHeader sender={sender} timestamp={event.origin_server_ts} />
      <div className="mt-1 ps-9">
        {preview ? (
          <img
            src={preview.url}
            alt={alt}
            className="max-h-40 max-w-full object-contain"
            onError={onError}
          />
        ) : loading ? (
          <span role="status" className="text-sm text-muted-foreground">
            Loading sticker…
          </span>
        ) : original ? (
          <Button size="sm" variant="outline" onClick={() => setAttempt((value) => value + 1)}>
            Load sticker · {alt}
          </Button>
        ) : (
          <span className="text-sm text-muted-foreground">{alt}</span>
        )}
      </div>
    </>
  );
}
