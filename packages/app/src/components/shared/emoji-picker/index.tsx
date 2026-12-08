import { useEffect, useRef, useState } from "react";
import {
  Apple,
  CarFront,
  Clock3,
  Flag,
  Hand,
  LayoutGrid,
  Lightbulb,
  PawPrint,
  Search,
  Shapes,
  Smile,
  Sticker,
  Trophy,
} from "lucide-react";
import { CustomEmoji } from "@/components/shared/custom-emoji";
import { useMessengerComponents } from "@/globals";
import { useMediaPacks } from "@/hooks/use-media-packs";
import { packAvatar, packItems, packName, type PackItem } from "@/lib/media-packs";
import type { UnicodeEmoji } from "@/lib/unicode-emoji";
import { useMessengerSession } from "@/session-context";

type CustomEmojiEntry = {
  id: string;
  type: "custom";
  item: PackItem;
  label: string;
  terms: string;
  pack: string;
};

export type EmojiChoice = UnicodeEmoji | CustomEmojiEntry;

export interface EmojiPickerProps {
  roomId?: string | undefined;
  choose: (entry: EmojiChoice) => void;
}

const categories = [
  { id: 0, label: "Smileys", Icon: Smile },
  { id: 1, label: "People", Icon: Hand },
  { id: 3, label: "Animals and nature", Icon: PawPrint },
  { id: 4, label: "Food and drink", Icon: Apple },
  { id: 5, label: "Travel and places", Icon: CarFront },
  { id: 6, label: "Activities", Icon: Trophy },
  { id: 7, label: "Objects", Icon: Lightbulb },
  { id: 8, label: "Symbols", Icon: Shapes },
  { id: 9, label: "Flags", Icon: Flag },
];
const pageSize = 84;
const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/[:_\s]+/g, " ")
    .trim();

export function EmojiPicker({ roomId, choose }: EmojiPickerProps) {
  const { client } = useMessengerSession();
  return <Picker key={JSON.stringify([client.store, roomId])} roomId={roomId} choose={choose} />;
}

function Picker({ roomId, choose }: EmojiPickerProps) {
  const { Button, Input } = useMessengerComponents();
  const { client } = useMessengerSession();
  const [data, setData] = useState<typeof import("@/lib/unicode-emoji")>();
  const [unicodeError, setUnicodeError] = useState(false);
  const [request, retry] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const [scope, setScope] = useState("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const scroll = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const { packs, error } = useMediaPacks(roomId ?? "", "emoji", !!roomId);

  useEffect(() => {
    let active = true;
    void client
      .emojiRecents()
      .then((items) => {
        if (active) setRecent((current) => (current.length ? current : items));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [client]);

  useEffect(() => {
    let active = true;
    void import("@/lib/unicode-emoji").then(
      (value) => {
        if (active) setData(value);
      },
      () => {
        if (active) setUnicodeError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [request]);

  const packsWithItems = packs.flatMap((pack) => {
    const label = packName(pack);
    const id = JSON.stringify([pack.roomId, pack.key]);
    const entries = packItems(pack, "emoji").map((item): CustomEmojiEntry => ({
      id: JSON.stringify([id, item.shortcode, item.url]),
      type: "custom",
      item,
      label: item.label,
      pack: label,
      terms: `${item.shortcode} ${item.label} ${item.url} ${label}`,
    }));
    return entries.length ? [{ id, label, avatar: packAvatar(pack), entries }] : [];
  });
  const unicode = data?.unicodeEmoji ?? [];
  const variants = data?.emojiSkinVariants ?? [];
  const custom = packsWithItems.flatMap(({ entries }) => entries);
  const all = new Map([...unicode, ...variants, ...custom].map((item) => [item.id, item]));
  const recentEntries = recent.flatMap((id) => all.get(id) ?? []);
  const unicodeSections = categories.map(({ id, label }) => ({
    id: `unicode:${id}`,
    label,
    entries: unicode.filter(({ group }) => group === id),
  }));
  const recentSection = { id: "recent", label: "Recently used", entries: recentEntries };
  const browseSections = [recentSection, ...packsWithItems, ...unicodeSections];
  const normalizedQuery = normalize(query);
  const words = normalizedQuery.split(" ").filter(Boolean);
  const searching = words.length > 0;
  let sections: { id: string; label: string; avatar?: string; entries: readonly EmojiChoice[] }[];
  if (searching) {
    const matches = (entry: EmojiChoice) => {
      const terms = normalize(entry.terms);
      return words.every((word) => terms.includes(word));
    };
    const exact = (entry: EmojiChoice) => {
      const names =
        entry.type === "custom"
          ? [entry.item.shortcode, entry.label]
          : [entry.emoji, entry.label, ...entry.aliases];
      return Number(names.some((name) => normalize(name) === normalizedQuery));
    };
    const results = (entries: readonly EmojiChoice[]) =>
      entries.filter(matches).sort((a, b) => exact(b) - exact(a));
    sections = [
      ...packsWithItems.map((pack) => ({ ...pack, entries: results(pack.entries) })),
      { id: "unicode", label: "Unicode emoji", entries: results([...unicode, ...variants]) },
    ].sort(
      (a, b) => (b.entries[0] ? exact(b.entries[0]) : 0) - (a.entries[0] ? exact(a.entries[0]) : 0),
    );
  } else {
    sections = scope === "all" ? browseSections : browseSections.filter(({ id }) => id === scope);
  }
  const total = sections.reduce((count, section) => count + section.entries.length, 0);
  const first = sections.find(({ entries }) => entries.length)?.entries[0];

  useEffect(() => {
    const sentinel = end.current;
    if (!scroll.current || !sentinel || limit >= total) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setLimit((current) => (current === limit ? Math.min(current + pageSize, total) : current));
      },
      { root: scroll.current, rootMargin: "0px 0px 72px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [limit, total, query, scope]);

  function resetResults() {
    setLimit(pageSize);
    if (scroll.current) scroll.current.scrollTop = 0;
  }

  function browse(next: string) {
    setQuery("");
    setScope(next);
    resetResults();
  }

  const navigation = [
    { id: "all", label: "All emoji", icon: <LayoutGrid aria-hidden /> },
    ...(recentEntries.length
      ? [{ id: "recent", label: recentSection.label, icon: <Clock3 aria-hidden /> }]
      : []),
    ...packsWithItems.map(({ id, label, avatar }) => ({
      id,
      label,
      icon: <CustomEmoji url={avatar} alt="" fallback={<Sticker aria-hidden />} />,
    })),
    ...categories.map(({ id, label, Icon }) => ({
      id: `unicode:${id}`,
      label,
      icon: <Icon aria-hidden />,
    })),
  ];

  function select(entry: EmojiChoice) {
    void client
      .emojiRecents(entry.id)
      .then(setRecent)
      .catch(() => undefined);
    choose(entry);
  }

  let rendered = 0;
  return (
    <div className="grid min-w-0 gap-2">
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute start-2.5 top-2 size-4 text-muted-foreground"
        />
        <Input
          type="search"
          className="bg-muted/40 ps-8"
          aria-label="Search emoji"
          placeholder="Search name or :shortcode:"
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            resetResults();
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (searching && first) select(first);
          }}
        />
      </div>
      <div className="grid h-[min(46dvh,20rem)] min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-2">
        <div
          role="group"
          aria-label="Emoji categories and packs"
          className="flex min-h-0 flex-col items-center gap-0.5 overflow-y-auto overscroll-contain rounded-lg bg-muted/50 p-1 [scrollbar-width:thin]"
        >
          {navigation.map(({ id, label, icon }) => (
            <Button
              key={id}
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={label}
              title={label}
              aria-pressed={!searching && scope === id}
              className="shrink-0 aria-pressed:bg-accent aria-pressed:text-accent-foreground"
              onClick={() => browse(id)}
            >
              {icon}
            </Button>
          ))}
        </div>
        <div
          ref={scroll}
          className="grid min-h-0 min-w-0 content-start gap-3 overflow-y-auto overscroll-contain pe-1"
        >
          {sections.map(({ id, label, avatar, entries }) => {
            const visible = entries.slice(0, Math.max(0, limit - rendered));
            rendered += visible.length;
            if (!visible.length) return null;
            return (
              <section key={id} className="grid min-w-0 gap-1">
                <h3
                  className="flex min-w-0 items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground"
                  title={label}
                >
                  {avatar !== undefined && (
                    <CustomEmoji
                      url={avatar}
                      alt=""
                      fallback={<Sticker aria-hidden className="size-4 shrink-0" />}
                    />
                  )}
                  <span className="truncate">{label}</span>
                </h3>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(2.15rem,1fr))] gap-0.5">
                  {visible.map((entry) => {
                    const title =
                      entry.type === "custom"
                        ? `:${entry.item.shortcode}: · ${entry.pack}`
                        : entry.label;
                    return (
                      <Button
                        key={entry.id}
                        type="button"
                        variant="ghost"
                        aria-label={title}
                        title={title}
                        className="h-9 w-full min-w-0 overflow-hidden rounded-md px-0.5 text-xl"
                        onClick={() => select(entry)}
                      >
                        {entry.type === "unicode" ? (
                          entry.emoji
                        ) : (
                          <CustomEmoji
                            url={entry.item.url}
                            alt=""
                            fallback={<Sticker aria-hidden />}
                          />
                        )}
                      </Button>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {total > limit && <div ref={end} aria-hidden="true" className="h-px" />}
          {!total && !unicodeError && !error && (
            <p role="status" className="p-2 text-sm text-muted-foreground">
              {!data ? "Loading emoji…" : "No matching emoji."}
            </p>
          )}
          {unicodeError && (scope === "all" || scope.startsWith("unicode:") || searching) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setUnicodeError(false);
                retry(request + 1);
              }}
            >
              Retry loading Unicode emoji
            </Button>
          )}
          {error && (scope === "all" || searching) && (
            <p role="alert" className="px-1 text-xs text-destructive">
              Could not load custom emoji.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
