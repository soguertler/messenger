import { useState } from "react";
import { failure } from "@/lib/matrix";
import { useMessengerSession } from "@/session-context";

export function useSpaceChildCreation(parentSpaceId?: string) {
  const { client } = useMessengerSession();
  const [unlinkedId, setUnlinkedId] = useState<string>();

  async function createChild(create: () => Promise<string>) {
    const id = unlinkedId ?? (await create());
    if (!parentSpaceId) return id;
    try {
      await client.setSpaceChild(parentSpaceId, id, true);
    } catch (cause) {
      setUnlinkedId(id);
      throw new Error(`Created, but couldn’t add it to the space. ${failure(cause)}`);
    }
    resetLink();
    return id;
  }

  function resetLink() {
    setUnlinkedId(undefined);
  }

  return { createChild, unlinked: !!unlinkedId, resetLink };
}
