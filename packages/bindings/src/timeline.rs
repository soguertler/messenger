use matrix_sdk::sync::RoomUpdate;
use serde_json::json;
use tokio::sync::Mutex;
use tokio::sync::broadcast;
use tokio::sync::watch;
use wasm_bindgen::prelude::*;

use crate::MatrixClient;

#[wasm_bindgen]
pub struct RoomTimeline {
    room: matrix_sdk::Room,
    updates: Mutex<broadcast::Receiver<RoomUpdate>>,
    closed: watch::Sender<bool>,
}

#[wasm_bindgen]
impl MatrixClient {
    pub async fn retry_decryption(&self, id: &str, events: &str) -> Result<String, JsError> {
        use matrix_sdk::ruma::events::room::encrypted::OriginalSyncRoomEncryptedEvent;
        use matrix_sdk::ruma::serde::Raw;
        let room = self.room(id)?;
        let events: Vec<Raw<OriginalSyncRoomEncryptedEvent>> =
            serde_json::from_str(events).map_err(crate::upstream)?;
        let mut decrypted = Vec::new();
        for event in events {
            if let Ok(result) = room.decrypt_event(&event, None).await
                && result.encryption_info().is_some()
            {
                decrypted.push(result.raw().clone());
            }
        }
        Ok(json!(decrypted).to_string())
    }

    pub fn room_timeline(&self, room_id: &str) -> Result<RoomTimeline, JsError> {
        Ok(RoomTimeline {
            room: self.room(room_id)?,
            updates: Mutex::new(self.room(room_id)?.subscribe_to_updates()),
            closed: watch::channel(false).0,
        })
    }
}

#[wasm_bindgen]
impl RoomTimeline {
    pub fn close(&self) {
        self.closed.send_replace(true);
    }

    pub async fn next_batch(&self) -> Option<String> {
        let mut updates = self.updates.lock().await;
        let mut closed = self.closed.subscribe();
        while !*closed.borrow_and_update() {
            let update = tokio::select! {
                _ = closed.changed() => return None,
                update = updates.recv() => update,
            };
            match update {
                Ok(RoomUpdate::Joined { updates, .. }) => {
                    let timeline = updates.timeline;
                    if timeline.limited {
                        return Some("null".into());
                    }
                    if !timeline.events.is_empty() {
                        let mut events: Vec<_> = timeline
                            .events
                            .iter()
                            .map(|event| event.raw().clone())
                            .collect();
                        let mut targets = std::collections::HashSet::new();
                        for event in &timeline.events {
                            let raw = event.raw();
                            if raw.get_field::<String>("type").ok().flatten().as_deref()
                                != Some("m.room.redaction")
                            {
                                continue;
                            }
                            let Ok(value) = raw.deserialize_as_unchecked::<serde_json::Value>()
                            else {
                                continue;
                            };
                            if let Some(target) = value["content"]["redacts"]
                                .as_str()
                                .or(value["redacts"].as_str())
                                && let Ok(id) = matrix_sdk::ruma::EventId::parse(target)
                            {
                                targets.insert(id);
                            }
                        }
                        for target in targets {
                            if let Ok(event) = self.room.event(&target, None).await
                                && let Ok(Some(unsigned)) =
                                    event.raw().get_field::<serde_json::Value>("unsigned")
                                && unsigned["redacted_because"].is_object()
                            {
                                events.push(event.raw().clone());
                            }
                        }
                        return Some(json!(events).to_string());
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => return Some("null".into()),
                Err(broadcast::error::RecvError::Closed) => return None,
                Ok(_) => continue,
            }
        }
        None
    }
}
