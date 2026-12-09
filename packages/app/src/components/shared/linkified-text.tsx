import { linkifyText } from "@/lib/linkify-text";

export function LinkifiedText({ text }: { text: string }) {
  return Array.from(linkifyText(text), ({ value, href }, index) =>
    href ? (
      <a
        key={index}
        href={href}
        target="_blank"
        rel="noreferrer"
        className="text-primary underline"
      >
        {value}
      </a>
    ) : (
      value
    ),
  );
}
