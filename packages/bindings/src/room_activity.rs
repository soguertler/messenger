use std::collections::BTreeMap;
use std::time::Duration;

use futures_util::StreamExt;
use matrix_sdk::Client;
use matrix_sdk::config::SyncSettings;
use matrix_sdk::deserialized_responses::RawAnySyncOrStrippedTimelineEvent;
use matrix_sdk::ruma::OwnedRoomId;
use matrix_sdk::sync::SyncResponse;

const KEY: &[u8] = b"messenger.room-activity.v2";
pub type RoomActivity = BTreeMap<OwnedRoomId, u64>;

pub async fn cached(client: &Client) -> matrix_sdk::Result<Option<RoomActivity>> {
    let bytes = client.state_store().get_custom_value(KEY).await?;
    Ok(bytes.as_deref().map(serde_json::from_slice).transpose()?)
}

async fn save(client: &Client, activity: &RoomActivity) -> matrix_sdk::Result<()> {
    client
        .state_store()
        .set_custom_value_no_read(KEY, serde_json::to_vec(activity)?)
        .await?;
    Ok(())
}

// Empty m.space.child content removes a link, but the SDK skips these events
// during typed state processing because they have no via field.
async fn persist_removed_children(client: &Client, sync: &SyncResponse) -> matrix_sdk::Result<()> {
    use matrix_sdk::ruma::events::AnySyncStateEvent;
    use matrix_sdk::ruma::events::StateEventType;
    let mut changes = matrix_sdk::StateChanges::default();
    for (id, room) in &sync.rooms.joined {
        let mut removed = BTreeMap::new();
        let (state, include_timeline) = match &room.state {
            matrix_sdk::sync::State::Before(events) => (events, true),
            matrix_sdk::sync::State::After(events) => (events, false),
        };
        let events = state.iter().chain(
            room.timeline
                .events
                .iter()
                .filter(|_| include_timeline)
                .map(|event| event.raw().cast_ref_unchecked::<AnySyncStateEvent>()),
        );
        for event in events {
            if event.get_field::<String>("type")?.as_deref() != Some("m.space.child") {
                continue;
            }
            if let Some(key) = event.get_field::<String>("state_key")? {
                if event.deserialize().is_err() {
                    removed.insert(key, event.clone());
                } else {
                    removed.remove(&key);
                }
            }
        }
        if !removed.is_empty() {
            changes
                .state
                .entry(id.clone())
                .or_default()
                .insert(StateEventType::SpaceChild, removed);
        }
    }
    if !changes.state.is_empty() {
        client.state_store().save_changes(&changes).await?;
    }
    Ok(())
}

fn update(activity: &mut RoomActivity, sync: &SyncResponse) -> bool {
    let mut changed = false;
    for id in sync.rooms.left.keys() {
        changed |= activity.remove(id).is_some();
    }
    for (id, room) in &sync.rooms.joined {
        let newest = room
            .timeline
            .events
            .iter()
            .filter_map(|event| {
                event
                    .raw()
                    .get_field::<u64>("origin_server_ts")
                    .ok()
                    .flatten()
            })
            .max();
        if let Some(stamp) = newest
            && activity.get(id).is_none_or(|previous| stamp > *previous)
        {
            activity.insert(id.clone(), stamp);
            changed = true;
        }
    }
    changed
}

pub async fn sync(client: &Client) -> matrix_sdk::Result<Vec<OwnedRoomId>> {
    let settings = SyncSettings::default().timeout(Duration::from_secs(30));
    let Some(mut activity) = cached(client).await? else {
        // Existing sessions need a timeline snapshot for rooms with no new events since
        // their last sync.
        let mut activity = RoomActivity::new();
        let response = client.sync_once(settings.full_state(true)).await?;
        persist_removed_children(client, &response).await?;
        update(&mut activity, &response);
        save(client, &activity).await?;
        return Ok(Vec::new());
    };
    let mut stream = Box::pin(client.sync_stream(settings).await);
    let Some(response) = stream.next().await else {
        return Ok(Vec::new());
    };
    let response = response?;
    persist_removed_children(client, &response).await?;
    if update(&mut activity, &response) {
        save(client, &activity).await?;
    }
    let own = client.user_id().map(|user| user.as_str());
    Ok(response
        .notifications
        .into_iter()
        .filter_map(|(room, notices)| {
            let has_message = notices.iter().any(|notice| {
                let RawAnySyncOrStrippedTimelineEvent::Sync(event) = &notice.event else {
                    return false;
                };
                let kind = event.get_field::<String>("type").ok().flatten();
                let sender = event.get_field::<String>("sender").ok().flatten();
                sender.is_some()
                    && sender.as_deref() != own
                    && matches!(
                        kind.as_deref(),
                        Some("m.room.message" | "m.sticker" | "m.room.encrypted")
                    )
            });
            has_message.then_some(room)
        })
        .collect())
}
