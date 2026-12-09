use std::collections::HashSet;
use std::collections::VecDeque;
use std::sync::Arc;
use std::sync::Mutex;
use std::time::Duration;

use matrix_sdk::Client;
use matrix_sdk::Room;
use matrix_sdk::RoomMemberships;
use matrix_sdk::deserialized_responses::AlgorithmInfo;
use matrix_sdk::deserialized_responses::EncryptionInfo;
use matrix_sdk::deserialized_responses::RawAnySyncOrStrippedState;
use matrix_sdk::event_handler::EventHandlerDropGuard;
use matrix_sdk::ruma::OwnedDeviceId;
use matrix_sdk::ruma::OwnedUserId;
use matrix_sdk::ruma::api::client::delayed_events::DelayParameters;
use matrix_sdk::ruma::api::client::delayed_events::delayed_state_event;
use matrix_sdk::ruma::api::client::delayed_events::update_delayed_event;
use matrix_sdk::ruma::api::client::delayed_events::update_delayed_event::UpdateAction;
use matrix_sdk::ruma::api::error::ErrorKind;
use matrix_sdk::ruma::events::AnyToDeviceEvent;
use matrix_sdk::ruma::events::StateEventType;
use matrix_sdk::ruma::serde::Raw;
use matrix_sdk::sync::RoomUpdate;
use serde::Deserialize;
use serde_json::Value;
use serde_json::json;
use tokio::sync::broadcast;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::js_sys;

use crate::MatrixClient;
use crate::upstream;

fn delayed_event_error(error: matrix_sdk::Error) -> JsValue {
    let value = js_sys::Error::new(&error.to_string());
    if let Some(api_error) = error.as_client_api_error() {
        let _ = js_sys::Reflect::set(
            &value,
            &"httpStatus".into(),
            &api_error.status_code.as_u16().into(),
        );
        if let Some(kind) = api_error.error_kind() {
            let _ =
                js_sys::Reflect::set(&value, &"errcode".into(), &kind.errcode().as_str().into());
        }
    }
    value.into()
}

#[wasm_bindgen]
pub struct CallBackend {
    room: Room,
    updates: Mutex<broadcast::Receiver<RoomUpdate>>,
    messages: Arc<Mutex<VecDeque<Value>>>,
    handler: Mutex<Option<EventHandlerDropGuard>>,
    sticky_task: Mutex<Option<futures_util::future::AbortHandle>>,
    sticky_error: Arc<Mutex<Option<String>>>,
    scheduled_leave: Mutex<ScheduledLeave>,
}

#[derive(Default)]
struct ScheduledLeave {
    closed: bool,
    ids: HashSet<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Recipient {
    user_id: OwnedUserId,
    device_id: OwnedDeviceId,
}

#[wasm_bindgen]
impl MatrixClient {
    pub fn call_backend(&self, id: &str) -> Result<CallBackend, JsError> {
        let room = self.room(id)?;
        let messages = Arc::new(Mutex::new(VecDeque::new()));
        let queue = messages.clone();
        let room_id = room.room_id().to_owned();
        let handle =
            self.client.add_event_handler(
                move |raw: Raw<AnyToDeviceEvent>, info: Option<EncryptionInfo>, client: Client| {
                    let queue = queue.clone();
                    let room_id = room_id.clone();
                    async move {
                        let Some(info) = info else { return };
                        if raw.json().get().len() > 8192 {
                            return;
                        }
                        let Ok(event) = raw.deserialize_as::<Value>() else {
                            return;
                        };
                        if !matches!(
                            event["type"].as_str(),
                            Some("m.rtc.encryption_key" | "io.element.call.encryption_keys")
                        ) {
                            return;
                        }
                        if event["content"]["room_id"].as_str() != Some(room_id.as_str()) {
                            return;
                        }
                        let AlgorithmInfo::OlmV1Curve25519AesSha2 {
                            curve25519_public_key_base64,
                        } = &info.algorithm_info
                        else {
                            return;
                        };
                        let crypto = client.encryption();
                        let mut device = match &info.sender_device {
                            Some(id) => crypto.get_device(&info.sender, id).await.ok().flatten(),
                            None => None,
                        };
                        if device.is_none() {
                            // A joining device can send its first key before sync downloads its
                            // identity.
                            let _ = crypto.request_user_identity(&info.sender).await;
                            device = crypto.get_user_devices(&info.sender).await.ok().and_then(
                                |devices| {
                                    devices.devices().find(|device| {
                                        device.curve25519_key().is_some_and(|key| {
                                            key.to_base64() == *curve25519_public_key_base64
                                        })
                                    })
                                },
                            );
                        }
                        let Some(device) = device else { return };
                        if device.is_blacklisted()
                            || device
                                .curve25519_key()
                                .is_none_or(|key| key.to_base64() != *curve25519_public_key_base64)
                        {
                            return;
                        }
                        let device_id = device.device_id();
                        let confirmed = device.is_cross_signed_by_owner();
                        let mut queue = queue.lock().unwrap();
                        if queue.len() >= 256 {
                            if queue.len() == 256 {
                                queue.push_back(Value::Null);
                            }
                            return;
                        }
                        queue.push_back(json!({
                            "event_type": event["type"],
                            "content": event["content"],
                            "sender": info.sender,
                            "encryption": {
                                "kind": "encrypted",
                                "sender_device_id": device_id,
                                "sender_confirmed": confirmed
                            }
                        }));
                    }
                },
            );
        Ok(CallBackend {
            updates: Mutex::new(room.subscribe_to_updates()),
            room,
            messages,
            sticky_task: Mutex::default(),
            sticky_error: Arc::default(),
            scheduled_leave: Mutex::default(),
            handler: Mutex::new(Some(self.client.event_handler_drop_guard(handle))),
        })
    }
}

#[wasm_bindgen]
impl CallBackend {
    pub fn close(&self) {
        let ids = {
            let mut delay = self.scheduled_leave.lock().unwrap();
            delay.closed = true;
            std::mem::take(&mut delay.ids)
        };
        for id in ids {
            let client = self.room.client();
            wasm_bindgen_futures::spawn_local(async move {
                let _ = change_delayed_event(&client, &id, UpdateAction::Cancel).await;
            });
        }
        self.handler.lock().unwrap().take();
        if let Some(task) = self.sticky_task.lock().unwrap().take() {
            task.abort();
        }
    }
    pub fn rtc(&self, host: JsValue) -> matrix_rtc_wasm::WasmRtcClient {
        matrix_rtc_wasm::WasmRtcClient::new(host)
    }
    pub fn user_id(&self) -> String {
        self.room.own_user_id().to_string()
    }
    pub fn device_id(&self) -> Result<String, JsError> {
        self.room
            .client()
            .device_id()
            .map(ToString::to_string)
            .ok_or_else(|| JsError::new("Missing device ID"))
    }
    pub fn room_updates(&self) -> Option<String> {
        let mut updates = self.updates.lock().unwrap();
        let mut events = Vec::new();
        let mut changed = false;
        loop {
            match updates.try_recv() {
                Ok(RoomUpdate::Joined { updates, .. }) => {
                    changed = true;
                    events.extend(updates.timeline.events.iter().filter_map(call_event));
                }
                Ok(_) | Err(broadcast::error::TryRecvError::Lagged(_)) => changed = true,
                Err(_) => break,
            }
        }
        changed.then(|| json!(events).to_string())
    }

    pub async fn send_room_event(&self, ty: &str, content: &str) -> Result<String, JsError> {
        let body: Value = serde_json::from_str(content).map_err(upstream)?;
        Ok(self
            .room
            .send_raw(ty, &body)
            .await
            .map_err(upstream)?
            .response
            .event_id
            .to_string())
    }

    pub async fn redact_event(&self, id: &str, reason: Option<String>) -> Result<(), JsError> {
        let id = matrix_sdk::ruma::EventId::parse(id).map_err(upstream)?;
        self.room
            .redact(&id, reason.as_deref(), None)
            .await
            .map_err(upstream)?;
        Ok(())
    }

    pub async fn relations(&self, id: &str, relation: &str, ty: &str) -> Result<String, JsError> {
        use matrix_sdk::room::IncludeRelations;
        use matrix_sdk::room::RelationsOptions;
        let id = matrix_sdk::ruma::EventId::parse(id).map_err(upstream)?;
        let page = self
            .room
            .relations(
                id,
                RelationsOptions {
                    include_relations: IncludeRelations::RelationsOfTypeAndEventType(
                        relation.into(),
                        ty.into(),
                    ),
                    limit: Some(50u32.into()),
                    ..Default::default()
                },
            )
            .await
            .map_err(upstream)?;
        Ok(json!(page.chunk.iter().filter_map(call_event).collect::<Vec<_>>()).to_string())
    }
    pub fn take_messages(&self) -> Result<String, JsError> {
        let mut messages = self.messages.lock().unwrap();
        if messages.len() > 256 {
            messages.clear();
            return Err(JsError::new("Call key queue overflow. Rejoin the call."));
        }
        Ok(json!(messages.drain(..).collect::<Vec<_>>()).to_string())
    }
    pub async fn encrypted(&self) -> Result<bool, JsError> {
        let state = self
            .room
            .latest_encryption_state()
            .await
            .map_err(upstream)?;
        if state.is_unknown() {
            return Err(JsError::new("Unknown room encryption state"));
        }
        Ok(state.is_encrypted())
    }
    pub async fn rtc_transports(&self) -> Result<String, JsError> {
        let client = self.room.client();
        for (path, field) in [
            ("_matrix/client/v1/rtc/transports", "transports"),
            (
                "_matrix/client/unstable/org.matrix.msc4143/rtc/transports",
                "rtc_transports",
            ),
        ] {
            let url = client.homeserver().join(path).map_err(upstream)?;
            let response = client
                .http_client()
                .raw()
                .get(url)
                .bearer_auth(
                    client
                        .access_token()
                        .ok_or_else(|| JsError::new("Missing session"))?,
                )
                .send()
                .await
                .map_err(upstream)?;
            if response.status().as_u16() == 404 {
                continue;
            }
            let body: Value = serde_json::from_str(
                &response
                    .error_for_status()
                    .map_err(upstream)?
                    .text()
                    .await
                    .map_err(upstream)?,
            )
            .map_err(upstream)?;
            return serde_json::to_string(
                body[field]
                    .as_array()
                    .ok_or_else(|| JsError::new("Invalid RTC transports"))?,
            )
            .map_err(upstream);
        }
        Ok("[]".into())
    }

    pub async fn livekit_token(&self, body: &str) -> Result<String, JsError> {
        let client = self.room.client();
        let request: Value = serde_json::from_str(body).map_err(upstream)?;
        for path in [
            "_matrix/client/v1/rtc/livekit/get_token",
            "_matrix/client/unstable/io.element.msc4195/rtc/livekit/get_token",
        ] {
            let response = client
                .http_client()
                .raw()
                .post(client.homeserver().join(path).map_err(upstream)?)
                .bearer_auth(
                    client
                        .access_token()
                        .ok_or_else(|| JsError::new("Missing session"))?,
                )
                .header("content-type", "application/json")
                .body(request.to_string())
                .send()
                .await
                .map_err(upstream)?;
            if response.status().as_u16() == 404 {
                continue;
            }
            return response
                .error_for_status()
                .map_err(upstream)?
                .text()
                .await
                .map_err(upstream);
        }
        Err(JsError::new("Homeserver does not provide LiveKit tokens"))
    }

    pub async fn supports_sticky(&self) -> Result<bool, JsError> {
        let features = self
            .room
            .client()
            .unstable_features()
            .await
            .map_err(upstream)?;
        let supports = |key: &str| features.contains(&key.into());
        Ok(supports("org.matrix.msc4354")
            && (supports("org.matrix.msc4143") || supports("org.matrix.msc4143.stable")))
    }

    pub async fn start_sticky_sync(&self) -> Result<(), JsError> {
        use futures_util::future::AbortHandle;
        use futures_util::future::Abortable;
        use matrix_sdk::ruma::api::client::sync::sync_events::msc4186::request::RoomSubscription;
        use matrix_sdk::ruma::api::client::sync::sync_events::msc4186::request::StickyEvents;
        let mut extension = StickyEvents::default();
        extension.enabled = Some(true);
        let sync = self
            .room
            .client()
            .sliding_sync("messenger-rtc")
            .map_err(upstream)?
            .version(matrix_sdk::sliding_sync::Version::Unstable)
            .poll_timeout(Duration::from_secs(5))
            .with_sticky_events_extension(extension)
            .build()
            .await
            .map_err(upstream)?;
        let mut settings = RoomSubscription::default();
        settings.required_state = ["m.rtc.slot", "org.matrix.msc4143.rtc.slot"]
            .map(|ty| (ty.into(), "*".to_owned()))
            .into();
        sync.set_room_subscriptions(&[self.room.room_id()], Some(settings), false);
        sync.sync_once().await.map_err(upstream)?;
        let (handle, registration) = AbortHandle::new_pair();
        self.sticky_task.lock().unwrap().replace(handle);
        let error = self.sticky_error.clone();
        wasm_bindgen_futures::spawn_local(async move {
            let _ = Abortable::new(
                async {
                    loop {
                        if let Err(e) = sync.sync_once().await {
                            *error.lock().unwrap() = Some(e.to_string());
                            break;
                        }
                    }
                },
                registration,
            )
            .await;
        });
        Ok(())
    }

    pub fn sticky_events(&self) -> Result<String, JsError> {
        if let Some(message) = self.sticky_error.lock().unwrap().as_ref() {
            return Err(JsError::new(message));
        }
        let mut events = Vec::new();
        for entry in self.room.sticky_events().live() {
            let Ok(mut event) = entry.raw().deserialize_as::<Value>() else {
                continue;
            };
            event["event_type"] = event["type"].take();
            event["encryption"] = match entry.encryption_info() {
                Some(info) => json!({"kind":"encrypted","sender_device_id":info.sender_device}),
                None => json!({"kind":"cleartext"}),
            };
            events.push(event);
        }
        events.sort_by(|a, b| a["event_id"].as_str().cmp(&b["event_id"].as_str()));
        Ok(json!(events).to_string())
    }

    pub async fn send_sticky(
        &self,
        ty: &str,
        content: &str,
        duration: u32,
    ) -> Result<String, JsError> {
        let content: Value = serde_json::from_str(content).map_err(upstream)?;
        let result = self
            .room
            .send_raw(ty, &content)
            .with_sticky_duration(std::time::Duration::from_millis(duration.into()))
            .await
            .map_err(upstream)?;
        Ok(result.response.event_id.to_string())
    }
    pub async fn members(&self) -> Result<String, JsError> {
        let members = self
            .room
            .members(RoomMemberships::JOIN)
            .await
            .map_err(upstream)?;
        Ok(json!(
            members
                .iter()
                .map(|m| m.user_id().as_str())
                .collect::<Vec<_>>()
        )
        .to_string())
    }
    pub async fn state(&self, ty: &str) -> Result<String, JsError> {
        let mut events = Vec::new();
        for event in self
            .room
            .get_state_events(StateEventType::from(ty))
            .await
            .map_err(upstream)?
        {
            if let RawAnySyncOrStrippedState::Sync(raw) = event {
                let mut event = raw.deserialize_as::<Value>().map_err(upstream)?;
                event["event_type"] = event["type"].take();
                event["encryption"] = json!({"kind":"cleartext"});
                events.push(event);
            }
        }
        Ok(json!(events).to_string())
    }
    pub async fn send_state(&self, ty: &str, key: &str, content: &str) -> Result<String, JsError> {
        let body: Value = serde_json::from_str(content).map_err(upstream)?;
        Ok(self
            .room
            .send_state_event_raw(ty, key, body)
            .await
            .map_err(upstream)?
            .event_id
            .to_string())
    }
    pub async fn delay_state(
        &self,
        ty: &str,
        key: &str,
        content: &str,
        delay: u32,
    ) -> Result<String, JsValue> {
        let content = Raw::from_json_string(content.to_owned()).map_err(upstream)?;
        let delay = Duration::from_millis(delay.into());
        let id = match self
            .room
            .send_state_event_raw(ty, key, content.clone())
            .into_delayed(delay)
            .await
        {
            Ok(response) => response.delay_id,
            Err(error) if error.client_api_error_kind() == Some(&ErrorKind::Unrecognized) => {
                let request = delayed_state_event::msc4140::Request::new_raw(
                    self.room.room_id().to_owned(),
                    key.to_owned(),
                    StateEventType::from(ty),
                    DelayParameters::Timeout { timeout: delay },
                    content,
                );
                self.room
                    .client()
                    .send(request)
                    .await
                    .map_err(|error| delayed_event_error(error.into()))?
                    .delay_id
            }
            Err(error) => return Err(delayed_event_error(error)),
        };
        self.record_delayed_leave(id).await
    }

    pub async fn delay_sticky(
        &self,
        ty: &str,
        content: &str,
        duration: u32,
        delay: u32,
    ) -> Result<String, JsValue> {
        let content: Value = serde_json::from_str(content).map_err(upstream)?;
        let id = self
            .room
            .send_raw(ty, &content)
            .with_sticky_duration(Duration::from_millis(duration.into()))
            .into_delayed(Duration::from_millis(delay.into()))
            .await
            .map_err(delayed_event_error)?
            .delay_id;
        self.record_delayed_leave(id).await
    }

    pub async fn update_delay(&self, id: &str, restart: bool) -> Result<(), JsValue> {
        let action = if restart {
            UpdateAction::Restart
        } else {
            UpdateAction::Cancel
        };
        change_delayed_event(&self.room.client(), id, action).await?;
        if !restart {
            self.scheduled_leave.lock().unwrap().ids.remove(id);
        }
        Ok(())
    }
    pub async fn openid(&self) -> Result<String, JsError> {
        super::openid(&self.room.client()).await
    }
    pub async fn send_to_devices(
        &self,
        recipients: &str,
        ty: &str,
        content: &str,
    ) -> Result<String, JsError> {
        let recipients: Vec<Recipient> = serde_json::from_str(recipients).map_err(upstream)?;
        let crypto = self.room.client().encryption();
        let mut devices = Vec::new();
        let mut failures = Vec::new();
        let mut queried = std::collections::HashSet::new();
        for r in &recipients {
            let mut device = crypto
                .get_device(&r.user_id, &r.device_id)
                .await
                .map_err(upstream)?;
            if device.is_none() && queried.insert(&r.user_id) {
                let _ = crypto.request_user_identity(&r.user_id).await;
                device = crypto
                    .get_device(&r.user_id, &r.device_id)
                    .await
                    .map_err(upstream)?;
            }
            if let Some(device) = device.filter(|device| !device.is_blacklisted()) {
                devices.push(device)
            } else {
                failures.push((r.user_id.clone(), r.device_id.clone()))
            }
        }
        if !devices.is_empty() {
            failures.extend(
                crypto
                    .encrypt_and_send_raw_to_device(
                        devices.iter().collect(),
                        ty,
                        Raw::from_json_string(content.to_owned()).map_err(upstream)?,
                        Default::default(),
                    )
                    .await
                    .map_err(upstream)?,
            );
        }
        let deliveries = recipients
            .iter()
            .map(|r| {
                let failed = failures
                    .iter()
                    .any(|(user, device)| user == &r.user_id && device == &r.device_id);
                let mut result = json!({"userId":r.user_id,"deviceId":r.device_id});
                if failed {
                    result["error"] = json!("Device could not receive encrypted media key");
                }
                result
            })
            .collect::<Vec<_>>();
        Ok(json!(deliveries).to_string())
    }
}

impl CallBackend {
    async fn record_delayed_leave(&self, id: String) -> Result<String, JsValue> {
        {
            let mut scheduled = self.scheduled_leave.lock().unwrap();
            if !scheduled.closed {
                scheduled.ids.insert(id.clone());
                return Ok(id);
            }
        }
        // The worker can close the call while the homeserver is scheduling.
        let _ = change_delayed_event(&self.room.client(), &id, UpdateAction::Cancel).await;
        Err(JsError::new("Call backend is closed.").into())
    }
}

async fn change_delayed_event(
    client: &Client,
    id: &str,
    action: UpdateAction,
) -> Result<(), JsValue> {
    match client
        .update_delayed_event(id.to_owned(), action.clone(), None)
        .await
    {
        Ok(_) => return Ok(()),
        Err(error) if error.client_api_error_kind() == Some(&ErrorKind::Unrecognized) => {}
        Err(error) => return Err(delayed_event_error(error)),
    }
    client
        .send(update_delayed_event::msc4140_v1::Request::new(
            id.to_owned(),
            action,
        ))
        .await
        .map_err(|error| delayed_event_error(error.into()))?;
    Ok(())
}

fn call_event(event: &matrix_sdk::deserialized_responses::TimelineEvent) -> Option<Value> {
    let mut value = event.raw().deserialize_as::<Value>().ok()?;
    value["event_type"] = value["type"].take();
    value["encryption"] = match event.encryption_info() {
        Some(info) => json!({"kind":"encrypted", "sender_device_id":info.sender_device}),
        None => json!({"kind":"cleartext"}),
    };
    Some(value)
}
