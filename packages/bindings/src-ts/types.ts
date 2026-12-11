import { z } from "zod";

export const roomSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  lastActivity: z.number().nullish(),
  tags: z.record(z.string(), z.object({ order: z.number().nullish() })).default({}),
  isDirect: z.boolean().default(false),
  isVideo: z.boolean().optional(),
  callMembers: z.array(z.string()).optional(),
  isSpace: z.boolean().default(false),
  canSendMessages: z.boolean().optional(),
  hasUnread: z.boolean().optional(),
  unreadMentions: z.number().int().nonnegative().optional(),
  replacementRoomId: z.string().nullish(),
  directTargets: z.array(z.string()).optional(),
  memberDmIds: z.array(z.string()).default([]),
  children: z.array(z.string()).default([]),
  avatarUrl: z.string().nullable().optional(),
});

export const inviteSchema = roomSchema.pick({ id: true, name: true });
export type RoomInvite = z.infer<typeof inviteSchema>;

export const eventSchema = z.looseObject({
  event_id: z.string(),
  sender: z.string(),
  type: z.string(),
  origin_server_ts: z.number(),
  content: z.record(z.string(), z.unknown()),
  state_key: z.string().optional(),
  unsigned: z.record(z.string(), z.unknown()).optional(),
});

export const historySchema = z.object({
  events: z.array(eventSchema),
  older: z.string().nullable(),
});

export type Room = z.infer<typeof roomSchema>;
export type TimelineEvent = z.infer<typeof eventSchema>;
export type HistoryPage = z.infer<typeof historySchema>;

export interface Credentials {
  server: string;
  username: string;
  password: string;
}
export const sessionSchema = z.object({
  server: z.string(),
  store: z.string(),
  session: z.string(),
});
export type SavedSession = z.infer<typeof sessionSchema>;
export interface MemberProfile {
  name?: string;
  avatar?: Blob;
}

const mxcUri = z.string().startsWith("mxc://");
const encryptedFile = z.looseObject({
  url: mxcUri,
  v: z.string(),
  iv: z.string(),
  key: z.looseObject({ k: z.string(), alg: z.string(), kty: z.string() }),
  hashes: z.record(z.string(), z.string()),
});
export type MediaSource = { url: string } | { file: z.infer<typeof encryptedFile> };

export function mediaSource(url: unknown, file: unknown): MediaSource | undefined {
  if (file != null) {
    const encrypted = encryptedFile.safeParse(file);
    return encrypted.success ? { file: encrypted.data } : undefined;
  }
  return typeof url === "string" && url.startsWith("mxc://") ? { url } : undefined;
}

export const roomSettingsSchema = z.object({
  name: z.string(),
  topic: z.string(),
  alias: z.string().nullable(),
  version: z.string().nullable(),
  encrypted: z.boolean(),
  joinRule: z.string(),
  historyVisibility: z.string(),
  priority: z.enum(["normal", "favourite", "low"]),
  notifications: z.enum(["default", "all", "mentions", "mute"]),
  canInvite: z.boolean(),
  canEditAccess: z.boolean(),
  canEditChildren: z.boolean().optional(),
  canEditHistory: z.boolean(),
  canEditSounds: z.boolean().default(false),
  canEditEmoji: z.boolean().default(false),
  canEditAvatar: z.boolean(),
  canEditName: z.boolean(),
  canEditTopic: z.boolean(),
});
export type RoomSettings = z.infer<typeof roomSettingsSchema>;

export const directorySearchSchema = z.object({
  results: z.array(
    z.object({
      user_id: z.string(),
      display_name: z.string().optional(),
      avatar_url: z.string().optional(),
    }),
  ),
  limited: z.boolean(),
});
export type DirectorySearch = z.infer<typeof directorySearchSchema>;

export const roomMemberSchema = z.object({
  avatarUrl: z.string().nullish(),
  id: z.string(),
  name: z.string(),
  membership: z.string(),
  power: z
    .number()
    .nullable()
    .transform((level) => level ?? Infinity),
});
export type RoomMember = z.infer<typeof roomMemberSchema>;
