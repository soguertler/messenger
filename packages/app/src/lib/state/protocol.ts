import type {
  MatrixClient,
  Room,
  RoomInvite,
  Credentials,
  CallMethod,
  PackKind,
} from "@messenger/bindings/client";

export const actions = [
  "acceptInvite",
  "addRoomWidget",
  "createMediaPack",
  "createRoom",
  "createSpace",
  "joinRoom",
  "joinSpace",
  "joinSpaceChild",
  "setSpaceChild",
  "deleteMediaPack",
  "inviteMember",
  "leaveRoom",
  "removeMediaPackItem",
  "removeReaction",
  "removeRoomWidget",
  "sendMessage",
  "sendSticker",
  "sendAttachment",
  "enableRoomMediaPacks",
  "sendReaction",
  "setAccountPresence",
  "setGlobalMediaPack",
  "setHistoryVisibility",
  "setJoinRule",
  "setRoomName",
  "setRoomNotifications",
  "setRoomPriority",
  "setRoomTopic",
  "setSoundIcon",
  "startDirectMessage",
  "uploadMediaPackItem",
  "uploadRoomAvatar",
] as const satisfies readonly (keyof MatrixClient)[];

export type Action = (typeof actions)[number];

// These endpoints do not record credentials, recovery keys or media reads in the outbox.
export const reads = [
  "accountPresence",
  "accountProfile",
  "attachment",
  "attachmentPreview",
  "formatMarkdown",
  "globalMediaPacks",
  "roomMediaPackSharing",
  "history",
  "historyPage",
  "newerHistory",
  "searchRoomMessages",
  "mediaPacks",
  "memberAvatar",
  "memberProfile",
  "packMedia",
  "publicSpaces",
  "spaceHierarchy",
  "requestOpenIdToken",
  "resolveRoomAlias",
  "retryDecryption",
  "readReceipts",
  "roomAvatar",
  "roomMembers",
  "roomWidgetAvatar",
  "roomWidgetMediaHistory",
  "roomWidgetState",
  "roomWidgetRelations",
  "roomWidgetUrl",
  "roomSettings",
  "roomWidgets",
  "searchUsers",
  "userProfile",
  "widgetAvatar",
  "widgetTurnServers",
] as const satisfies readonly (keyof MatrixClient)[];

export type RoomSnapshot = {
  joinedRooms: Room[];
  invites: RoomInvite[];
  synced: boolean;
  error: string;
};

export type WorkerRestoreStage = "matrix" | "rooms";

export type Selection = {
  room?: string | undefined;
  space?: string | undefined;
  panel?: "settings" | undefined;
};

export type PreferenceValue =
  | string
  | number
  | boolean
  | null
  | PreferenceValue[]
  | { [key: string]: PreferenceValue };

export type LegacyBrowserState = {
  pointer: string | null;
  entries: [string, string][];
  selection: Selection;
};

export type SessionChange = string | null | { revoked: string };

export const sessionChannel = "messenger.session.changed";
export const emojiRecentsKey = "emoji-recents";
export const widgetPermissionKey = (room: string, widget: string) =>
  "widget-permission:" + JSON.stringify([room, widget]);

export interface WidgetPermissions {
  roomEvents: boolean;
  roomMessages: boolean;
  media: boolean;
  deviceMessages: boolean;
  roomPermissions: boolean;
  identity: boolean;
  rtc: boolean;
}

export interface CachedMessageMatch {
  roomId: string;
  eventId: string;
  timestamp: number;
  before: string;
  match: string;
  after: string;
}

export type Request =
  | { type: "login"; credentials: Credentials; account: string }
  | { type: "restore"; browser?: LegacyBrowserState }
  | { type: "recover"; key: string }
  | { type: "logout" }
  | { type: "endSession" }
  | { type: "purgePending" }
  | { type: "emojiRecents"; record?: string }
  | {
      type: "widgetPermission";
      room: string;
      widget: string;
      url: string;
      allowed?: WidgetPermissions;
    }
  | { type: "delete"; account: string }
  | { type: "call"; method: (typeof reads)[number] | Action; args: unknown[] }
  | { type: "preference"; key: string; value?: PreferenceValue }
  | { type: "selection"; value?: Selection }
  | { type: "setMediaPackOrder"; room: string; kind: PackKind; keys: string[] }
  | { type: "setSoundOrder"; room: string; pack: string; keys: string[] }
  | { type: "messageContext"; room: string; event: string }
  | { type: "searchMessages"; query: string }
  | { type: "cachedHistory"; room: string }
  | { type: "markRead"; room: string; event: string }
  | { type: "timeline"; room: string; port: MessagePort }
  | { type: "uploadWidgetFile"; file: Blob }
  | { type: "widget"; args: Parameters<MatrixClient["startRoomWidget"]>; port: MessagePort }
  | { type: "openCall"; room: string; handle: string }
  | { type: "callBackend"; handle: string; method: CallMethod; args: unknown[] }
  | { type: "closeCall"; handle: string }
  | { type: "cancel"; request: number };

export type Response =
  | { id: number; value: unknown }
  | { id: number; error: string; errcode?: string; httpStatus?: number }
  | { id: number; progress: WorkerRestoreStage }
  | { rooms: RoomSnapshot }
  | { notifications: string[] };
