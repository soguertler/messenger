import type { PreviewKind } from "@/components/default/room/timeline/events/message/attachment/details";

export interface AttachmentPreviewProps {
  kind: PreviewKind;
  name: string;
  url: string;
  text?: string;
  onError: () => void;
}

export function AttachmentPreview({ kind, name, url, text, onError }: AttachmentPreviewProps) {
  switch (kind) {
    case "image":
      return (
        <img
          src={url}
          alt={name}
          className="max-h-80 max-w-full rounded-md object-contain"
          onError={onError}
        />
      );
    case "video":
      return (
        <video
          src={url}
          controls
          preload="metadata"
          className="max-h-80 max-w-full"
          onError={onError}
        />
      );
    case "audio":
      return <audio src={url} controls preload="metadata" onError={onError} />;
    case "text":
      return (
        <pre className="max-h-48 max-w-full overflow-auto rounded bg-muted p-3 text-xs">{text}</pre>
      );
    case "file":
      return null;
  }
}
