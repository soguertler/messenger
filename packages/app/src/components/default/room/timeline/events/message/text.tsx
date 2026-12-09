import type { ComponentType } from "react";
import { Text, type MatrixMarkdownProps } from "@/components/shared/text";
import type { TimelineEvent } from "@/lib/types";

export interface TextMessageProps {
  content: TimelineEvent["content"];
  components?: { Text?: ComponentType<MatrixMarkdownProps> };
}

export function TextMessage({
  content,
  components: { Text: TextView = Text } = {},
}: TextMessageProps) {
  const { format, formatted_body, body } = content;
  const formatted =
    format === "org.matrix.custom.html" && typeof formatted_body === "string"
      ? formatted_body
      : undefined;

  return (
    <TextView
      text={formatted ?? (typeof body === "string" ? body : "Message unavailable")}
      formatted={formatted !== undefined}
    />
  );
}
