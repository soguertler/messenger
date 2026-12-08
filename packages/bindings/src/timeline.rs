use matrix_sdk::sync::RoomUpdate;
use serde_json::json;
use tokio::sync::Mutex;
use tokio::sync::broadcast;
use tokio::sync::watch;
use wasm_bindgen::prelude::*;

use crate::MatrixClient;

#[wasm_bindgen]
pub struct RoomTimeline {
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
                        let events: Vec<_> =
                            timeline.events.iter().map(|event| event.raw()).collect();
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
