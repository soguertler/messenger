import { SidebarFooter, type SidebarFooterProps } from "@/components/default/sidebar/footer";
import type { ComponentType, ReactNode } from "react";
import { Rail, type RailProps } from "@/components/default/sidebar/rail/index";
import { RoomList, type RoomListProps } from "@/components/default/sidebar/room-list";

export interface SidebarProps extends Omit<RoomListProps, "components"> {
  search?: ReactNode;
  footer?: SidebarFooterProps;
  joinedSpaceIds?: readonly string[];
  onSpaceAdded?: (id: string) => void;
  components?: {
    Footer?: ComponentType<SidebarFooterProps>;
    Rail?: ComponentType<RailProps>;
    RoomList?: ComponentType<RoomListProps>;
  };
}

export function Sidebar({
  components: {
    Footer = SidebarFooter,
    Rail: RailView = Rail,
    RoomList: RoomListView = RoomList,
  } = {},
  footer,
  search,
  joinedSpaceIds,
  onSpaceAdded,
  spaceNavigation,
  ...roomListProps
}: SidebarProps) {
  return (
    <div className="messenger-sidebar-shell">
      <div className="messenger-sidebar-body">
        <RailView
          navigation={spaceNavigation}
          joinedSpaceIds={joinedSpaceIds}
          onSpaceAdded={onSpaceAdded}
        />
        <aside className="messenger-sidebar" aria-label="Room list">
          {search}
          <RoomListView spaceNavigation={spaceNavigation} {...roomListProps} />
        </aside>
      </div>
      {footer && <Footer {...footer} />}
    </div>
  );
}
