import { useState, type ComponentType } from "react";
import { FileText } from "lucide-react";
import { useMessengerComponents } from "@/globals";
import type { EventRendererProps } from "@/components/default/room/timeline";
import {
  TextMessage,
  type TextMessageProps,
} from "@/components/default/room/timeline/events/message/text";
import { attachmentDetails } from "@/components/default/room/timeline/events/message/attachment/details";
import {
  AttachmentPreview,
  type AttachmentPreviewProps,
} from "@/components/default/room/timeline/events/message/attachment/preview";
import {
  automaticPreviewBytes,
  useAttachmentPreview,
} from "@/components/default/room/timeline/events/message/attachment/use-preview";

export interface AttachmentMessageProps extends Pick<EventRendererProps, "event"> {
  components?: {
    Preview?: ComponentType<AttachmentPreviewProps>;
    Caption?: ComponentType<TextMessageProps>;
  };
}

export function AttachmentMessage({
  event,
  components: { Preview = AttachmentPreview, Caption = TextMessage } = {},
}: AttachmentMessageProps) {
  const { Button } = useMessengerComponents();
  const { name, size, bytes, kind, original, thumbnail, hasCaption } = attachmentDetails(
    event.content,
  );
  const [attempt, setAttempt] = useState(0);
  const imageWithoutThumbnail = kind === "image" && !thumbnail;
  const smallImage = imageWithoutThumbnail && bytes !== undefined && bytes <= automaticPreviewBytes;
  const showOriginal = attempt > 0 || smallImage;
  const generatedThumbnail =
    !showOriginal && imageWithoutThumbnail && original && "url" in original;
  const source = showOriginal || generatedThumbnail ? original : thumbnail;
  const previewKind = showOriginal ? kind : "image";
  const { preview, loading, failed, onError } = useAttachmentPreview(
    source,
    previewKind === "text",
    attempt,
    generatedThumbnail ? 640 : undefined,
  );
  const canPreviewOriginal = kind !== "file" || Preview !== AttachmentPreview;
  const canLoad = original && canPreviewOriginal && (!showOriginal || failed);
  return (
    <div className="my-1 grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-start gap-2">
      <div className="flex max-w-full flex-wrap items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
        <FileText aria-hidden size={16} className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 font-medium wrap-anywhere">{name}</span>
        {size && <small className="text-muted-foreground">{size}</small>}
        {canLoad && (
          <Button size="sm" variant="outline" onClick={() => setAttempt((value) => value + 1)}>
            {showOriginal ? "Retry" : kind === "image" || thumbnail ? "Load original" : "Load file"}
          </Button>
        )}
      </div>
      {preview && <Preview {...preview} kind={previewKind} name={name} onError={onError} />}
      {failed && <span role="status">Preview unavailable.</span>}
      {loading && <span className="text-sm text-muted-foreground">Loading attachment…</span>}
      {hasCaption && <Caption content={event.content} />}
    </div>
  );
}
