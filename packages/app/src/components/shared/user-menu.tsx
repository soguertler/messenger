import { createContext, useContext, type ReactElement } from "react";
import { MessageSquare } from "lucide-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@messenger/shadcn/ui";

export const DirectMessageContext = createContext<
  { ownUserId: string; open: (userId: string) => void } | undefined
>(undefined);

export function UserMenu({ userId, children }: { userId: string; children: ReactElement }) {
  const openDirectMessage = useContext(DirectMessageContext);
  if (!openDirectMessage || userId === openDirectMessage.ownUserId) return children;
  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent>
        <ContextMenuItem onClick={() => openDirectMessage.open(userId)}>
          <MessageSquare aria-hidden /> Open direct message
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
