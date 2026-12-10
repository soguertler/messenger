import { useState, type ComponentType } from "react";
import { AudioLines, FileText, Image, LoaderCircle, Play, Video } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@messenger/shadcn/ui";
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
import { DownloadAction } from "@/components/default/room/timeline/events/message/actions/download";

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
  const { name, size, bytes, kind, dimensions, original, thumbnail, hasCaption } =
    attachmentDetails(event.content);
  const [attempt, setAttempt] = useState(0);
  const [thumbnailAttempt, setThumbnailAttempt] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  const visual = kind === "image" || kind === "video";
  const smallImage =
    kind === "image" && !thumbnail && bytes !== undefined && bytes <= automaticPreviewBytes;
  const generatedThumbnail =
    kind === "image" && !thumbnail && !smallImage && original && "url" in original;
  const posterSource = visual
    ? (thumbnail ?? (smallImage || generatedThumbnail ? original : undefined))
    : undefined;
  const poster = useAttachmentPreview(
    posterSource,
    false,
    0,
    generatedThumbnail ? 640 : undefined,
    thumbnailAttempt,
  );
  const media = useAttachmentPreview(
    attempt > 0 && (kind !== "image" || viewerOpen) ? original : undefined,
    kind === "text",
    attempt,
  );

  const request = () => setAttempt((value) => value + 1);
  const download = <DownloadAction event={event} inline />;
  const heading = (
    <div className="min-w-0 flex-1">
      <div className="truncate text-sm font-medium" title={name}>
        {name}
      </div>
      {size && <div className="text-xs text-muted-foreground">{size}</div>}
    </div>
  );
  const status = (label: string, loading = false) => (
    <span role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      {loading && <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />}
      {label}
    </span>
  );
  const preview = (
    item: NonNullable<typeof poster.preview>,
    kindOverride = kind,
    onError = media.onError,
  ) => <Preview {...item} kind={kindOverride} name={name} onError={onError} />;

  let content;
  if (visual) {
    const ratio = dimensions ? dimensions.width / dimensions.height : 16 / 9;
    const frameWidth = Math.min(448, 320 * ratio, dimensions?.width ?? 352);
    const frameClass =
      "relative isolate grid max-w-full place-items-center overflow-hidden rounded-lg bg-muted";
    const frameStyle = { width: frameWidth, aspectRatio: ratio };
    const posterImage = poster.preview && preview(poster.preview, "image", poster.onError);
    if (kind === "image") {
      const shown = media.preview ?? poster.preview;
      content = (
        <Dialog
          open={viewerOpen}
          onOpenChange={(open) => {
            setViewerOpen(open);
            if (!open) setAttempt(0);
          }}
        >
          <div className={frameClass} style={frameStyle}>
            {posterImage}
            {poster.preview ? (
              <DialogTrigger
                aria-label={`Open image ${name}`}
                className="absolute inset-0 cursor-zoom-in rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              />
            ) : poster.loading ? (
              status("Loading image…", true)
            ) : (
              <div className="flex flex-col items-center gap-2 p-2 text-center">
                <Image aria-hidden className="size-5 text-muted-foreground" />
                {original ? (
                  <div className="flex items-center gap-1">
                    <DialogTrigger render={<Button type="button" size="sm" variant="outline" />}>
                      Open image
                    </DialogTrigger>
                    {download}
                  </div>
                ) : (
                  status("Image unavailable")
                )}
              </div>
            )}
          </div>
          {viewerOpen && (
            <DialogContent className="sm:max-w-3xl">
              <DialogTitle className="pe-8 wrap-anywhere">{name}</DialogTitle>
              <div className="grid min-h-24 justify-items-center gap-2">
                {shown && (
                  <img
                    src={shown.url}
                    alt={name}
                    onError={media.preview ? media.onError : poster.onError}
                    className="max-h-[65dvh] max-w-full rounded-lg object-contain"
                  />
                )}
                {media.loading && status("Loading original…", true)}
                {media.failed && status("Couldn’t load the original image.")}
                {!shown && !media.loading && !media.failed && status("Preview unavailable")}
              </div>
              <div className="flex items-center justify-end gap-2">
                {poster.failed && !media.preview && !media.loading && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setThumbnailAttempt((value) => value + 1)}
                  >
                    Retry preview
                  </Button>
                )}
                {original && !smallImage && !media.preview && (
                  <Button size="sm" variant="outline" disabled={media.loading} onClick={request}>
                    {media.failed ? "Retry original" : "Load original"}
                  </Button>
                )}
                {download}
              </div>
            </DialogContent>
          )}
        </Dialog>
      );
    } else {
      content = (
        <div className={frameClass} style={frameStyle}>
          {media.preview ? (
            preview(media.preview)
          ) : (
            <>
              {posterImage}
              <div
                className={`absolute inset-0 grid place-items-center ${poster.preview ? "bg-black/25" : ""}`}
              >
                <div className="flex flex-col items-center gap-2 rounded-lg bg-background/90 p-2">
                  {media.loading ? (
                    status("Loading video…", true)
                  ) : (
                    <>
                      {media.failed && status("Video preview unavailable")}
                      {original ? (
                        <div className="flex items-center gap-1">
                          <Button type="button" size="sm" variant="outline" onClick={request}>
                            <Play aria-hidden /> {media.failed ? "Retry" : "Play video"}
                          </Button>
                          {download}
                        </div>
                      ) : (
                        <Video aria-hidden className="text-muted-foreground" />
                      )}
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      );
    }
  } else {
    const canPreview = kind === "audio" || kind === "text" || Preview !== AttachmentPreview;
    const Icon = kind === "audio" ? AudioLines : FileText;
    content = (
      <div className="grid w-full max-w-md min-w-0 gap-2 rounded-lg border bg-muted/40 p-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
            <Icon aria-hidden className="size-4" />
          </span>
          {heading}
          {original && canPreview && !media.preview && !media.loading && (
            <Button size="sm" variant="ghost" onClick={request}>
              {kind === "audio" && <Play aria-hidden />}
              {media.failed ? "Retry" : kind === "audio" ? "Play audio" : "Preview"}
            </Button>
          )}
          {download}
        </div>
        {media.loading && status("Loading preview…", true)}
        {media.failed && status("Preview unavailable")}
        {media.preview && preview(media.preview)}
      </div>
    );
  }
  return (
    <div className="my-1 grid min-w-0 justify-items-start gap-1.5">
      {content}
      {hasCaption && <Caption content={event.content} />}
    </div>
  );
}
