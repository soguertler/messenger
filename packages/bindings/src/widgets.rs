use futures_util::future::AbortHandle;
use futures_util::future::Abortable;
use matrix_sdk::EncryptionState;
use matrix_sdk::RoomState;
use matrix_sdk::deserialized_responses::RawAnySyncOrStrippedState;
use matrix_sdk::room::MessagesOptions;
use matrix_sdk::ruma::OwnedMxcUri;
use matrix_sdk::ruma::api::client::voip::get_turn_server_info;
use matrix_sdk::ruma::events::StateEventType;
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

pub(crate) struct AvatarIndex {
    room: String,
    updated: f64,
    users: std::collections::HashMap<String, String>,
}

const RTC_MEMBER: &str = "org.matrix.msc4143.rtc.member";
const RTC_SLOT: &str = "org.matrix.msc4143.rtc.slot";
const WHITEBOARD_SLOT: &str = "net.nordeck.whiteboard#";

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

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct WidgetGrants {
    room_access: bool,
    room_messages: bool,
    media: bool,
    device_messages: bool,
    room_permissions: bool,
    identity: bool,
    rtc: bool,
}

struct WidgetPermissions {
    grants: WidgetGrants,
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

fn room_permissions_event(filter: &Filter, reading: bool) -> bool {
    match filter {
        Filter::State(StateEventFilter::WithTypeAndStateKey(kind, key)) => {
            key.is_empty()
                && (*kind == StateEventType::RoomPowerLevels
                    || (reading && *kind == StateEventType::RoomCreate))
        }
        Filter::State(StateEventFilter::WithType(kind)) => {
            reading
                && matches!(
                    kind,
                    StateEventType::RoomCreate | StateEventType::RoomPowerLevels
                )
        }
        _ => false,
    }
}

fn widget_rtc_event(filter: &Filter) -> bool {
    match filter {
        Filter::MessageLike(MessageLikeEventFilter::WithType(kind)) => {
            kind.to_string() == RTC_MEMBER
        }
        Filter::State(
            StateEventFilter::WithType(kind) | StateEventFilter::WithTypeAndStateKey(kind, _),
        ) => kind.to_string() == RTC_SLOT,
        _ => false,
    }
}

fn whiteboard_membership(data: &Value) -> bool {
    data["type"] == RTC_MEMBER
        && data["state_key"].is_null()
        && data["content"]["slot_id"]
            .as_str()
            .is_some_and(|id| id.starts_with(WHITEBOARD_SLOT))
        && data["content"]["member"]["id"]
            .as_str()
            .is_some_and(|id| !id.is_empty())
        && data["content"]["msc4354_sticky_key"] == data["content"]["member"]["id"]
        && match data["content"]["member"]["membership"].as_str() {
            Some("join") => data["content"]["application"]["type"] == "net.nordeck.whiteboard",
            Some("leave") => true,
            _ => false,
        }
}

impl WidgetGrants {
    fn allows(&self, filter: &Filter, reading: bool) -> bool {
        (self.room_access && widget_event(filter, reading))
            || (self.room_messages && widget_message(filter, reading))
            || (self.room_permissions && room_permissions_event(filter, reading))
            || (self.rtc && widget_rtc_event(filter))
            || (self.device_messages
                && matches!(filter, Filter::ToDevice(device)
                if device.event_type.to_string() == "net.nordeck.whiteboard.connection_signaling"))
    }
}

impl CapabilitiesProvider for WidgetPermissions {
    async fn acquire_capabilities(&self, requested: Capabilities) -> Capabilities {
        let unencrypted = matches!(self.room.encryption_state(), EncryptionState::NotEncrypted);
        let rtc = self.grants.rtc;
        Capabilities {
            requires_client: requested.requires_client,
            rtc_transports: rtc && requested.rtc_transports,
            send_sticky_event: rtc && requested.send_sticky_event,
            receive_sticky_event: rtc && requested.receive_sticky_event,
            read: requested
                .read
                .into_iter()
                .filter(|filter| self.grants.allows(filter, true))
                .collect(),
            send: requested
                .send
                .into_iter()
                .filter(|filter| self.grants.allows(filter, false))
                .collect(),
            download_file: (self.grants.room_access || self.grants.media)
                && requested.download_file,
            send_delayed_event: (rtc || (self.grants.room_access && unencrypted))
                && requested.send_delayed_event,
            update_delayed_event: (rtc || (self.grants.room_access && unencrypted))
                && requested.update_delayed_event,
            ..Default::default()
        }
    }
}

#[wasm_bindgen]
pub struct RoomWidgetSession {
    handle: WidgetDriverHandle,
    room: matrix_sdk::Room,
    identity: bool,
    abort: AbortHandle,
}

impl Drop for RoomWidgetSession {
    fn drop(&mut self) {
        self.abort.abort();
    }
}

#[wasm_bindgen]
impl RoomWidgetSession {
    pub fn send(&self, message: String) -> Result<(), JsError> {
        if message.len() > 1024 * 1024 {
            return Err(JsError::new("Widget request is too large."));
        }
        let Ok(value) = serde_json::from_str::<Value>(&message) else {
            return Err(JsError::new("Invalid widget request."));
        };
        let data = &value["data"];
        if value["action"] == "get_openid" && !self.identity {
            return Err(JsError::new(
                "Identity verification is off for this widget.",
            ));
        }
        if value["action"] == "send_event" {
            if data["type"] == RTC_SLOT
                && !data["state_key"]
                    .as_str()
                    .is_some_and(|key| key.starts_with(WHITEBOARD_SLOT))
            {
                return Err(JsError::new("Widget RTC slots are limited to whiteboards."));
            }
            if data["type"] == RTC_MEMBER {
                let session_device = self
                    .room
                    .client()
                    .device_id()
                    .map(|id| id.as_str().to_owned());
                if !whiteboard_membership(data)
                    || session_device.is_none()
                    || data["content"]["member"]["device_id"].as_str() != session_device.as_deref()
                {
                    return Err(JsError::new(
                        "Whiteboard membership must match this Matrix device and slot.",
                    ));
                }
            }
            if data.get("sticky_duration_ms").is_some() && data["type"] != RTC_MEMBER {
                return Err(JsError::new(
                    "Sticky widget events are limited to whiteboard membership.",
                ));
            }
            if data.get("delay").is_some() || data.get("parent_delay_id").is_some() {
                let encrypted_sticky_leave = whiteboard_membership(data)
                    && data["content"]["member"]["membership"] == "leave"
                    && data["sticky_duration_ms"]
                        .as_u64()
                        .is_some_and(|time| time > 0 && time <= 3_600_000)
                    && data.get("parent_delay_id").is_none();
                if !encrypted_sticky_leave
                    && (data["type"] == RTC_MEMBER
                        || !matches!(self.room.encryption_state(), EncryptionState::NotEncrypted))
                {
                    return Err(JsError::new("This widget event cannot be scheduled."));
                }
            }
        }
        self.handle.send(message);
        Ok(())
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

    pub async fn room_widget_relations(
        &self,
        room_id: &str,
        event_id: &str,
        event_type: &str,
        from: Option<String>,
        limit: u32,
    ) -> Result<String, JsError> {
        use matrix_sdk::room::IncludeRelations;
        use matrix_sdk::room::RelationsOptions;
        use matrix_sdk::ruma::EventId;

        if !matches!(
            event_type,
            "net.nordeck.whiteboard.document.snapshot" | "net.nordeck.whiteboard.document.chunk"
        ) {
            return Err(JsError::new("Unsupported widget relation type."));
        }
        let room = self.room(room_id)?;
        if room.state() != RoomState::Joined {
            return Err(JsError::new(
                "Join the room before reading widget relations.",
            ));
        }
        let id = EventId::parse(event_id).map_err(upstream)?;
        let page = room
            .relations(
                id,
                RelationsOptions {
                    from: from.clone(),
                    limit: Some(limit.clamp(1, 50).into()),
                    // Encrypted events carry their type inside the ciphertext.
                    include_relations: IncludeRelations::RelationsOfType("m.reference".into()),
                    ..Default::default()
                },
            )
            .await
            .map_err(upstream)?;

        let mut chunk = Vec::new();
        for event in page.chunk {
            let mut value: Value = event.raw().deserialize_as_unchecked().map_err(upstream)?;
            if value["type"] != event_type
                || value.get("state_key").is_some()
                || value["content"]["m.relates_to"]["rel_type"] != "m.reference"
                || value["content"]["m.relates_to"]["event_id"] != event_id
            {
                continue;
            }
            value["room_id"] = json!(room.room_id());
            chunk.push(value);
        }
        let next_batch = page
            .next_batch_token
            .filter(|token| Some(token) != from.as_ref());
        Ok(json!({"chunk":chunk, "next_batch":next_batch}).to_string())
    }

    pub async fn room_widget_state(
        &self,
        room_id: &str,
        event_type: &str,
        keys: Option<Vec<String>>,
        limit: u32,
    ) -> Result<String, JsError> {
        let room = self.room(room_id)?;
        if room.state() != RoomState::Joined {
            return Err(JsError::new("Join the room before reading widget state."));
        }

        let mut events = Vec::new();
        for event in room
            .get_state_events(event_type.into())
            .await
            .map_err(upstream)?
        {
            let RawAnySyncOrStrippedState::Sync(raw) = event else {
                continue;
            };
            let Some(key) = raw.get_field::<String>("state_key").map_err(upstream)? else {
                continue;
            };
            if keys.as_ref().is_some_and(|keys| !keys.contains(&key)) {
                continue;
            }
            let mut value: Value = raw.deserialize_as_unchecked().map_err(upstream)?;
            value["room_id"] = json!(room.room_id());
            events.push(value);
            if events.len() == limit.clamp(1, 1000) as usize {
                break;
            }
        }
        Ok(json!(events).to_string())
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
        let mut cache = self.widget_avatars.lock().await;
        let now = wasm_bindgen_futures::js_sys::Date::now();
        if cache
            .as_ref()
            .is_none_or(|index| index.room != room_id || now - index.updated >= 30_000.0)
        {
            let mut users = std::collections::HashMap::new();
            for member in room
                .members_no_sync(matrix_sdk::RoomMemberships::ACTIVE)
                .await
                .map_err(upstream)?
            {
                if let Some(avatar) = member.avatar_url() {
                    users.insert(avatar.to_string(), member.user_id().to_string());
                }
            }
            *cache = Some(AvatarIndex {
                room: room_id.to_owned(),
                updated: now,
                users,
            });
        }
        let user = cache
            .as_ref()
            .and_then(|index| index.users.get(uri))
            .cloned();
        drop(cache);
        if let Some(user) = user {
            let id = matrix_sdk::ruma::UserId::parse(user).map_err(upstream)?;
            if let Some(member) = room.get_member_no_sync(&id).await.map_err(upstream)?
                && member.avatar_url().is_some_and(|url| url.as_str() == uri)
            {
                use matrix_sdk::media::MediaFormat;
                use matrix_sdk::media::MediaThumbnailSettings;
                return member
                    .avatar(MediaFormat::Thumbnail(MediaThumbnailSettings::new(
                        64u32.into(),
                        64u32.into(),
                    )))
                    .await
                    .map_err(upstream);
            }
        }
        Ok(None)
    }

    pub async fn widget_turn_servers(&self, room_id: &str) -> Result<String, JsError> {
        let room = self.room(room_id)?;
        if room.state() != RoomState::Joined {
            return Err(JsError::new("Join the room before opening a widget."));
        }
        let relay = room
            .client()
            .send(get_turn_server_info::v3::Request::new())
            .await
            .map_err(upstream)?;
        Ok(json!({
            "username": relay.username, "password": relay.password,
            "uris": relay.uris, "ttl": relay.ttl.as_secs(),
        })
        .to_string())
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
        grants: &str,
    ) -> Result<RoomWidgetSession, JsError> {
        let room = self.room(room_id)?;
        if room.state() != RoomState::Joined {
            return Err(JsError::new("Join the room before opening a widget."));
        }
        let grants: WidgetGrants = serde_json::from_str(grants).map_err(upstream)?;
        let identity = grants.identity;
        let (driver, handle) = WidgetDriver::new(settings(id, wait_for_load, url)?);
        let (abort, registration) = AbortHandle::new_pair();
        let driver_room = room.clone();
        let room_for_permissions = room.clone();
        wasm_bindgen_futures::spawn_local(async move {
            let _ = Abortable::new(
                driver.run(
                    driver_room,
                    WidgetPermissions {
                        grants,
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
            identity,
            abort,
        })
    }
}
