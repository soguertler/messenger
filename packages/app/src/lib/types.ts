export type {
  Credentials,
  Room,
  TimelineEvent,
  MediaSource,
  HistoryPage,
} from "@messenger/bindings/client";
export enum DefaultEventType {
  CallInvite = "m.call.invite",
  CallAnswer = "m.call.answer",
  CallReject = "m.call.reject",
  CallHangup = "m.call.hangup",
  CallMemberState = "org.matrix.msc3401.call.member",
  RtcInvite = "m.rtc.invite",
  RtcNotification = "m.rtc.notification",
  UnstableRtcNotification = "org.matrix.msc4075.rtc.notification",
  RtcMember = "m.rtc.member",
  UnstableRtcMember = "org.matrix.msc4143.rtc.member",
  RoomMessage = "m.room.message",
  Sticker = "m.sticker",
  RoomEncrypted = "m.room.encrypted",
  RoomMember = "m.room.member",
}
