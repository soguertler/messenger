use futures_util::future::AbortHandle;
use futures_util::future::Abortable;
use matrix_sdk::EncryptionState;
use matrix_sdk::RoomState;
use matrix_sdk::deserialized_responses::RawAnySyncOrStrippedState;
use matrix_sdk::room::MessagesOptions;
use matrix_sdk::ruma::OwnedMxcUri;
use matrix_sdk::widget::Capabilities;
use matrix_sdk::widget::CapabilitiesProvider;
use matrix_sdk::widget::ClientProperties;
use matrix_sdk::widget::Filter;
use matrix_sdk::widget::MessageLikeEventFilter;
use matrix_sdk::widget::StateEventFilter;
use matrix_sdk::widget::WidgetDriver;
use matrix_sdk::widget::WidgetDriverHandle;
use matrix_sdk::widget::WidgetSettings;
use serde::Deserialize;
use serde_json::Value;
use serde_json::json;
use wasm_bindgen::prelude::*;

use crate::MatrixClient;
use crate::upstream;

const WIDGET_EVENT: &str = "im.vector.modular.widgets";

fn settings(id: &str, wait_for_load: bool, url: &str) -> Result<WidgetSettings, JsError> {
    let settings = WidgetSettings::new(id.to_owned(), !wait_for_load, url).map_err(upstream)?;
    let url = settings.raw_url();
    if url.scheme() != "https"
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(JsError::new("Use an HTTPS widget URL without credentials."));
    }
    Ok(settings)
}

#[derive(Deserialize)]
struct WidgetContent {
    url: String,
    #[serde(default)]
    avatar_url: Option<Value>,
    #[serde(rename = "org.matrix.msc2765.avatar_url", default)]
    unstable_avatar_url: Option<Value>,
    #[serde(default)]
    name: String,
    #[serde(rename = "type", default)]
    kind: String,
    #[serde(rename = "waitForIframeLoad", default = "wait_for_load")]
    wait_for_load: bool,
}

fn wait_for_load() -> bool {
    true
}

struct WidgetPermissions {
    room_access: bool,
    room_messages: bool,
    room: matrix_sdk::Room,
}

fn widget_event(filter: &Filter, reading: bool) -> bool {
    let kind = match filter {
        Filter::MessageLike(MessageLikeEventFilter::WithType(kind)) => kind.to_string(),
        Filter::State(
            StateEventFilter::WithType(kind) | StateEventFilter::WithTypeAndStateKey(kind, _),
        ) => kind.to_string(),
        _ => return false,
    };
    (reading
        && matches!(
            kind.as_str(),
            "m.room.member" | "m.room.name" | "m.room.avatar"
        ))
        || (kind.contains('.')
            && ![
                "m.",
                "org.matrix.",
                "im.vector.",
                "io.element.",
                "org.movim.",
            ]
            .iter()
            .any(|prefix| kind.starts_with(prefix)))
}

fn widget_message(filter: &Filter, reading: bool) -> bool {
    let Filter::MessageLike(MessageLikeEventFilter::RoomMessageWithMsgtype(msgtype)) = filter
    else {
        return false;
    };
    msgtype == "m.notice"
        || (reading
            && matches!(
                msgtype.as_str(),
                "m.text" | "m.audio" | "m.image" | "m.file"
            ))
}

impl CapabilitiesProvider for WidgetPermissions {
    async fn acquire_capabilities(&self, requested: Capabilities) -> Capabilities {
        if !self.room_access && !self.room_messages {
            return Capabilities::default();
        }
        Capabilities {
            read: requested
                .read
                .into_iter()
                .filter(|filter| {
                    (self.room_access && widget_event(filter, true))
                        || (self.room_messages && widget_message(filter, true))
                })
                .collect(),
            send: requested
                .send
                .into_iter()
                .filter(|filter| {
                    (self.room_access && widget_event(filter, false))
                        || (self.room_messages && widget_message(filter, false))
                })
                .collect(),
            download_file: self.room_access && requested.download_file,
            send_delayed_event: self.room_access
                && requested.send_delayed_event
                && matches!(self.room.encryption_state(), EncryptionState::NotEncrypted),
            update_delayed_event: self.room_access
                && requested.update_delayed_event
                && matches!(self.room.encryption_state(), EncryptionState::NotEncrypted),
            ..Default::default()
        }
    }
}

#[wasm_bindgen]
pub struct RoomWidgetSession {
    handle: WidgetDriverHandle,
    room: matrix_sdk::Room,
    abort: AbortHandle,
}

impl Drop for RoomWidgetSession {
    fn drop(&mut self) {
        self.abort.abort();
    }
}

#[wasm_bindgen]
impl RoomWidgetSession {
    pub fn send(&self, message: String) {
        if message.len() > 1024 * 1024 {
            return;
        }
        if let Ok(value) = serde_json::from_str::<Value>(&message)
            && value["action"] != "get_openid"
            && (matches!(self.room.encryption_state(), EncryptionState::NotEncrypted)
                || (value["action"] != "org.matrix.msc4157.update_delayed_event"
                    && value["data"].get("delay").is_none()
                    && value["data"].get("parent_delay_id").is_none()))
        {
            self.handle.send(message);
        }
    }

    pub async fn receive(&self) -> Option<String> {
        self.handle.recv().await
    }

    pub fn close(&self) {
        self.abort.abort();
    }
}

#[wasm_bindgen]
impl MatrixClient {
    pub async fn room_widgets(&self, room_id: &str) -> Result<String, JsError> {
        let room = self.room(room_id)?;
        let can_edit = room
            .get_member_no_sync(room.own_user_id())
            .await
            .map_err(upstream)?
            .is_some_and(|member| member.can_send_state(WIDGET_EVENT.into()));
        let mut widgets = Vec::new();
        for event in room
            .get_state_events(WIDGET_EVENT.into())
            .await
            .map_err(upstream)?
        {
            let RawAnySyncOrStrippedState::Sync(raw) = event else {
                continue;
            };
            let Ok(Some(key)) = raw.get_field::<String>("state_key") else {
                continue;
            };
            let Ok(Some(content)) = raw.get_field::<WidgetContent>("content") else {
                continue;
            };
            if settings(&key, content.wait_for_load, &content.url).is_err() {
                continue;
            }
            let avatar_url = [
                content.avatar_url.as_ref(),
                content.unstable_avatar_url.as_ref(),
            ]
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(OwnedMxcUri::from)
            .find(|uri| uri.is_valid());
            widgets.push(json!({
                "id":key, "url":content.url, "waitForLoad":content.wait_for_load, "avatarUrl":avatar_url,
                "name": if content.name.is_empty() { &content.kind } else { &content.name }
            }));
        }
        Ok(json!({"widgets":widgets,"canEdit":can_edit}).to_string())
    }

    pub async fn add_room_widget(
        &self,
        room_id: &str,
        id: &str,
        name: &str,
        url: &str,
        avatar_url: Option<String>,
    ) -> Result<(), JsError> {
        let name = name.trim();
        if name.is_empty() || name.len() > 160 || url.len() > 4096 {
            return Err(JsError::new("Enter a widget name and a valid URL."));
        }
        settings(id, true, url)?;
        let room = self.room(room_id)?;
        let mut content = json!({
            "id":id, "name":name, "url":url, "creatorUserId":room.own_user_id(),
            "type":"custom", "waitForIframeLoad":true
        });
        if let Some(avatar_url) = avatar_url {
            let uri = OwnedMxcUri::from(avatar_url);
            uri.validate().map_err(upstream)?;
            content["avatar_url"] = json!(uri);
        }
        room.send_state_event_raw(WIDGET_EVENT, id, content)
            .await
            .map_err(upstream)?;
        Ok(())
    }

    pub async fn remove_room_widget(&self, room_id: &str, id: &str) -> Result<(), JsError> {
        self.room(room_id)?
            .send_state_event_raw(WIDGET_EVENT, id, json!({}))
            .await
            .map_err(upstream)?;
        Ok(())
    }

    pub async fn room_widget_media_history(
        &self,
        room_id: &str,
        widget_id: &str,
        event_type: &str,
        limit: u32,
    ) -> Result<String, JsError> {
        let max_events = match event_type {
            "io.github.soguertler.poryzwatch.queue" => 250,
            "io.github.soguertler.poryzwatch.playback" => 50,
            _ => return Err(JsError::new("Unsupported widget media event.")),
        };
        let room = self.room(room_id)?;
        if room.state() != RoomState::Joined {
            return Err(JsError::new("Join the room before reading widget history."));
        }

        let limit = limit.clamp(1, max_events) as usize;
        let mut events = Vec::new();
        let mut from = None;
        for _ in 0..5 {
            let mut options = MessagesOptions::backward();
            options.from = from.clone();
            options.limit = 100u32.into();
            options.filter.types = Some(vec![event_type.to_owned(), "m.room.encrypted".to_owned()]);
            let page = room.messages(options).await.map_err(upstream)?;
            for event in page.chunk {
                let raw = event.into_raw();
                if raw.get_field::<String>("type").ok().flatten().as_deref() != Some(event_type)
                    || !matches!(raw.get_field::<String>("state_key"), Ok(None))
                {
                    continue;
                }
                let Ok(Some(content)) = raw.get_field::<Value>("content") else {
                    continue;
                };
                if content["widgetId"].as_str() == Some(widget_id) {
                    events.push(raw);
                    if events.len() == limit {
                        return Ok(json!(events).to_string());
                    }
                }
            }
            if page.end.is_none() || page.end == from {
                break;
            }
            from = page.end;
        }
        Ok(json!(events).to_string())
    }

    pub async fn room_widget_avatar(
        &self,
        room_id: &str,
        uri: &str,
    ) -> Result<Option<Vec<u8>>, JsError> {
        OwnedMxcUri::from(uri).validate().map_err(upstream)?;
        let room = self.room(room_id)?;
        if room.state() != RoomState::Joined {
            return Ok(None);
        }
        for event in room
            .get_state_events(matrix_sdk::ruma::events::StateEventType::RoomMember)
            .await
            .map_err(upstream)?
        {
            let RawAnySyncOrStrippedState::Sync(raw) = event else {
                continue;
            };
            let Ok(Some(content)) = raw.get_field::<Value>("content") else {
                continue;
            };
            if content["avatar_url"].as_str() == Some(uri)
                && let Ok(Some(user_id)) = raw.get_field::<String>("state_key")
            {
                return self.member_avatar(room_id, &user_id).await;
            }
        }
        Ok(None)
    }

    pub async fn room_widget_url(
        &self,
        room_id: &str,
        id: &str,
        url: &str,
        language: &str,
    ) -> Result<String, JsError> {
        let settings = settings(id, true, url)?;
        let room = self.room(room_id)?;
        let props = ClientProperties::new("Messenger", language.parse().ok(), None);
        settings
            .generate_webview_url(&room, props)
            .await
            .map(|url| url.to_string())
            .map_err(upstream)
    }

    pub fn start_room_widget(
        &self,
        room_id: &str,
        id: &str,
        url: &str,
        wait_for_load: bool,
        room_access: bool,
        room_messages: bool,
    ) -> Result<RoomWidgetSession, JsError> {
        let room = self.room(room_id)?;
        if room.state() != RoomState::Joined {
            return Err(JsError::new("Join the room before opening a widget."));
        }
        let (driver, handle) = WidgetDriver::new(settings(id, wait_for_load, url)?);
        let (abort, registration) = AbortHandle::new_pair();
        let driver_room = room.clone();
        let room_for_permissions = room.clone();
        wasm_bindgen_futures::spawn_local(async move {
            let _ = Abortable::new(
                driver.run(
                    driver_room,
                    WidgetPermissions {
                        room_access,
                        room_messages,
                        room: room_for_permissions,
                    },
                ),
                registration,
            )
            .await;
        });
        Ok(RoomWidgetSession {
            handle,
            room,
            abort,
        })
    }
}
