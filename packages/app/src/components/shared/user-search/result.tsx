import { UserMenu } from "@/components/shared/user-menu";
import type { DirectorySearch } from "@messenger/bindings/client";
import { useMessengerComponents } from "@/globals";
export interface UserSearchResultProps {
  user: DirectorySearch["results"][number];
  onSelect: (user: DirectorySearch["results"][number]) => void;
}
export function UserSearchResult({ user, onSelect }: UserSearchResultProps) {
  const { Button, UserAvatar } = useMessengerComponents();
  return (
    <UserMenu userId={user.user_id}>
      <Button
        type="button"
        variant="ghost"
        className="h-auto w-full justify-start text-start"
        onClick={() => onSelect(user)}
      >
        <UserAvatar userId={user.user_id} name={user.display_name ?? user.user_id} />
        <span className="grid min-w-0">
          <span className="truncate">{user.display_name ?? user.user_id}</span>
          {user.display_name && (
            <small className="truncate text-muted-foreground">{user.user_id}</small>
          )}
        </span>
      </Button>
    </UserMenu>
  );
}
