import type { MatrixMarkdownExtension } from "@/components/shared/text";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useMessengerSession } from "@/session-context";
import { isMxc } from "@/lib/media-packs";

export interface CustomEmojiProps {
  url: string;
  alt: string;
  title?: string | undefined;
  fallback?: ReactNode;
  className?: string;
}

export function CustomEmoji({
  url,
  alt,
  title,
  fallback,
  className = "inline-block size-[1.4em] object-contain align-text-bottom",
}: CustomEmojiProps) {
  const { client } = useMessengerSession();
  const [image, setImage] = useState<{ url: string; src: string }>();
  useEffect(() => {
    if (!isMxc(url)) return;
    const controller = new AbortController();
    let src: string | undefined;
    void client
      .packMedia(
        url,
        5 * 1024 * 1024,
        AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      )
      .then((blob) => {
        if (controller.signal.aborted || !/^image\/(png|jpeg|gif|webp|avif|apng)$/.test(blob.type))
          return;
        src = URL.createObjectURL(blob);
        setImage({ url, src });
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [client, url]);
  if (image?.url !== url) return fallback ?? (alt ? <span title={title}>{alt}</span> : null);
  return (
    <img
      className={className}
      src={image.src}
      alt={alt}
      title={title}
      onError={() => setImage(undefined)}
    />
  );
}

export function registerEmoji(Emoji: ComponentType<CustomEmojiProps>): MatrixMarkdownExtension {
  return {
    renderImage({ formatted, marked, ...props }) {
      return !formatted || marked ? <Emoji {...props} /> : undefined;
    },
  };
}
