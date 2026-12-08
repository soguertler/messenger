use std::collections::BTreeMap;
use std::collections::BTreeSet;
use std::time::Duration;

use matrix_sdk::Room;
use matrix_sdk::RoomMemberships;
use matrix_sdk::SlidingSync;
use matrix_sdk::deserialized_responses::RawAnySyncOrStrippedState;
use matrix_sdk::ruma::MilliSecondsSinceUnixEpoch;
use matrix_sdk::ruma::OwnedUserId;
use matrix_sdk::ruma::UserId;
use matrix_sdk::ruma::api::client::sync::sync_events::msc4186::request::RoomSubscription;
use matrix_sdk::ruma::api::client::sync::sync_events::msc4186::request::StickyEvents;
use matrix_sdk::sliding_sync::Version;
use serde_json::Value;
use wasm_bindgen::prelude::*;

use crate::MatrixClient;
use crate::upstream;

pub(crate) const ROOM_TYPE: &str = "org.matrix.msc3417.call";
const LEGACY_MEMBER: &str = "org.matrix.msc3401.call.member";

#[derive(Default)]
pub(crate) enum VideoSync {
    #[default]
    Unknown,
    Unsupported,
    Ready(SlidingSync),
}

pub(crate) fn is_video(room: &Room) -> bool {
    room.room_type()
        .is_some_and(|kind| kind.as_str() == ROOM_TYPE)
}

pub(crate) async fn members(room: &Room) -> Result<Vec<OwnedUserId>, JsError> {
    let events = room
        .get_state_events(LEGACY_MEMBER.into())
        .await
        .map_err(upstream)?;
    let now = u64::from(MilliSecondsSinceUnixEpoch::now().get());
    let mut users = BTreeSet::new();
    for event in events {
        let RawAnySyncOrStrippedState::Sync(raw) = event else {
            continue;
        };
        let Some(content) = raw.get_field::<Value>("content").map_err(upstream)? else {
            continue;
        };
        if content["application"] != "m.call"
            || content["call_id"].as_str().is_some_and(|id| !id.is_empty())
            || content["device_id"].as_str().is_none_or(str::is_empty)
        {
            continue;
        }
        let created = content["created_ts"]
            .as_u64()
            .or(raw.get_field::<u64>("origin_server_ts").map_err(upstream)?);
        let expires = content["expires"].as_u64().unwrap_or(4 * 60 * 60 * 1000);
        if created.is_some_and(|created| created.saturating_add(expires) > now)
            && let Some(sender) = raw.get_field::<OwnedUserId>("sender").map_err(upstream)?
        {
            users.insert(sender);
        }
    }
    for entry in room.sticky_events().live() {
        let Ok(event) = entry.raw().deserialize_as::<Value>() else {
            continue;
        };
        let content = &event["content"];
        if matches!(
            event["type"].as_str(),
            Some("m.rtc.member" | "org.matrix.msc4143.rtc.member")
        ) && matches!(
            content["slot_id"].as_str(),
            Some("m.call#room" | "m.call#ROOM")
        ) && content["member"]["membership"] == "join"
            && let Some(id) = event["sender"].as_str()
            && let Ok(user) = UserId::parse(id)
        {
            users.insert(user);
        }
    }
    if users.is_empty() {
        return Ok(Vec::new());
    }
    let joined = room
        .client()
        .state_store()
        .get_user_ids(room.room_id(), RoomMemberships::JOIN)
        .await
        .map_err(upstream)?;
    Ok(joined
        .into_iter()
        .filter(|user| users.contains(user))
        .collect())
}

#[wasm_bindgen]
impl MatrixClient {
    pub async fn sync_video_rooms(&self) -> Result<Option<String>, JsError> {
        let rooms: Vec<_> = self
            .client
            .joined_rooms()
            .into_iter()
            .filter(is_video)
            .collect();
        if rooms.is_empty() {
            return Ok(None);
        }
        let mut state = self.video_sync.lock().await;
        if matches!(*state, VideoSync::Unknown) {
            let versions = self
                .client
                .fetch_server_versions(None)
                .await
                .map_err(upstream)?;
            if versions.unstable_features.get("org.matrix.msc4354") != Some(&true) {
                *state = VideoSync::Unsupported;
            } else {
                let mut extension = StickyEvents::default();
                extension.enabled = Some(true);
                let sync = self
                    .client
                    .sliding_sync("messenger-video-rooms")
                    .map_err(upstream)?
                    .version(Version::Unstable)
                    .poll_timeout(Duration::from_secs(10))
                    .with_sticky_events_extension(extension)
                    .build()
                    .await
                    .map_err(upstream)?;
                *state = VideoSync::Ready(sync);
            }
        }
        let VideoSync::Ready(sync) = &*state else {
            return Ok(None);
        };
        let mut settings = RoomSubscription::default();
        settings.timeline_limit = 0u32.into();
        let room_ids: Vec<_> = rooms.iter().map(|room| room.room_id()).collect();
        sync.set_room_subscriptions(&room_ids, Some(settings), false);
        if let Err(error) = sync.sync_once().await {
            *state = VideoSync::Unknown;
            return Err(upstream(error));
        }
        let mut snapshot = BTreeMap::new();
        for room in &rooms {
            snapshot.insert(room.room_id(), members(room).await?);
        }
        serde_json::to_string(&snapshot).map(Some).map_err(upstream)
    }
}
