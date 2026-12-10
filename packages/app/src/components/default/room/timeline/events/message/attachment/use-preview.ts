import { useEffect, useEffectEvent, useState } from "react";
import type { MediaSource } from "@/lib/types";
import { useMessengerSession } from "@/session-context";

export const automaticPreviewBytes = 4 * 1024 * 1024;

export function useAttachmentPreview(
  source: MediaSource | undefined,
  readText: boolean,
  attempt: number,
  thumbnailSize?: number,
  retry = 0,
) {
  const { client } = useMessengerSession();
  const [result, setResult] = useState<{ url: string; text?: string } | "failed">();
  // Timeline polling recreates equivalent Matrix source objects.
  const sourceKey = JSON.stringify(source);
  const fetchPreview = useEffectEvent(
    (signal: AbortSignal) =>
      source &&
      client.attachmentPreview(source, {
        maxBytes: attempt > 0 ? 32 * 1024 * 1024 : automaticPreviewBytes,
        signal,
        thumbnailSize,
      }),
  );

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    setResult(undefined);
    if (!sourceKey) return;
    async function load() {
      try {
        const blob = await fetchPreview(signal);
        if (!blob || signal.aborted) return;
        const text = readText ? await blob.slice(0, 4096).text() : undefined;
        if (signal.aborted) return;
        url = URL.createObjectURL(blob.slice(0, blob.size, "application/octet-stream"));
        setResult({ url, ...(text !== undefined && { text }) });
      } catch {
        if (!signal.aborted) setResult("failed");
      }
    }
    void load();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [sourceKey, client, readText, attempt, thumbnailSize, retry]);
  return {
    preview: result === "failed" ? undefined : result,
    failed: result === "failed",
    loading: Boolean(source && !result),
    onError: () => setResult("failed"),
  };
}
