export interface UnreadState {
  hasUnread?: boolean | undefined;
  unreadMentions?: number | undefined;
}

export function unreadDescription({ hasUnread, unreadMentions = 0 }: UnreadState) {
  if (unreadMentions > 0)
    return `${unreadMentions} unread ${unreadMentions === 1 ? "mention" : "mentions"}`;
  return hasUnread ? "Unread messages" : undefined;
}

export function UnreadMarker({ hasUnread, unreadMentions = 0 }: UnreadState) {
  if (unreadMentions > 0)
    return (
      <span
        aria-hidden
        className="min-w-4 shrink-0 rounded-full bg-destructive px-1 text-center text-[10px] leading-4 font-semibold text-white"
      >
        {unreadMentions > 99 ? "99+" : unreadMentions}
      </span>
    );
  return hasUnread ? (
    <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />
  ) : null;
}
