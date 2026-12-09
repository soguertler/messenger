use matrix_sdk::ruma::EventId;
use matrix_sdk::ruma::api::client::receipt::create_receipt;
use matrix_sdk::ruma::events::receipt::ReceiptThread;
use matrix_sdk::ruma::events::receipt::ReceiptType;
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

    pub async fn read_receipts(&self, id: &str, events: &str) -> Result<String, JsError> {
        let room = self.room(id)?;
        let events: Vec<String> = serde_json::from_str(events).map_err(crate::upstream)?;
        let mut readers = std::collections::BTreeMap::new();
        for event_id in events.into_iter().rev().take(40) {
            let event_id = EventId::parse(event_id).map_err(crate::upstream)?;
            for thread in [ReceiptThread::Unthreaded, ReceiptThread::Main] {
                for (user, _) in room
                    .load_event_receipts(ReceiptType::Read, &thread, &event_id)
                    .await
                    .map_err(crate::upstream)?
                {
                    if Some(user.as_ref()) != self.client.user_id() {
                        readers.entry(user).or_insert_with(|| event_id.clone());
                    }
                }
            }
        }
        Ok(json!(readers).to_string())
    }

    pub async fn mark_read(&self, id: &str, event_id: &str) -> Result<(), JsError> {
        let room = self.room(id)?;
        let event_id = EventId::parse(event_id).map_err(crate::upstream)?;
        if let Some(user) = self.client.user_id()
            && let Some((current, _)) = room
                .load_user_receipt(ReceiptType::Read, &ReceiptThread::Unthreaded, user)
                .await
                .map_err(crate::upstream)?
            && current == event_id
        {
            return Ok(());
        }
        room.send_single_receipt(
            create_receipt::v3::ReceiptType::Read,
            ReceiptThread::Unthreaded,
            event_id,
        )
        .await
        .map_err(crate::upstream)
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
                    let receipts_changed = updates.ephemeral.iter().any(|event| {
                        event.get_field::<String>("type").ok().flatten().as_deref()
                            == Some("m.receipt")
                    });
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
                        return Some(
                            json!({"events": events, "receiptsChanged": receipts_changed})
                                .to_string(),
                        );
                    }
                    if receipts_changed {
                        return Some(json!({"events": [], "receiptsChanged": true}).to_string());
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
