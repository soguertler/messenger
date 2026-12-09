import { useEffect, useState } from "react";
import type { PackKind } from "@messenger/bindings/client";
import { useMessengerSession } from "@/session-context";
import { failure } from "@/lib/matrix";
import type { OrderedMediaPack } from "@/lib/media-packs";

export function useMediaPacks(roomId: string, kind: PackKind, enabled: boolean) {
  const { client } = useMessengerSession();
  const [packs, setPacks] = useState<OrderedMediaPack[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    client
      .mediaPacks(roomId, kind)
      .then((value) => {
        if (active) {
          setPacks(value);
          setError("");
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(failure(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client, roomId, kind, enabled]);
  return { packs, error, loading };
}
