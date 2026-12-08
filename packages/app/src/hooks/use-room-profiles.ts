import { createRequestCache } from "@/lib/request-cache";
import { createContext, useMemo } from "react";
import { useMessengerSession } from "@/session-context";
import type { MemberProfile } from "@messenger/bindings/client";

export const RoomProfilesContext = createContext<
  ((userId: string) => Promise<MemberProfile>) | undefined
>(undefined);

export function useRoomProfiles(roomId: string) {
  const { client } = useMessengerSession();
  return useMemo(
    () => createRequestCache((userId) => client.memberProfile(roomId, userId)).load,
    [client, roomId],
  );
}
