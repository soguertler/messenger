import { createContext } from "react";
import type { MatrixClient } from "@/lib/matrix";
import type { PackItem } from "@/lib/media-packs";

export const EmojiRoomContext = createContext<string | undefined>(undefined);

export async function formatCustomEmoji(
  client: MatrixClient,
  body: string,
  emoji: ReadonlyMap<string, PackItem>,
) {
  if (!emoji.size) return;
  const pattern = /:([a-zA-Z0-9_-]{1,100}):/g;
  const template = document.createElement("template");
  const markdown = await client.formatMarkdown(body);
  if (markdown) template.innerHTML = markdown;
  else template.content.textContent = body;
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  let changed = false;
  for (const node of nodes) {
    if (node.parentElement?.closest("code, pre")) continue;
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const match of node.data.matchAll(pattern)) {
      const item = emoji.get(match[1] ?? "");
      if (!item) continue;
      fragment.append(node.data.slice(offset, match.index));
      const image = document.createElement("img");
      image.setAttribute("data-mx-emoticon", "");
      image.setAttribute("src", item.url);
      image.alt = item.label;
      image.title = match[0];
      image.height = 24;
      fragment.append(image);
      offset = match.index + match[0].length;
    }
    if (!offset) continue;
    fragment.append(node.data.slice(offset));
    node.replaceWith(fragment);
    changed = true;
  }
  return changed ? template.innerHTML : undefined;
}
