import { widgetUrl } from "@/lib/call/widget";

export async function widgetFavicon(url: URL, signal: AbortSignal): Promise<string | undefined> {
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal,
  });
  const reader = response.body?.getReader();
  if (!reader) return;
  try {
    if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) return;
    const decoder = new TextDecoder();
    const limit = 64 * 1024;
    let html = "";
    let bytes = 0;
    while (bytes < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value.subarray(0, limit - bytes), { stream: true });
      bytes += value.byteLength;
      if (/<\/head\s*>/i.test(html)) break;
    }
    const template = document.createElement("template");
    template.innerHTML = html;
    const icon = template.content.querySelector('link[rel~="icon" i][href]')?.getAttribute("href");
    if (!icon) return;
    const resolved = widgetUrl(new URL(icon, url).href);
    return resolved.origin === url.origin ? resolved.href : undefined;
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}
