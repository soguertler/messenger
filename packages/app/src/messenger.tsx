import type { ComponentType } from "react";
import { Shell, type ShellProps } from "@/components/default/shell";

export interface MessengerProps {
  components?: ShellProps["components"] & { Shell?: ComponentType<ShellProps> };
}

export function Messenger({
  components: { Shell: ShellView = Shell, ...shellComponents } = {},
}: MessengerProps) {
  return <ShellView components={shellComponents} />;
}
