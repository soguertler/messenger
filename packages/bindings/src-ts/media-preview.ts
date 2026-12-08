export async function fetchMediaPreview(
  url: string,
  authorization: string | null,
  maxBytes: number,
  signal: AbortSignal,
  redirect: RequestRedirect,
): Promise<Blob> {
  const request = new AbortController();
  const response = await fetch(url, {
    credentials: "omit",
    headers: authorization ? { Authorization: authorization } : {},
    redirect,
    referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, request.signal]),
  });
  const reader = response.body?.getReader();
  try {
    if (!response.ok || !reader) throw new Error("Couldn’t load media preview");
    if (Number(response.headers.get("content-length")) > maxBytes)
      throw new Error("Media preview exceeds its size limit");

    const chunks: BlobPart[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new Blob(chunks);
      size += value.byteLength;
      if (size > maxBytes) throw new Error("Media preview exceeds its size limit");
      chunks.push(new Uint8Array(value));
    }
  } finally {
    request.abort();
    reader?.releaseLock();
  }
}
