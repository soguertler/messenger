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
          className="h-full max-h-80 w-full min-w-0 object-contain"
          onError={onError}
        />
      );
    case "video":
      return (
        <video
          src={url}
          controls
          preload="metadata"
          className="h-full max-h-80 w-full min-w-0 object-contain"
          onError={onError}
        />
      );
    case "audio":
      return (
        <audio src={url} controls preload="metadata" className="w-full min-w-0" onError={onError} />
      );
    case "text":
      return (
        <pre className="max-h-48 max-w-full overflow-auto rounded bg-muted p-3 text-xs">{text}</pre>
      );
    case "file":
      return null;
  }
}
