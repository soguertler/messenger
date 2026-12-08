use matrix_sdk::RoomMemberships;
use matrix_sdk::notification_settings::RoomNotificationMode;
use matrix_sdk::ruma::UserId;
use matrix_sdk::ruma::events::StateEventType;
use matrix_sdk::ruma::events::room::history_visibility::HistoryVisibility;
use matrix_sdk::ruma::events::room::history_visibility::RoomHistoryVisibilityEventContent;
use matrix_sdk::ruma::events::room::join_rules::JoinRule;
use matrix_sdk::ruma::events::room::join_rules::RoomJoinRulesEventContent;
use serde_json::json;
use wasm_bindgen::prelude::*;

use crate::MatrixClient;
use crate::upstream;

#[wasm_bindgen]
impl MatrixClient {
    pub async fn room_settings(&self, id: &str) -> Result<String, JsError> {
        let room = self.room(id)?;
        let member = room
            .get_member(room.own_user_id())
            .await
            .map_err(upstream)?;
        let can_edit = |kind| {
            member
                .as_ref()
                .is_some_and(|member| member.can_send_state(kind))
        };
        let notification_settings = self.client.notification_settings().await;
        let notifications = match notification_settings
            .get_user_defined_room_notification_mode(room.room_id())
            .await
        {
            Some(RoomNotificationMode::AllMessages) => "all",
            Some(RoomNotificationMode::MentionsAndKeywordsOnly) => "mentions",
            Some(RoomNotificationMode::Mute) => "mute",
            None => "default",
        };
        Ok(json!({
            "notifications": notifications,
            "priority": if room.is_favourite() {"favourite"} else if room.is_low_priority() {"low"} else {"normal"},
            "alias": room.canonical_alias(),
            "version": room.clone_info().room_version(),
            "encrypted": room.latest_encryption_state().await.map_err(upstream)?.is_encrypted(),
            "joinRule": room.join_rule().unwrap_or(JoinRule::Invite).as_str(),
            "historyVisibility": room.history_visibility_or_default(),
            "canEditAccess": can_edit(StateEventType::RoomJoinRules),
            "canEditChildren": room.is_space() && can_edit(StateEventType::SpaceChild),
            "canEditHistory": can_edit(StateEventType::RoomHistoryVisibility),
            "canEditSounds": can_edit("moe.crafty.room_soundboard".into()),
            "canEditEmoji": can_edit("m.room.image_pack".into()),
            "canEditAvatar": can_edit(StateEventType::RoomAvatar),
            "canInvite": member.as_ref().is_some_and(|m| m.can_invite()),
            "name": room.name().unwrap_or_default(),
            "topic": room.topic().unwrap_or_default(),
            "canEditName": can_edit(StateEventType::RoomName),
            "canEditTopic": can_edit(StateEventType::RoomTopic),
        })
        .to_string())
    }

    pub async fn set_room_name(&self, id: &str, name: String) -> Result<(), JsError> {
        self.room(id)?.set_name(name).await.map_err(upstream)?;
        Ok(())
    }

    pub async fn set_room_topic(&self, id: &str, topic: &str) -> Result<(), JsError> {
        self.room(id)?
            .set_room_topic(topic)
            .await
            .map_err(upstream)?;
        Ok(())
    }

    pub async fn room_members(&self, id: &str) -> Result<String, JsError> {
        let members = self
            .room(id)?
            .members(RoomMemberships::ACTIVE)
            .await
            .map_err(upstream)?;
        let rows: Vec<_> = members
            .iter()
            .map(|member| {
                let power = match member.power_level() {
                    matrix_sdk::ruma::events::room::power_levels::UserPowerLevel::Int(level) => {
                        Some(level)
                    }
                    _ => None,
                };
                json!({
                    "avatarUrl": member.avatar_url(),
                    "id": member.user_id(),
                    "name": member.name(),
                    "membership": member.membership(),
                    "power": power,
                })
            })
            .collect();
        Ok(json!(rows).to_string())
    }

    pub async fn invite_member(&self, id: &str, user: &str) -> Result<(), JsError> {
        self.room(id)?
            .invite_user_by_id(&UserId::parse(user).map_err(upstream)?)
            .await
            .map_err(upstream)
    }

    pub async fn set_join_rule(&self, id: &str, value: &str) -> Result<(), JsError> {
        let rule = match value {
            "invite" => JoinRule::Invite,
            "public" => JoinRule::Public,
            "knock" => JoinRule::Knock,
            _ => return Err(JsError::new("Unsupported join rule")),
        };
        self.room(id)?
            .send_state_event(RoomJoinRulesEventContent::new(rule))
            .await
            .map_err(upstream)?;
        Ok(())
    }

    pub async fn set_history_visibility(&self, id: &str, value: &str) -> Result<(), JsError> {
        let visibility = match value {
            "invited" => HistoryVisibility::Invited,
            "joined" => HistoryVisibility::Joined,
            "shared" => HistoryVisibility::Shared,
            "world_readable" => HistoryVisibility::WorldReadable,
            _ => return Err(JsError::new("Unsupported history visibility")),
        };
        self.room(id)?
            .send_state_event(RoomHistoryVisibilityEventContent::new(visibility))
            .await
            .map_err(upstream)?;
        Ok(())
    }

    pub async fn set_room_notifications(&self, id: &str, value: &str) -> Result<(), JsError> {
        let room = self.room(id)?;
        let settings = self.client.notification_settings().await;
        let mode = match value {
            "all" => RoomNotificationMode::AllMessages,
            "mentions" => RoomNotificationMode::MentionsAndKeywordsOnly,
            "mute" => RoomNotificationMode::Mute,
            "default" => {
                return settings
                    .delete_user_defined_room_rules(room.room_id())
                    .await
                    .map_err(upstream);
            }
            _ => return Err(JsError::new("Unsupported notification mode")),
        };
        settings
            .set_room_notification_mode(room.room_id(), mode)
            .await
            .map_err(upstream)
    }

    pub async fn upload_room_avatar(
        &self,
        id: &str,
        mime: &str,
        data: Vec<u8>,
    ) -> Result<(), JsError> {
        self.room(id)?
            .upload_avatar(&mime.parse().map_err(upstream)?, data, None)
            .await
            .map_err(upstream)?;
        Ok(())
    }
    pub async fn set_room_priority(&self, id: &str, value: &str) -> Result<(), JsError> {
        let room = self.room(id)?;
        match value {
            "favourite" => room.set_is_favourite(true, None).await.map_err(upstream)?,
            "low" => room
                .set_is_low_priority(true, None)
                .await
                .map_err(upstream)?,
            "normal" => {
                room.set_is_favourite(false, None).await.map_err(upstream)?;
                room.set_is_low_priority(false, None)
                    .await
                    .map_err(upstream)?;
            }
            _ => return Err(JsError::new("Unknown room priority")),
        }
        Ok(())
    }
}
