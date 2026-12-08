import type { ComponentType } from "react";
import type { Room } from "@/lib/types";
import type { CallConnectionSample } from "@/lib/call/connection-stats";
import type { CallControls } from "@/hooks/use-room-call";
import { AccountBar, type AccountBarProps } from "@/components/default/sidebar/footer/account";
import { CallBar, type CallBarProps } from "@/components/default/sidebar/footer/call";

export interface SidebarFooterProps {
  call: CallControls;
  connectionStats: readonly CallConnectionSample[];
  room: Room | undefined;
  spaceName: string | undefined;
  openCallRoom: () => void;
  components?: {
    Account?: ComponentType<AccountBarProps>;
    Call?: ComponentType<CallBarProps>;
  };
}

export function SidebarFooter({
  call,
  connectionStats,
  room,
  spaceName,
  openCallRoom,
  components: { Account = AccountBar, Call = CallBar } = {},
}: SidebarFooterProps) {
  return (
    <footer aria-label="Call and account" className="shrink-0 p-2 pt-0">
      <div className="overflow-hidden rounded-xl border border-border bg-sidebar text-foreground shadow-sm">
        {room && call.state.phase === "connected" && (
          <Call
            call={call}
            connectionStats={connectionStats}
            room={room}
            spaceName={spaceName}
            openCallRoom={openCallRoom}
          />
        )}
        <Account call={call} />
      </div>
    </footer>
  );
}
