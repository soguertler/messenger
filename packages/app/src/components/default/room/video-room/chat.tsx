import type { ReactNode } from "react";
import { X } from "lucide-react";
import { useMessengerComponents } from "@/globals";

export interface VideoRoomChatProps {
  id: string;
  onClose: () => void;
  children: ReactNode;
}

export function VideoRoomChat({ id, onClose, children }: VideoRoomChatProps) {
  const { Button } = useMessengerComponents();
  return (
    <aside
      id={id}
      aria-label="Video room chat"
      className="flex h-full min-h-0 min-w-0 flex-col bg-background"
    >
      <div className="flex shrink-0 items-center justify-between border-b px-3 py-1">
        <h2>Chat</h2>
        <Button variant="ghost" size="icon-sm" aria-label="Close chat" onClick={onClose}>
          <X />
        </Button>
      </div>
      {children}
    </aside>
  );
}
