import type { ComponentPropsWithRef } from "react";
import type { LucideIcon } from "lucide-react";
import type { Button } from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";

export interface MessageActionButtonProps extends Omit<
  ComponentPropsWithRef<typeof Button>,
  "children"
> {
  icon: LucideIcon;
  label: string;
}

export function MessageActionButton({ icon: Icon, label, ...props }: MessageActionButtonProps) {
  const { Button } = useMessengerComponents();
  return (
    <Button size="icon-sm" variant="ghost" aria-label={label} title={label} {...props}>
      <Icon aria-hidden />
    </Button>
  );
}
