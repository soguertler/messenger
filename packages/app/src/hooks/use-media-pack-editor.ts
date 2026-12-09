import { useEffect, useRef, useState } from "react";
import type { SoundIcon } from "@messenger/bindings/client";
import { useMessengerSession } from "@/session-context";
import { failure } from "@/lib/matrix";
import {
  openSound,
  packItems,
  packSupportsImageKind,
  shortcodePattern,
  type MediaPackKind,
  type OrderedMediaPack,
} from "@/lib/media-packs";

function move<T>(items: T[], from: number, to: number) {
  if (from < 0 || to < 0 || from === to) return;
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function useMediaPackEditor(roomId: string, view: MediaPackKind) {
  const { client } = useMessengerSession();
  const [allPacks, setPacks] = useState<OrderedMediaPack[]>([]);
  const [selected, setSelected] = useState<Partial<Record<MediaPackKind, string>>>({});
  const [globalKeys, setGlobalKeys] = useState<string[]>([]);
  const [loadError, setLoadError] = useState("");
  const [editError, setEditError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const running = useRef(false);
  const kind = view === "sticker" ? "emoji" : view;
  const itemKey = kind === "sound" ? "sounds" : "images";
  const packs =
    view === "sound" ? allPacks : allPacks.filter((pack) => packSupportsImageKind(pack, view));
  const pack = packs.find(({ key }) => key === selected[view]) ?? packs[0];

  function select(key?: string) {
    setSelected((current) => ({ ...current, [view]: key }));
  }

  useEffect(() => {
    let active = true;
    void Promise.all([
      client.mediaPacks(roomId, kind, false),
      client.globalMediaPacks(kind, roomId),
    ])
      .then(([rows, keys]) => {
        if (!active) return;
        setPacks(rows.filter(({ content }) => Object.hasOwn(content, itemKey)));
        setGlobalKeys(keys);
      })
      .catch((cause: unknown) => {
        if (active) setLoadError(failure(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client, roomId, kind, itemKey, revision]);

  async function perform(action: () => Promise<void>) {
    if (loading || loadError || running.current) return false;
    running.current = true;
    setSaving(true);
    setEditError("");
    try {
      await action();
      return true;
    } catch (cause) {
      setEditError(failure(cause));
      return false;
    } finally {
      running.current = false;
      setSaving(false);
    }
  }

  function replace(row: OrderedMediaPack | null) {
    if (!row) return;
    setPacks((current) =>
      current.some(({ key }) => key === row.key)
        ? current.map((entry) => (entry.key === row.key ? { ...entry, ...row } : entry))
        : [...current, row],
    );
    select(row.key);
  }

  return {
    packs,
    reorder: (from: string, to: string) => {
      const start = allPacks.findIndex(({ key }) => key === from);
      const end = allPacks.findIndex(({ key }) => key === to);
      const next = move(allPacks, start, end);
      if (!next) return;
      void perform(async () => {
        await client.setMediaPackOrder(
          roomId,
          kind,
          next.map(({ key }) => key),
        );
        setPacks(next);
      });
    },
    reorderSounds: (from: string, to: string) => {
      if (!pack || kind !== "sound") return;
      const keys = packItems(pack, "sound").map(({ shortcode }) => shortcode);
      const soundOrder = move(keys, keys.indexOf(from), keys.indexOf(to));
      if (!soundOrder) return;
      void perform(async () => {
        await client.setSoundOrder(roomId, pack.key, soundOrder);
        setPacks((current) =>
          current.map((entry) => (entry.key === pack.key ? { ...entry, soundOrder } : entry)),
        );
      });
    },
    pack,
    select,
    global: !!pack && globalKeys.includes(pack.key),
    loading,
    pending: loading || saving,
    loadError,
    editError,
    clearEditError: () => setEditError(""),
    retry() {
      setLoading(true);
      setLoadError("");
      setRevision((value) => value + 1);
    },
    create(name: string) {
      const usage = view === "emoji" ? "emoticon" : view === "sticker" ? "sticker" : undefined;
      return perform(async () => replace(await client.createMediaPack(roomId, kind, name, usage)));
    },
    upload(key: string, shortcode: string, description: string, file: File, icon?: SoundIcon) {
      return perform(async () => {
        if (!file.size) throw new Error("Choose a file.");
        const generated = kind === "sound" && !shortcode;
        const mediaKey = generated ? `sound-${crypto.randomUUID()}` : shortcode;
        if (!shortcodePattern.test(mediaKey)) throw new Error("Enter a valid shortcode.");
        const label = generated
          ? description || file.name.replace(/\.[^.]+$/, "").trim() || "Sound"
          : description;
        let duration: number | undefined;
        if (kind === "sound") {
          const sound = await openSound(file, AbortSignal.timeout(5000));
          duration = Math.round(sound.audio.duration * 1000);
          sound.close();
        } else if (
          !/^image\/(png|jpeg|gif|webp|avif)$/.test(file.type) ||
          file.size > 5 * 1024 * 1024
        ) {
          throw new Error("Choose a PNG, JPEG, GIF, WebP or AVIF image up to 5 MiB.");
        }
        replace(
          await client.uploadMediaPackItem(
            roomId,
            kind,
            key,
            mediaKey,
            file,
            label,
            duration,
            icon,
          ),
        );
      });
    },
    setSoundIcon(key: string, shortcode: string, icon: SoundIcon | null) {
      return perform(async () => replace(await client.setSoundIcon(roomId, key, shortcode, icon)));
    },
    removeItem(key: string, shortcode: string) {
      return perform(async () =>
        replace(await client.removeMediaPackItem(roomId, kind, key, shortcode)),
      );
    },
    deletePack(key: string) {
      return perform(async () => {
        await client.deleteMediaPack(roomId, kind, key);
        setPacks((current) => current.filter((entry) => entry.key !== key));
        select(undefined);
      });
    },
    setGlobal(key: string, enabled: boolean) {
      return perform(async () =>
        setGlobalKeys(await client.setGlobalMediaPack(kind, roomId, key, enabled)),
      );
    },
  };
}
