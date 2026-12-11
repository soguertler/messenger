mod account_status;
mod call;
mod media_packs;
mod media_preview;
mod reactions;
mod room_activity;
mod room_settings;
mod spaces;
mod timeline;
mod video_rooms;
mod widgets;

use futures_util::future::join_all;
use matrix_sdk::Client;
use matrix_sdk::authentication::matrix::MatrixSession;
use matrix_sdk::encryption::BackupDownloadStrategy;
use matrix_sdk::encryption::EncryptionSettings;
use matrix_sdk::encryption::VerificationState;
use matrix_sdk::media::MediaFormat;
use matrix_sdk::media::MediaRequestParameters;
use matrix_sdk::media::MediaThumbnailSettings;
use matrix_sdk::room::MessagesOptions;
use matrix_sdk::ruma::OwnedMxcUri;
use matrix_sdk::ruma::OwnedRoomId;
use matrix_sdk::ruma::UserId;
use matrix_sdk::ruma::api::client::message::get_message_events;
use matrix_sdk::ruma::events::AnySyncTimelineEvent;
use matrix_sdk::ruma::events::AnyTimelineEvent;
use matrix_sdk::ruma::events::room::MediaSource;
use matrix_sdk::ruma::events::room::message::RoomMessageEventContent;
use matrix_sdk::ruma::events::space::child::SpaceChildEventContent;
use matrix_sdk::ruma::serde::Raw;
use serde::Deserialize;
use serde::Serialize;
use serde_json::json;
use wasm_bindgen::prelude::*;

#[derive(Serialize, Deserialize)]
struct HistoryPage {
    events: Vec<Raw<AnyTimelineEvent>>,
    older: Option<String>,
}

impl HistoryPage {
    fn key(room_id: &str) -> String {
        format!("messenger.history.v1/{room_id}")
    }

    async fn for_display(self, room: &matrix_sdk::Room) -> Result<String, JsError> {
        let older = self.older.clone();
        let events = self.display_events(room).await;
        Ok(json!({"events":events,"older":older}).to_string())
    }

    async fn display_events(self, room: &matrix_sdk::Room) -> Vec<Raw<AnySyncTimelineEvent>> {
        join_all(self.events.into_iter().map(|event| async move {
            if matches!(event.get_field::<String>("type"), Ok(Some(t)) if t == "m.room.encrypted")
                && let Ok(decrypted) = room.decrypt_event(event.cast_ref_unchecked(), None).await
            {
                return decrypted.raw().clone();
            }
            event.cast::<AnySyncTimelineEvent>()
        }))
        .await
    }
}

async fn room_icon_url(room: &matrix_sdk::Room) -> Option<OwnedMxcUri> {
    if let Some(url) = room.avatar_url() {
        return Some(url);
    }
    let targets = room.direct_targets();
    if targets.len() != 1 || room.active_members_count() > 2 {
        return None;
    }
    let user_id = targets.iter().next()?.as_user_id()?;
    if let Ok(Some(member)) = room.get_member_no_sync(user_id).await {
        return member.avatar_url().map(ToOwned::to_owned);
    }
    room.heroes()
        .await
        .into_iter()
        .find(|hero| hero.user_id == user_id)
        .and_then(|hero| hero.avatar_url)
}

fn upstream(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

#[wasm_bindgen]
pub struct MatrixClient {
    client: Client,
    media_pack_edits: tokio::sync::Mutex<()>,
    widget_avatars: tokio::sync::Mutex<Option<widgets::AvatarIndex>>,
    video_sync: tokio::sync::Mutex<video_rooms::VideoSync>,
}

async fn openid(client: &Client) -> Result<String, JsError> {
    use matrix_sdk::ruma::api::client::account::request_openid_token;
    let token = client
        .send(request_openid_token::v3::Request::new(
            client
                .user_id()
                .ok_or_else(|| JsError::new("Missing session"))?
                .to_owned(),
        ))
        .await
        .map_err(upstream)?;
    Ok(json!({
        "access_token": token.access_token,
        "expires_in": token.expires_in.as_secs(),
        "matrix_server_name": token.matrix_server_name,
        "token_type": token.token_type
    })
    .to_string())
}

async fn build(server: &str, store: &str) -> Result<Client, JsError> {
    if !server.starts_with("https://") {
        return Err(JsError::new("Use an HTTPS homeserver URL"));
    }
    Client::builder()
        .homeserver_url(server)
        .with_encryption_settings(EncryptionSettings {
            auto_enable_cross_signing: true,
            backup_download_strategy: BackupDownloadStrategy::AfterDecryptionFailure,
            ..Default::default()
        })
        .indexeddb_store(store, None)
        .build()
        .await
        .map_err(upstream)
}

#[wasm_bindgen]
impl MatrixClient {
    pub async fn login(
        server: &str,
        username: &str,
        password: &str,
        store: &str,
    ) -> Result<MatrixClient, JsError> {
        let client = build(server, store).await?;
        client
            .matrix_auth()
            .login_username(username, password)
            .initial_device_display_name("Messenger")
            .send()
            .await
            .map_err(upstream)?;
        Ok(Self {
            client,
            media_pack_edits: Default::default(),
            widget_avatars: Default::default(),
            video_sync: Default::default(),
        })
    }
    pub fn session(&self) -> Result<String, JsError> {
        serde_json::to_string(
            &self
                .client
                .matrix_auth()
                .session()
                .ok_or_else(|| JsError::new("Missing session"))?,
        )
        .map_err(upstream)
    }
    pub async fn restore(
        server: &str,
        store: &str,
        session: &str,
    ) -> Result<MatrixClient, JsError> {
        let client = build(server, store).await?;
        let session: MatrixSession = serde_json::from_str(session).map_err(upstream)?;
        client.restore_session(session).await.map_err(upstream)?;
        Ok(Self {
            client,
            media_pack_edits: Default::default(),
            widget_avatars: Default::default(),
            video_sync: Default::default(),
        })
    }
    pub async fn rooms(&self) -> Result<String, JsError> {
        use matrix_sdk::ruma::api::error::ErrorKind;
        let notifications = match room_activity::sync(&self.client).await {
            Ok(notifications) => notifications,
            Err(error) => {
                let kind = error.client_api_error_kind();
                if matches!(kind, Some(ErrorKind::UnknownToken(data)) if !data.soft_logout) {
                    return Ok(json!({"sessionRevoked": true}).to_string());
                }
                return Err(upstream(error));
            }
        };
        let rooms: serde_json::Value =
            serde_json::from_str(&self.cached_rooms().await?).map_err(upstream)?;
        Ok(serde_json::json!({ "rooms": rooms, "notifications": notifications }).to_string())
    }

    pub async fn request_openid_token(&self) -> Result<String, JsError> {
        openid(&self.client).await
    }

    pub async fn start_dm(&self, user_id: &str) -> Result<String, JsError> {
        let user = UserId::parse(user_id.trim()).map_err(upstream)?;
        let own = self
            .client
            .user_id()
            .ok_or_else(|| JsError::new("Missing session"))?;
        for room in self.client.get_dm_rooms(&user) {
            let members = room
                .members(matrix_sdk::RoomMemberships::ACTIVE)
                .await
                .map_err(upstream)?;
            if members.len() == 2
                && members.iter().any(|m| m.user_id() == own)
                && members.iter().any(|m| m.user_id() == &*user)
            {
                return Ok(room.room_id().to_string());
            }
        }
        let room = self.client.create_dm(&user).await.map_err(upstream)?;
        Ok(room.room_id().to_string())
    }

    pub async fn create_room(
        &self,
        name: &str,
        public_local: bool,
        video: bool,
    ) -> Result<String, JsError> {
        use matrix_sdk::ruma::api::client::room::create_room::v3::Request;
        use matrix_sdk::ruma::api::client::room::create_room::v3::RoomPreset;
        use matrix_sdk::ruma::events::InitialStateEvent;
        use matrix_sdk::ruma::events::room::encryption::RoomEncryptionEventContent;
        let name = name.trim();
        if name.is_empty() {
            return Err(JsError::new("Enter a room name"));
        }
        let mut request = Request::new();
        request.name = Some(name.to_owned());
        use matrix_sdk::ruma::api::client::room::create_room::v3::CreationContent;
        if public_local || video {
            let mut creation = CreationContent::new();
            creation.federate = !public_local;
            if video {
                creation.room_type = Some(video_rooms::ROOM_TYPE.into());
            }
            request.creation_content = Some(Raw::new(&creation).map_err(upstream)?);
        }
        request.preset = Some(if public_local {
            use matrix_sdk::ruma::api::client::room::Visibility;
            request.visibility = Visibility::Public;
            RoomPreset::PublicChat
        } else {
            RoomPreset::PrivateChat
        });
        if video {
            request.power_level_content_override = Some(
                serde_json::from_value(json!({
                    "events": {
                        "org.matrix.msc3401.call.member": 0,
                        "org.matrix.msc4143.rtc.slot": 0,
                        "m.rtc.slot": 0
                    }
                }))
                .map_err(upstream)?,
            );
        }
        request.initial_state.push(
            InitialStateEvent::with_empty_state_key(
                RoomEncryptionEventContent::with_recommended_defaults(),
            )
            .to_raw_any(),
        );
        let room = self.client.create_room(request).await.map_err(upstream)?;
        Ok(room.room_id().to_string())
    }

    pub async fn invited_rooms(&self) -> Result<String, JsError> {
        let mut invites = Vec::new();
        for room in self.client.invited_rooms() {
            invites.push(json!({
                "id": room.room_id(),
                "name": room.display_name().await.map_err(upstream)?.to_string(),
            }));
        }
        Ok(json!(invites).to_string())
    }

    pub async fn leave_room(&self, id: &str) -> Result<(), JsError> {
        self.room(id)?.leave().await.map_err(upstream)
    }

    pub async fn accept_invite(&self, id: &str) -> Result<(), JsError> {
        let room = self.room(id)?;
        match room.state() {
            matrix_sdk::RoomState::Invited => room.join().await.map_err(upstream),
            matrix_sdk::RoomState::Joined => Ok(()),
            _ => Err(JsError::new("This invitation is no longer available.")),
        }
    }

    pub async fn cached_rooms(&self) -> Result<String, JsError> {
        let activity = room_activity::cached(&self.client)
            .await
            .map_err(upstream)?
            .unwrap_or_default();
        let mut rows = Vec::new();
        let joined = self.client.joined_rooms();
        let mut direct_rooms = std::collections::BTreeMap::new();
        for room in &joined {
            for target in room.direct_targets() {
                if let Some(user) = target.as_user_id()
                    && user != room.own_user_id()
                {
                    direct_rooms
                        .entry(user.to_owned())
                        .or_insert_with(Vec::new)
                        .push(room.room_id());
                }
            }
        }
        for room in &joined {
            let direct_targets: Vec<_> = room
                .direct_targets()
                .iter()
                .filter_map(|target| target.as_user_id())
                .filter(|user| *user != room.own_user_id())
                .map(ToString::to_string)
                .collect();
            let mut children = Vec::new();
            let mut member_dms = std::collections::BTreeSet::new();
            if room.is_space() {
                if !direct_rooms.is_empty() {
                    let members = self
                        .client
                        .state_store()
                        .get_user_ids(room.room_id(), matrix_sdk::RoomMemberships::JOIN)
                        .await
                        .map_err(upstream)?;
                    for member in members {
                        if let Some(ids) = direct_rooms.get(&member) {
                            member_dms.extend(ids.iter().copied());
                        }
                    }
                }
                for raw in room
                    .get_state_events_static::<SpaceChildEventContent>()
                    .await
                    .map_err(upstream)?
                {
                    if let Ok(event) = raw.deserialize()
                        && let Some(child) = event.as_sync().and_then(|e| e.as_original())
                        && !child.content.via.is_empty()
                    {
                        children.push((
                            child.content.order.clone(),
                            child.origin_server_ts,
                            child.state_key.clone(),
                        ));
                    }
                }
            }
            children.sort_by(|a, b| a.0.is_none().cmp(&b.0.is_none()).then_with(|| a.cmp(b)));
            let children: Vec<_> = children.into_iter().map(|(_, _, id)| id).collect();
            use matrix_sdk::ruma::events::MessageLikeEventType;
            let can_send_messages = if room.is_space() {
                false
            } else {
                let levels = room.power_levels_or_default().await;
                let user = room.own_user_id();
                levels.user_can_send_message(user, MessageLikeEventType::RoomMessage)
                    && (!room.encryption_state().is_encrypted()
                        || levels.user_can_send_message(user, MessageLikeEventType::RoomEncrypted))
            };
            let unread = room.unread_notification_counts();
            rows.push(json!({
                "canSendMessages": can_send_messages,
                "hasUnread": room.num_unread_messages() > 0
                    || room.num_unread_notifications() > 0 || unread.notification_count > 0,
                "unreadMentions": room.num_unread_mentions().max(unread.highlight_count),
                "replacementRoomId": room.successor_room().map(|replacement| replacement.room_id),
                "isSpace": room.is_space(),
                "isVideo": video_rooms::is_video(room),
                "callMembers": if video_rooms::is_video(room) { video_rooms::members(room).await? } else { Vec::new() },
                "lastActivity": activity.get(room.room_id()),
                "tags": room.tags().await.map_err(upstream)?.unwrap_or_default(),
                "isDirect": room.is_direct().await.map_err(upstream)?,
                "children": children,
                "memberDmIds": member_dms,
                "directTargets": direct_targets,
                "id": room.room_id(),
                "name": room.display_name().await.map_err(upstream)?.to_string(),
                "avatarUrl": room_icon_url(room).await,
            }));
        }
        Ok(json!(rows).to_string())
    }

    pub async fn search_users(&self, query: String) -> Result<String, JsError> {
        use matrix_sdk::ruma::api::client::user_directory::search_users;
        let response = self
            .client
            .send(search_users::v3::Request::new(query))
            .await
            .map_err(upstream)?;
        Ok(json!({"results":response.results,"limited":response.limited}).to_string())
    }

    pub async fn search_room_messages(&self, query: String) -> Result<String, JsError> {
        use matrix_sdk::ruma::api::client::search::search_events::v3::Categories;
        use matrix_sdk::ruma::api::client::search::search_events::v3::Criteria;
        use matrix_sdk::ruma::api::client::search::search_events::v3::OrderBy;
        use matrix_sdk::ruma::api::client::search::search_events::v3::Request;
        use matrix_sdk::ruma::api::client::search::search_events::v3::SearchKeys;
        let query = query.trim().chars().take(120).collect::<String>();
        if query.chars().count() < 2 {
            return Ok("[]".into());
        }
        let rooms: Vec<_> = self
            .client
            .joined_rooms()
            .into_iter()
            .filter(|room| {
                matches!(
                    room.encryption_state(),
                    matrix_sdk::EncryptionState::NotEncrypted
                )
            })
            .map(|room| room.room_id().to_owned())
            .collect();
        if rooms.is_empty() {
            return Ok("[]".into());
        }
        // Keep a hyphenated word intact in homeserver full-text query syntax.
        let query = if query.contains('-') && !query.contains('"') {
            format!("\"{query}\"")
        } else {
            query
        };
        let mut criteria = Criteria::new(query);
        criteria.keys = Some(vec![SearchKeys::ContentBody]);
        criteria.filter.rooms = Some(rooms.clone());
        criteria.filter.types = Some(vec!["m.room.message".into(), "m.sticker".into()]);
        criteria.filter.limit = Some(30u32.into());
        criteria.order_by = Some(OrderBy::Rank);
        let mut categories = Categories::new();
        categories.room_events = Some(criteria);
        let response = self
            .client
            .send(Request::new(categories))
            .await
            .map_err(upstream)?;
        let events: Vec<_> = response.search_categories.room_events.results.into_iter()
            .filter_map(|hit| hit.result)
            .filter(|event| matches!(event.get_field::<OwnedRoomId>("room_id"), Ok(Some(id)) if rooms.contains(&id)))
            .collect();
        serde_json::to_string(&events).map_err(upstream)
    }

    pub async fn message_context(&self, id: &str, event: &str) -> Result<String, JsError> {
        use matrix_sdk::ruma::EventId;
        use matrix_sdk::ruma::api::client::context::get_context::v3::Request;
        let room = self.room(id)?;
        let mut request = Request::new(
            room.room_id().to_owned(),
            EventId::parse(event).map_err(upstream)?,
        );
        request.limit = 24u32.into();
        let response = self.client.send(request).await.map_err(upstream)?;
        let page = HistoryPage {
            events: response
                .events_before
                .into_iter()
                .rev()
                .chain(response.event)
                .chain(response.events_after)
                .collect(),
            older: response.start,
        };
        let older = page.older.clone();
        let events = page.display_events(&room).await;
        Ok(json!({"events":events,"older":older,"newer":response.end}).to_string())
    }

    pub async fn newer_history(&self, id: &str, from: String) -> Result<String, JsError> {
        let room = self.room(id)?;
        let mut request = get_message_events::v3::Request::new(
            room.room_id().to_owned(),
            MessagesOptions::forward().dir,
        );
        request.from = Some(from);
        request.limit = 50u32.into();
        let response = self.client.send(request).await.map_err(upstream)?;
        let events = HistoryPage {
            events: response.chunk,
            older: None,
        }
        .display_events(&room)
        .await;
        Ok(json!({"events":events,"newer":response.end}).to_string())
    }

    pub async fn history(&self, id: &str) -> Result<String, JsError> {
        let page = self
            .room(id)?
            .messages(MessagesOptions::backward())
            .await
            .map_err(upstream)?;
        let events: Vec<_> = page.chunk.iter().rev().map(|event| event.raw()).collect();
        serde_json::to_string(&events).map_err(upstream)
    }

    pub async fn history_page(&self, id: &str, from: Option<String>) -> Result<String, JsError> {
        let room = self.room(id)?;
        let latest = from.is_none();
        let mut request = get_message_events::v3::Request::new(
            room.room_id().to_owned(),
            MessagesOptions::backward().dir,
        );
        request.from = from;
        request.limit = if latest { 50u32 } else { 100u32 }.into();
        let response = self.client.send(request).await.map_err(upstream)?;
        let page = HistoryPage {
            events: response.chunk.into_iter().rev().collect(),
            older: response.end,
        };
        if latest && let Ok(bytes) = serde_json::to_vec(&page) {
            // Persist the homeserver payload before decrypting it for display.
            let _ = self
                .client
                .state_store()
                .set_custom_value_no_read(HistoryPage::key(id).as_bytes(), bytes)
                .await;
        }
        page.for_display(&room).await
    }

    pub async fn cached_history(&self, id: &str) -> Result<Option<String>, JsError> {
        let Some(bytes) = self
            .client
            .state_store()
            .get_custom_value(HistoryPage::key(id).as_bytes())
            .await
            .map_err(upstream)?
        else {
            return Ok(None);
        };
        let page: HistoryPage = serde_json::from_slice(&bytes).map_err(upstream)?;
        Ok(Some(page.for_display(&self.room(id)?).await?))
    }

    pub async fn room_avatar(&self, room_id: &str) -> Result<Option<Vec<u8>>, JsError> {
        let Some(url) = room_icon_url(&self.room(room_id)?).await else {
            return Ok(None);
        };
        let request = MediaRequestParameters {
            source: MediaSource::Plain(url),
            format: MediaFormat::Thumbnail(MediaThumbnailSettings::new(64u32.into(), 64u32.into())),
        };
        self.client
            .media()
            .get_media_content(&request, true)
            .await
            .map(Some)
            .map_err(upstream)
    }

    pub async fn member_name(
        &self,
        room_id: &str,
        user_id: &str,
    ) -> Result<Option<String>, JsError> {
        let member = self
            .room(room_id)?
            .get_member_no_sync(UserId::parse(user_id).map_err(upstream)?.as_ref())
            .await
            .map_err(upstream)?;
        Ok(member.and_then(|m| m.display_name().map(str::to_owned)))
    }

    pub async fn member_avatar(
        &self,
        room_id: &str,
        user_id: &str,
    ) -> Result<Option<Vec<u8>>, JsError> {
        let member = self
            .room(room_id)?
            .get_member_no_sync(UserId::parse(user_id).map_err(upstream)?.as_ref())
            .await
            .map_err(upstream)?;
        let Some(member) = member else {
            return Ok(None);
        };
        let thumbnail = MediaThumbnailSettings::new(64u32.into(), 64u32.into());
        member
            .avatar(MediaFormat::Thumbnail(thumbnail))
            .await
            .map_err(upstream)
    }

    pub async fn attachment(&self, source: &str) -> Result<Vec<u8>, JsError> {
        let source = serde_json::from_str(source).map_err(upstream)?;
        let request = MediaRequestParameters {
            source,
            format: MediaFormat::File,
        };
        self.client
            .media()
            .get_media_content(&request, true)
            .await
            .map_err(upstream)
    }

    pub fn format_markdown(&self, body: &str) -> Option<String> {
        use matrix_sdk::ruma::events::room::message::FormattedBody;
        FormattedBody::markdown(body).map(|formatted| formatted.body)
    }

    pub async fn send(
        &self,
        id: &str,
        body: &str,
        html: Option<String>,
        transaction_id: Option<String>,
    ) -> Result<String, JsError> {
        let room = self.room(id)?;
        let send = room.send(match html {
            Some(html) => RoomMessageEventContent::text_html(body, html),
            None => RoomMessageEventContent::text_markdown(body),
        });
        let send = match transaction_id {
            Some(id) => send.with_transaction_id(id.into()),
            None => send,
        };
        Ok(send.await.map_err(upstream)?.response.event_id.to_string())
    }
    pub async fn send_attachment(
        &self,
        id: &str,
        filename: &str,
        mime: &str,
        bytes: Vec<u8>,
        transaction_id: &str,
    ) -> Result<String, JsError> {
        use matrix_sdk::attachment::AttachmentConfig;
        use matrix_sdk::attachment::AttachmentInfo;
        use matrix_sdk::attachment::BaseAudioInfo;
        use matrix_sdk::attachment::BaseFileInfo;
        use matrix_sdk::attachment::BaseImageInfo;
        use matrix_sdk::attachment::BaseVideoInfo;
        if bytes.is_empty() || bytes.len() > 20 * 1024 * 1024 {
            return Err(JsError::new(
                "Attachments must be between 1 byte and 20 MiB.",
            ));
        }
        let media_type = mime.split_once('/').map(|(kind, _)| kind);
        let mime = mime.parse().map_err(upstream)?;
        let size = (bytes.len() as u32).into();
        let size = Some(size);
        let info = match media_type {
            Some("image") => AttachmentInfo::Image(BaseImageInfo {
                size,
                ..Default::default()
            }),
            Some("video") => AttachmentInfo::Video(BaseVideoInfo {
                size,
                ..Default::default()
            }),
            Some("audio") => AttachmentInfo::Audio(BaseAudioInfo {
                size,
                ..Default::default()
            }),
            _ => AttachmentInfo::File(BaseFileInfo { size }),
        };
        let config = AttachmentConfig::new()
            .txn_id(transaction_id.into())
            .info(info);
        Ok(self
            .room(id)?
            .send_attachment(filename, &mime, bytes, config)
            .await
            .map_err(upstream)?
            .event_id
            .to_string())
    }

    pub async fn send_sticker(
        &self,
        id: &str,
        url: &str,
        body: &str,
        info: &str,
        transaction_id: &str,
    ) -> Result<String, JsError> {
        let url: OwnedMxcUri = url.into();
        url.validate().map_err(upstream)?;
        let info: serde_json::Map<String, serde_json::Value> =
            serde_json::from_str(info).map_err(upstream)?;
        let room = self.room(id)?;
        Ok(room
            .send_raw(
                "m.sticker",
                serde_json::json!({ "url": url, "body": body, "info": info }),
            )
            .with_transaction_id(transaction_id.into())
            .await
            .map_err(upstream)?
            .response
            .event_id
            .to_string())
    }

    pub fn is_verified(&self) -> bool {
        self.client.encryption().verification_state().get() == VerificationState::Verified
    }

    pub async fn verify_with_recovery_key(&self, recovery_key: &str) -> Result<(), JsError> {
        let encryption = self.client.encryption();
        encryption.wait_for_e2ee_initialization_tasks().await;
        encryption
            .recovery()
            .recover(recovery_key.trim())
            .await
            .map_err(upstream)?;
        let device = encryption.get_own_device().await.map_err(upstream)?;
        if device.is_some_and(|device| device.is_cross_signed_by_owner() && device.is_verified()) {
            Ok(())
        } else {
            Err(JsError::new(
                "Recovery finished, but the current device is still unverified.",
            ))
        }
    }

    pub async fn logout(&self) -> Result<(), JsError> {
        self.client.matrix_auth().logout().await.map_err(upstream)?;
        Ok(())
    }
}
impl MatrixClient {
    fn room(&self, id: &str) -> Result<matrix_sdk::Room, JsError> {
        let id: OwnedRoomId = id.try_into().map_err(upstream)?;
        self.client
            .get_room(&id)
            .ok_or_else(|| JsError::new("Unknown room"))
    }
}
