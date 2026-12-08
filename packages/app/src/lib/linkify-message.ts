import type { Element, ElementContent, Root, Text } from "hast";
import { tokenize } from "linkifyjs";

function linkedText(text: Text): ElementContent[] {
  return tokenize(text.value).map((token) => {
    const { isLink, href, value } = token.toObject("https");
    const label: Text = { type: "text", value };
    if (isLink && /^https?:\/\//i.test(href)) {
      return { type: "element", tagName: "a", properties: { href }, children: [label] };
    }
    return label;
  });
}

function linkifyChildren(parent: Root | Element) {
  for (let index = parent.children.length - 1; index >= 0; index--) {
    const child = parent.children[index]!;
    if (child.type === "text") {
      parent.children.splice(index, 1, ...linkedText(child));
    } else if (child.type === "element" && !["a", "code", "pre"].includes(child.tagName)) {
      linkifyChildren(child);
    }
  }
}

export function linkifyMessage() {
  return linkifyChildren;
}
