import { deleteAccountStore, openAccountStore } from "./account-store";
import { fetchMediaPreview } from "./media-preview";
import { soundIconKey, soundIconSchema, type SoundIcon } from "./sound-icon";
import { z } from "zod";
import { joinRoomCall } from "./call";
import type { RtcBackend } from "./call-backend";
export { callMethods, type CallMethod, type RtcBackend } from "./call-backend";
import type { MatrixClient as WasmClient } from "../pkg/messenger_bindings";
import {
  roomSchema,
  inviteSchema,
  type RoomInvite,
  roomSettingsSchema,
  roomMemberSchema,
  directorySearchSchema,
  type DirectorySearch,
  type RoomMember,
  type RoomSettings,
  eventSchema,
  historySchema,
  sessionSchema,
  type Room,
  type TimelineEvent,
  type HistoryPage,
  type Credentials,
  type MediaSource,
  type MemberProfile,
  type SavedSession,
} from "./types";
export { soundIconKey, soundIconSchema, type SoundIcon } from "./sound-icon";
export { mediaSource } from "./types";
export type {
  RoomInvite,
  DirectorySearch,
  RoomMember,
  RoomSettings,
  Room,
  TimelineEvent,
  HistoryPage,
  Credentials,
  MediaSource,
  MemberProfile,
  SavedSession,
} from "./types";

async function bindings() {
  const sdk = await import("../pkg/messenger_bindings");
  await sdk.default();
  return sdk.MatrixClient;
}
function blob(bytes: Uint8Array) {
  return new Blob([new Uint8Array(bytes)]);
}
const rooms = roomSchema.array();
const events = eventSchema.array();

const packRow = z.object({
  roomId: z.string(),
  roomName: z.string(),
  avatarUrl: z.string().nullable(),
  key: z.string(),
  content: z.record(z.string(), z.unknown()),
});
export type MediaPack = z.infer<typeof packRow>;
const presence = z.enum(["online", "unavailable", "offline"]);
export type AccountPresence = z.infer<typeof presence>;
export type PackKind = "sound" | "emoji";

const roomWidget = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  waitForLoad: z.boolean(),
  avatarUrl: z.string().nullish(),
});
export type RoomWidget = z.infer<typeof roomWidget>;

export class MatrixClient {
  private constructor(
    private readonly raw: WasmClient,
    readonly store: string,
  ) {}

  static deleteStore(store: string) {
    return deleteAccountStore(store);
  }

  static async login(
    { server, username, password }: Credentials,
    store: string,
  ): Promise<MatrixClient> {
    const sdk = await bindings();
    const raw = await openAccountStore(store, () => sdk.login(server, username, password, store));
    return new MatrixClient(raw, store);
  }

  static async restore(saved: SavedSession): Promise<MatrixClient> {
    const sdk = await bindings();
    const { server, store, session } = saved;
    const raw = await openAccountStore(store, () => sdk.restore(server, store, session));
    return new MatrixClient(raw, store);
  }

  static parseSession(json: string): SavedSession {
    return sessionSchema.parse(JSON.parse(json));
  }

  joinRoomCall(
    roomId: string,
    service: string | undefined,
    signal: AbortSignal,
    onError: (error: unknown) => void,
  ) {
    const backend = this.openCallBackend(roomId);
    return joinRoomCall(
      backend,
      roomId,
      service,
      signal,
      onError,
      (host) => backend.rtc(host),
      () => {
        backend.close();
        backend.free();
      },
    );
  }

  openCallBackend(roomId: string) {
    return this.raw.call_backend(roomId);
  }
  async accountProfile() {
    return z
      .object({ name: z.string().nullish(), avatarUrl: z.string().nullish() })
      .parse(JSON.parse(await this.raw.account_profile()));
  }
  async userProfile(userId: string) {
    return z
      .object({ name: z.string().nullish(), avatarUrl: z.string().nullish() })
      .parse(JSON.parse(await this.raw.user_profile(userId)));
  }
  async accountPresence() {
    return presence.parse(await this.raw.account_presence());
  }
  setAccountPresence(value: AccountPresence) {
    return this.raw.set_account_presence(value);
  }
  get userId(): string {
    return this.raw.own_user_id();
  }
  sendReaction(roomId: string, eventId: string, key: string): Promise<string> {
    return this.raw.send_reaction(roomId, eventId, key);
  }
  removeReaction(roomId: string, reactionId: string): Promise<string> {
    return this.raw.remove_reaction(roomId, reactionId);
  }
  session(): string {
    return this.raw.session();
  }
  logout(): Promise<void> {
    return this.raw.logout();
  }
  get verified(): boolean {
    return this.raw.is_verified();
  }
  verifyWithRecoveryKey(key: string): Promise<void> {
    return this.raw.verify_with_recovery_key(key);
  }
  async syncRooms(): Promise<Room[]> {
    return (await this.syncRoomChanges()).rooms;
  }
  async syncRoomChanges() {
    const response = z
      .union([
        z.object({ rooms, notifications: z.string().array() }),
        z.object({ sessionRevoked: z.literal(true) }),
      ])
      .parse(JSON.parse(await this.raw.rooms()));
    if ("sessionRevoked" in response) {
      throw Object.assign(new Error("Your Matrix session was revoked. Sign in again."), {
        errcode: "M_UNKNOWN_TOKEN",
      });
    }
    return response;
  }
  async cachedRooms(): Promise<Room[]> {
    return rooms.parse(JSON.parse(await this.raw.cached_rooms()));
  }
  startDirectMessage(userId: string): Promise<string> {
    return this.raw.start_dm(userId);
  }
  async syncVideoRooms() {
    const json = await this.raw.sync_video_rooms();
    if (json !== undefined) return z.record(z.string(), z.string().array()).parse(JSON.parse(json));
    return undefined;
  }
  createRoom(
    name: string,
    access: "private" | "public-local" = "private",
    video = false,
  ): Promise<string> {
    return this.raw.create_room(name, access === "public-local", video);
  }
  async invitedRooms(): Promise<RoomInvite[]> {
    return inviteSchema.array().parse(JSON.parse(await this.raw.invited_rooms()));
  }
  leaveRoom(id: string): Promise<void> {
    return this.raw.leave_room(id);
  }
  acceptInvite(id: string): Promise<void> {
    return this.raw.accept_invite(id);
  }
  async spaceHierarchy(spaceId: string, from?: string) {
    return z
      .object({
        rooms: z.array(
          z.object({
            room_id: z.string(),
            name: z.string().nullish(),
            topic: z.string().nullish(),
            canonical_alias: z.string().nullish(),
            avatar_url: z.string().nullish(),
            room_type: z.string().nullish(),
            join_rule: z.string().optional(),
            num_joined_members: z.number(),
          }),
        ),
        next: z.string().nullable(),
      })
      .parse(JSON.parse(await this.raw.space_hierarchy(spaceId, from)));
  }
  joinSpaceChild(spaceId: string, roomId: string) {
    return this.raw.join_space_child(spaceId, roomId);
  }
  async publicSpaces(server: string, query: string, since?: string) {
    return z
      .object({
        spaces: z.array(
          z.object({
            room_id: z.string(),
            name: z.string().optional(),
            topic: z.string().optional(),
            canonical_alias: z.string().optional(),
            avatar_url: z.string().optional(),
            num_joined_members: z.number(),
          }),
        ),
        next: z.string().nullable(),
      })
      .parse(JSON.parse(await this.raw.public_spaces(server, query, since)));
  }
  joinSpace(id: string, server: string) {
    return this.raw.join_space(id, server);
  }
  async resolveRoomAlias(alias: string) {
    return z
      .object({ id: z.string(), via: z.array(z.string()) })
      .parse(JSON.parse(await this.raw.resolve_room_alias(alias)));
  }
  joinRoom(id: string, via: string[]) {
    return this.raw.join_room(id, via);
  }
  createSpace(name: string, topic: string, isPublic: boolean) {
    return this.raw.create_space(name, topic, isPublic);
  }
  setSpaceChild(spaceId: string, roomId: string, linked: boolean) {
    return this.raw.set_space_child(spaceId, roomId, linked);
  }
  async history(roomId: string): Promise<TimelineEvent[]> {
    return events.parse(JSON.parse(await this.raw.history(roomId)));
  }
  async retryDecryption(roomId: string, encrypted: TimelineEvent[]): Promise<TimelineEvent[]> {
    return events.parse(
      JSON.parse(await this.raw.retry_decryption(roomId, JSON.stringify(encrypted))),
    );
  }

  async readReceipts(roomId: string, eventIds: string[]) {
    const json = await this.raw.read_receipts(roomId, JSON.stringify(eventIds));
    return z.record(z.string(), z.string()).parse(JSON.parse(json));
  }

  async markRead(roomId: string, eventId: string) {
    await this.raw.mark_read(roomId, eventId);
  }

  // A null batch requests a snapshot, both on subscription and after a sync gap.
  async *timelineUpdates(
    roomId: string,
    signal: AbortSignal,
    onReceiptsChanged?: () => void,
  ): AsyncGenerator<TimelineEvent[] | null> {
    const stream = this.raw.room_timeline(roomId);
    const close = () => stream.close();
    signal.addEventListener("abort", close);
    try {
      if (signal.aborted) return;
      yield null;
      while (!signal.aborted) {
        const json = await stream.next_batch();
        if (json === undefined || signal.aborted) return;
        const batch = z
          .object({ events, receiptsChanged: z.boolean() })
          .nullable()
          .parse(JSON.parse(json));
        if (batch?.receiptsChanged) onReceiptsChanged?.();
        if (!batch || batch.events.length) yield batch?.events ?? null;
      }
    } finally {
      signal.removeEventListener("abort", close);
      stream.free();
    }
  }

  async searchRoomMessages(query: string) {
    return eventSchema
      .extend({ room_id: z.string() })
      .array()
      .parse(JSON.parse(await this.raw.search_room_messages(query)));
  }

  async messageContext(room: string, event: string) {
    return historySchema
      .extend({ newer: z.string().nullable() })
      .parse(JSON.parse(await this.raw.message_context(room, event)));
  }

  async newerHistory(room: string, from: string) {
    return z
      .object({ events, newer: z.string().nullable() })
      .parse(JSON.parse(await this.raw.newer_history(room, from)));
  }

  async historyPage(roomId: string, from?: string): Promise<HistoryPage> {
    return historySchema.parse(JSON.parse(await this.raw.history_page(roomId, from)));
  }
  async cachedHistory(roomId: string): Promise<HistoryPage | undefined> {
    const json = await this.raw.cached_history(roomId);
    return json === undefined ? undefined : historySchema.parse(JSON.parse(json));
  }
  async roomSettings(roomId: string): Promise<RoomSettings> {
    return roomSettingsSchema.parse(JSON.parse(await this.raw.room_settings(roomId)));
  }
  async requestOpenIdToken() {
    return z
      .object({ access_token: z.string().min(1), matrix_server_name: z.string().min(1) })
      .parse(JSON.parse(await this.raw.request_openid_token()));
  }
  async searchUsers(query: string): Promise<DirectorySearch> {
    return directorySearchSchema.parse(JSON.parse(await this.raw.search_users(query)));
  }
  async roomMembers(roomId: string): Promise<RoomMember[]> {
    return roomMemberSchema.array().parse(JSON.parse(await this.raw.room_members(roomId)));
  }
  inviteMember(roomId: string, userId: string) {
    return this.raw.invite_member(roomId, userId);
  }
  setJoinRule(roomId: string, value: string) {
    return this.raw.set_join_rule(roomId, value);
  }
  setHistoryVisibility(roomId: string, value: string) {
    return this.raw.set_history_visibility(roomId, value);
  }
  setRoomPriority(roomId: string, value: RoomSettings["priority"]) {
    return this.raw.set_room_priority(roomId, value);
  }
  setRoomNotifications(roomId: string, value: RoomSettings["notifications"]) {
    return this.raw.set_room_notifications(roomId, value);
  }
  async uploadRoomAvatar(roomId: string, file: File) {
    await this.raw.upload_room_avatar(roomId, file.type, new Uint8Array(await file.arrayBuffer()));
  }
  setRoomName(roomId: string, name: string): Promise<void> {
    return this.raw.set_room_name(roomId, name);
  }
  setRoomTopic(roomId: string, topic: string): Promise<void> {
    return this.raw.set_room_topic(roomId, topic);
  }
  formatMarkdown(body: string) {
    return this.raw.format_markdown(body);
  }
  sendMessage(
    roomId: string,
    body: string,
    html?: string,
    transactionId?: string,
  ): Promise<string> {
    return this.raw.send(roomId, body, html, transactionId);
  }
  async roomAvatar(roomId: string): Promise<Blob | undefined> {
    const bytes = await this.raw.room_avatar(roomId);
    return bytes && blob(bytes);
  }
  async sendAttachment(roomId: string, file: File, transactionId?: string) {
    return this.raw.send_attachment(
      roomId,
      file.name,
      file.type || "application/octet-stream",
      new Uint8Array(await file.arrayBuffer()),
      transactionId ?? crypto.randomUUID(),
    );
  }
  sendSticker(
    roomId: string,
    url: string,
    body: string,
    info: Record<string, unknown>,
    transactionId = crypto.randomUUID(),
  ) {
    return this.raw.send_sticker(roomId, url, body, JSON.stringify(info), transactionId);
  }
  async memberAvatar(roomId: string, userId: string): Promise<Blob | undefined> {
    const bytes = await this.raw.member_avatar(roomId, userId);
    return bytes && blob(bytes);
  }
  async memberProfile(roomId: string, userId: string, withAvatar = true): Promise<MemberProfile> {
    const [name, avatar] = await Promise.all([
      this.raw.member_name(roomId, userId),
      withAvatar ? this.memberAvatar(roomId, userId).catch(() => undefined) : undefined,
    ]);
    return { ...(name && { name }), ...(avatar && { avatar }) };
  }
  async mediaPacks(roomId: string, kind: PackKind, available = true): Promise<MediaPack[]> {
    return packRow.array().parse(JSON.parse(await this.raw.media_packs(roomId, kind, available)));
  }
  async createMediaPack(
    roomId: string,
    kind: PackKind,
    name: string,
    usage: boolean | "emoticon" | "sticker" = false,
  ) {
    return this.editMediaPack(roomId, kind, crypto.randomUUID(), {
      type: "create",
      name,
      ...(typeof usage === "boolean" ? { sticker_only: usage } : { usage }),
    });
  }
  async deleteMediaPack(roomId: string, kind: PackKind, key: string) {
    await this.editMediaPack(roomId, kind, key, { type: "delete" });
  }
  async removeMediaPackItem(roomId: string, kind: PackKind, key: string, shortcode: string) {
    return this.editMediaPack(roomId, kind, key, { type: "remove", shortcode });
  }
  async uploadMediaPackItem(
    roomId: string,
    kind: PackKind,
    key: string,
    shortcode: string,
    file: File,
    description: string,
    duration?: number,
    soundIcon?: SoundIcon,
  ) {
    const icon = soundIcon && soundIconSchema.parse(soundIcon);
    const mime = file.type || "application/octet-stream";
    const url = await this.raw.upload_pack_media(mime, new Uint8Array(await file.arrayBuffer()));
    return this.editMediaPack(roomId, kind, key, {
      type: "add",
      shortcode,
      item: {
        url,
        ...(description && { body: description }),
        ...(icon && { [soundIconKey]: icon }),
        ...(duration !== undefined && { info: { duration, size: file.size, mimetype: mime } }),
      },
    });
  }
  async setSoundIcon(roomId: string, key: string, shortcode: string, icon: SoundIcon | null) {
    return this.editMediaPack(roomId, "sound", key, {
      type: "set_sound_icon",
      shortcode,
      icon: icon === null ? null : soundIconSchema.parse(icon),
    });
  }
  private async editMediaPack(
    roomId: string,
    kind: PackKind,
    key: string,
    edit: Record<string, unknown>,
  ) {
    const json = await this.raw.edit_media_pack(roomId, kind, key, JSON.stringify(edit));
    return packRow.nullable().parse(JSON.parse(json));
  }
  async globalMediaPacks(kind: PackKind, roomId: string) {
    return z
      .string()
      .array()
      .parse(JSON.parse(await this.raw.global_media_pack_keys(kind, roomId)));
  }
  async setGlobalMediaPack(kind: PackKind, roomId: string, key: string, enabled: boolean) {
    const json = await this.raw.set_global_media_pack(kind, roomId, key, enabled);
    return z.string().array().parse(JSON.parse(json));
  }
  async roomMediaPackSharing(roomId: string) {
    const groups = await Promise.all(
      (["sound", "emoji"] as const).map(async (kind) => {
        const [packs, selected] = await Promise.all([
          this.mediaPacks(roomId, kind, false),
          this.globalMediaPacks(kind, roomId),
        ]);
        const field = kind === "sound" ? "sounds" : "images";
        return packs
          .filter(
            ({ content }) => z.record(z.string(), z.unknown()).safeParse(content[field]).success,
          )
          .map(({ key }) => selected.includes(key));
      }),
    );
    const selected = groups.flat();
    return {
      available: selected.length > 0,
      enabled: selected.length > 0 && selected.every(Boolean),
    };
  }
  async enableRoomMediaPacks(roomId: string, enabled = true) {
    await this.raw.set_global_media_pack("sound", roomId, undefined, enabled);
    await this.raw.set_global_media_pack("emoji", roomId, undefined, enabled);
    return this.roomMediaPackSharing(roomId);
  }
  async packMedia(mxc: string, limit: number, signal: AbortSignal) {
    const { url, token } = z
      .object({ url: z.string().url(), token: z.string() })
      .parse(JSON.parse(this.raw.pack_media_request(mxc)));
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + token },
      redirect: "follow",
      signal,
    });
    if (!response.ok || !response.body) throw new Error("Media download failed.");
    const reader = response.body.getReader();
    const chunks: BlobPart[] = [];
    let size = 0;
    try {
      if (Number(response.headers.get("content-length")) > limit)
        throw new Error("Media exceeds the size limit.");
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) throw new Error("Media exceeds the size limit.");
        chunks.push(new Uint8Array(value));
      }
    } finally {
      void reader.cancel().catch(() => undefined);
    }
    return new Blob(chunks, { type: response.headers.get("content-type") ?? "" });
  }
  async roomWidgets(roomId: string) {
    return z
      .object({ widgets: roomWidget.array(), canEdit: z.boolean() })
      .parse(JSON.parse(await this.raw.room_widgets(roomId)));
  }
  async addRoomWidget(
    roomId: string,
    name: string,
    url: string,
    avatarUrl?: string,
  ): Promise<RoomWidget> {
    const id = crypto.randomUUID();
    await this.raw.add_room_widget(roomId, id, name, url, avatarUrl);
    return { id, name: name.trim(), url, waitForLoad: true, avatarUrl };
  }
  widgetAvatar(uri: string, signal = new AbortController().signal) {
    return this.attachmentPreview(
      { url: uri },
      { maxBytes: 1024 * 1024, signal, thumbnailSize: 64, redirect: "error" },
    );
  }
  async roomWidgetRelations(
    roomId: string,
    eventId: string,
    type: string,
    from: string | undefined,
    limit: number,
  ) {
    return z
      .object({ chunk: z.array(z.unknown()), next_batch: z.string().nullable() })
      .parse(JSON.parse(await this.raw.room_widget_relations(roomId, eventId, type, from, limit)));
  }
  async roomWidgetState(roomId: string, type: string, keys: string[] | undefined, limit: number) {
    return z
      .array(z.unknown())
      .parse(JSON.parse(await this.raw.room_widget_state(roomId, type, keys, limit)));
  }
  async roomWidgetMediaHistory(roomId: string, widgetId: string, type: string, limit: number) {
    return z
      .array(z.unknown())
      .parse(JSON.parse(await this.raw.room_widget_media_history(roomId, widgetId, type, limit)));
  }
  async roomWidgetAvatar(roomId: string, uri: string): Promise<Blob | undefined> {
    const bytes = await this.raw.room_widget_avatar(roomId, uri);
    return bytes && blob(bytes);
  }
  removeRoomWidget(roomId: string, id: string) {
    return this.raw.remove_room_widget(roomId, id);
  }
  roomWidgetUrl(roomId: string, widget: RoomWidget, template: string, language: string) {
    return this.raw.room_widget_url(roomId, widget.id, template, language);
  }
  async widgetTurnServers(roomId: string) {
    return z
      .object({
        username: z.string(),
        password: z.string(),
        uris: z.array(z.string()),
        ttl: z.number(),
      })
      .parse(JSON.parse(await this.raw.widget_turn_servers(roomId)));
  }
  async uploadWidgetFile(file: Blob) {
    if (!file.size || file.size > 10 * 1024 * 1024)
      throw new Error("Widget files must be 10 MiB or smaller.");
    return this.raw.upload_pack_media(
      file.type || "application/octet-stream",
      new Uint8Array(await file.arrayBuffer()),
    );
  }
  startRoomWidget(
    roomId: string,
    widget: RoomWidget,
    roomAccess: boolean,
    roomMessages = false,
    extra?: {
      media: boolean;
      deviceMessages: boolean;
      roomPermissions: boolean;
      identity?: boolean;
      rtc?: boolean;
    },
  ) {
    return this.raw.start_room_widget(
      roomId,
      widget.id,
      widget.url,
      widget.waitForLoad,
      JSON.stringify({ roomAccess, roomMessages, ...extra }),
    );
  }
  async attachmentPreview(
    source: MediaSource,
    {
      maxBytes,
      signal,
      thumbnailSize,
      redirect = "follow",
    }: {
      maxBytes: number;
      signal: AbortSignal;
      thumbnailSize?: number | undefined;
      redirect?: RequestRedirect;
    },
  ): Promise<Blob> {
    signal.throwIfAborted();
    const raw = this.raw;
    const serialized = JSON.stringify(source);
    const request = z
      .object({ url: z.string().url(), authorization: z.string().nullable() })
      .parse(JSON.parse(await raw.preview_request(serialized, thumbnailSize)));
    signal.throwIfAborted();
    const preview = await fetchMediaPreview(
      request.url,
      request.authorization,
      maxBytes,
      signal,
      redirect,
    );
    if ("url" in source) return preview;

    const bytes = new Uint8Array(await preview.arrayBuffer());
    signal.throwIfAborted();
    const sdk = await bindings();
    signal.throwIfAborted();
    return blob(sdk.decrypt_preview(serialized, bytes));
  }
  async attachment(source: MediaSource): Promise<Blob> {
    return blob(await this.raw.attachment(JSON.stringify(source)));
  }
}

export async function joinRemoteRoomCall(
  backend: RtcBackend,
  ...args: Parameters<MatrixClient["joinRoomCall"]>
) {
  try {
    const sdk = await import("../pkg/messenger_bindings");
    await sdk.default();
    return joinRoomCall(backend, ...args, (host) => new sdk.WasmRtcClient(host));
  } catch (error) {
    await Promise.resolve()
      .then(() => backend.close())
      .catch(() => undefined);
    throw error;
  }
}

export { measureCallPhase } from "./call";
