import { createContext, useContext } from "react";
import type { MatrixClient } from "@/lib/matrix";

export const MessengerSessionContext = createContext<{
  client: MatrixClient;
  logout: () => Promise<void>;
} | null>(null);

export function useMessengerSession() {
  const session = useContext(MessengerSessionContext);
  if (!session) throw new Error("An authenticated messenger session is required");
  return session;
}
