use std::collections::BTreeMap;
use std::collections::BTreeSet;

use futures_util::StreamExt;
use matrix_sdk::RoomState;
use matrix_sdk::deserialized_responses::RawAnySyncOrStrippedState;
use matrix_sdk::room::ParentSpace;
use matrix_sdk::ruma::MxcUri;
use matrix_sdk::ruma::OwnedMxcUri;
use matrix_sdk::ruma::OwnedRoomId;
use matrix_sdk::ruma::RoomId;
use matrix_sdk::ruma::api::client::state::get_state_event_for_key;
use matrix_sdk::ruma::api::error::ErrorKind;
use matrix_sdk::ruma::events::room::message::AudioInfo;
use serde::Deserialize;
use serde::Serialize;
use serde_json::Map;
use serde_json::Value;
use serde_json::json;
use wasm_bindgen::prelude::*;

use crate::MatrixClient;
use crate::upstream;

const SOUND_ICON_KEY: &str = "io.github.soguertler.messenger.sound_icon";

fn pack_types(kind: &str) -> Result<(&'static [&'static str], &'static [&'static str]), JsError> {
    match kind {
        "sound" => Ok((
            &["moe.crafty.room_soundboard"],
            &["moe.crafty.soundboard_rooms"],
        )),
        "emoji" => Ok((
            &["m.room.image_pack", "im.ponies.room_emotes"],
            &["m.image_pack.rooms", "im.ponies.emote_rooms"],
        )),
        _ => Err(JsError::new("Unknown media pack type")),
    }
}

#[derive(Default, Deserialize, Serialize)]
struct GlobalPacks {
    #[serde(default)]
    rooms: BTreeMap<OwnedRoomId, BTreeMap<String, Map<String, Value>>>,
    #[serde(flatten)]
    extra: Map<String, Value>,
}

#[derive(Deserialize, Serialize)]
struct NewPackItem {
    url: OwnedMxcUri,
    #[serde(skip_serializing_if = "Option::is_none")]
    body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    info: Option<AudioInfo>,
    #[serde(
        rename = "io.github.soguertler.messenger.sound_icon",
        skip_serializing_if = "Option::is_none"
    )]
    sound_icon: Option<SoundIcon>,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum SoundIcon {
    Unicode { emoji: String },
    Custom { url: OwnedMxcUri, alt: String },
}

impl SoundIcon {
    fn validate(&self, field: &str) -> Result<(), JsError> {
        if field != "sounds" {
            return Err(JsError::new("Icons can only be assigned to sounds."));
        }
        match self {
            Self::Unicode { emoji }
                if emoji.len() <= 256
                    && !emoji.is_ascii()
                    && !emoji
                        .chars()
                        .any(|ch| ch.is_control() || ch.is_whitespace()) =>
            {
                Ok(())
            }
            Self::Custom { url, alt }
                if url.as_str().len() <= 2048
                    && !alt.trim().is_empty()
                    && alt.chars().count() <= 128 =>
            {
                url.validate().map_err(upstream)
            }
            _ => Err(JsError::new("Invalid sound icon.")),
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum ImagePackUsage {
    Emoticon,
    Sticker,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum PackEdit {
    Create {
        name: String,
        #[serde(default)]
        sticker_only: bool,
        usage: Option<ImagePackUsage>,
    },
    Delete,
    Add {
        shortcode: String,
        item: NewPackItem,
    },
    Remove {
        shortcode: String,
    },
    SetSoundIcon {
        shortcode: String,
        icon: Option<SoundIcon>,
    },
}

async fn latest_pack(room: &matrix_sdk::Room, types: &[&str], key: &str) -> Result<Value, JsError> {
    for &kind in types {
        let request = get_state_event_for_key::v3::Request::new(
            room.room_id().to_owned(),
            kind.into(),
            key.to_owned(),
        );
        match room.client().send(request).await {
            Ok(response) => {
                return response
                    .into_content()
                    .deserialize_as_unchecked()
                    .map_err(upstream);
            }
            Err(error) if error.client_api_error_kind() == Some(&ErrorKind::NotFound) => continue,
            Err(error) => return Err(upstream(error)),
        }
    }
    Err(JsError::new("This media pack no longer exists."))
}

fn apply_item_edit(content: &mut Value, field: &str, edit: PackEdit) -> Result<(), JsError> {
    let items = content
        .get_mut(field)
        .and_then(Value::as_object_mut)
        .ok_or_else(|| JsError::new("This media pack no longer exists or is invalid."))?;
    match edit {
        PackEdit::Add { shortcode, item } => {
            if shortcode.is_empty()
                || shortcode.len() > 100
                || !shortcode
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
            {
                return Err(JsError::new("Invalid media shortcode."));
            }
            item.url.validate().map_err(upstream)?;
            if let Some(icon) = &item.sound_icon {
                icon.validate(field)?;
            }
            if items.contains_key(&shortcode) {
                return Err(JsError::new("That shortcode is already in this pack."));
            }
            items.insert(shortcode, serde_json::to_value(item).map_err(upstream)?);
        }
        PackEdit::Remove { shortcode } => {
            items.remove(&shortcode);
        }
        PackEdit::SetSoundIcon { shortcode, icon } => {
            if field != "sounds" {
                return Err(JsError::new("Icons can only be assigned to sounds."));
            }
            let item = items
                .get_mut(&shortcode)
                .and_then(Value::as_object_mut)
                .ok_or_else(|| JsError::new("This sound no longer exists."))?;
            if let Some(icon) = icon {
                icon.validate(field)?;
                item.insert(
                    SOUND_ICON_KEY.to_owned(),
                    serde_json::to_value(icon).map_err(upstream)?,
                );
            } else {
                item.remove(SOUND_ICON_KEY);
            }
        }
        _ => unreachable!("only item edits reach this function"),
    }
    Ok(())
}

impl MatrixClient {
    async fn fetch_global_packs(&self, types: &[&str]) -> Result<GlobalPacks, JsError> {
        for &kind in types {
            if let Some(raw) = self
                .client
                .account()
                .fetch_account_data(kind.into())
                .await
                .map_err(upstream)?
            {
                return raw.deserialize_as_unchecked().map_err(upstream);
            }
        }
        Ok(GlobalPacks::default())
    }
}

async fn packs(
    room: &matrix_sdk::Room,
    types: &[&str],
    keys: Option<&BTreeMap<String, Map<String, Value>>>,
) -> Result<Vec<Value>, JsError> {
    let mut result = Vec::new();
    let mut seen = BTreeSet::new();
    let name = room.display_name().await.map_err(upstream)?.to_string();
    for &kind in types {
        for event in room.get_state_events(kind.into()).await.map_err(upstream)? {
            let RawAnySyncOrStrippedState::Sync(raw) = event else {
                continue;
            };
            let Some(key) = raw.get_field::<String>("state_key").map_err(upstream)? else {
                continue;
            };
            if keys.is_some_and(|keys| !keys.contains_key(&key)) || !seen.insert(key.clone()) {
                continue;
            }
            if let Some(content) = raw.get_field::<Value>("content").map_err(upstream)? {
                result.push(json!({"roomId":room.room_id(),"roomName":name,
                    "avatarUrl":room.avatar_url(),"key":key,"content":content}));
            }
        }
    }
    Ok(result)
}

#[wasm_bindgen]
impl MatrixClient {
    pub async fn media_packs(
        &self,
        id: &str,
        kind: &str,
        available: bool,
    ) -> Result<String, JsError> {
        let (types, account_types) = pack_types(kind)?;
        let room = self.room(id)?;
        let mut result = Vec::new();
        if available {
            for &kind in account_types {
                let Some(raw) = self
                    .client
                    .account()
                    .account_data_raw(kind.into())
                    .await
                    .map_err(upstream)?
                else {
                    continue;
                };
                let content: GlobalPacks = raw.deserialize_as_unchecked().map_err(upstream)?;
                for (id, keys) in content.rooms {
                    if let Some(source) = self.client.get_room(&id)
                        && source.state() == RoomState::Joined
                    {
                        result.extend(packs(&source, types, Some(&keys)).await?);
                    }
                }
                break;
            }
        }
        let mut visited = BTreeSet::new();
        let mut current = Some(room);
        for _ in 0..if available { 10 } else { 1 } {
            let Some(room) = current.take() else { break };
            if room.state() != RoomState::Joined || !visited.insert(room.room_id().to_owned()) {
                break;
            }
            result.extend(packs(&room, types, None).await?);
            if available {
                let mut canonical = BTreeSet::new();
                for event in room
                    .get_state_events("m.space.parent".into())
                    .await
                    .map_err(upstream)?
                {
                    let RawAnySyncOrStrippedState::Sync(raw) = event else {
                        continue;
                    };
                    if let Some(content) = raw.get_field::<Value>("content").map_err(upstream)?
                        && content.get("canonical").and_then(Value::as_bool) == Some(true)
                        && content
                            .get("via")
                            .and_then(Value::as_array)
                            .is_some_and(|via| !via.is_empty())
                        && let Some(id) = raw.get_field::<String>("state_key").map_err(upstream)?
                        && let Ok(id) = RoomId::parse(id)
                    {
                        canonical.insert(id);
                    }
                }
                if !canonical.is_empty() {
                    let parents = room.parent_spaces().await.map_err(upstream)?;
                    futures_util::pin_mut!(parents);
                    while let Some(parent) = parents.next().await {
                        if let Ok(
                            ParentSpace::Reciprocal(parent) | ParentSpace::WithPowerlevel(parent),
                        ) = parent
                            && canonical.contains(parent.room_id())
                            && parent.is_space()
                            && parent.state() == RoomState::Joined
                            && current
                                .as_ref()
                                .is_none_or(|existing| parent.room_id() < existing.room_id())
                        {
                            current = Some(parent);
                        }
                    }
                }
            }
        }
        let mut seen = BTreeSet::new();
        result.retain(|pack| seen.insert((pack["roomId"].to_string(), pack["key"].to_string())));
        Ok(json!(result).to_string())
    }

    pub async fn edit_media_pack(
        &self,
        id: &str,
        kind: &str,
        key: &str,
        edit: &str,
    ) -> Result<String, JsError> {
        let (types, _) = pack_types(kind)?;
        let room = self.room(id)?;
        let edit: PackEdit = serde_json::from_str(edit).map_err(upstream)?;
        let field = if kind == "sound" { "sounds" } else { "images" };
        let _guard = self.media_pack_edits.lock().await;
        let content = match edit {
            PackEdit::Create {
                name,
                sticker_only,
                usage,
            } if !name.trim().is_empty() => {
                let mut pack = json!({"display_name":name.trim()});
                if field == "images"
                    && let Some(usage) = usage.or(sticker_only.then_some(ImagePackUsage::Sticker))
                {
                    pack["usage"] = json!([usage]);
                }
                json!({"pack":pack, (field):{}})
            }
            PackEdit::Create { .. } => return Err(JsError::new("Enter a pack name.")),
            PackEdit::Delete => json!({}),
            edit => {
                let mut content = latest_pack(&room, types, key).await?;
                apply_item_edit(&mut content, field, edit)?;
                content
            }
        };
        let row = if content.get(field).is_some() {
            json!({"roomId":room.room_id(),"roomName":room.display_name().await.map_err(upstream)?.to_string(),
                "avatarUrl":room.avatar_url(),"key":key,"content":content})
        } else {
            Value::Null
        };
        room.send_state_event_raw(types[0], key, content)
            .await
            .map_err(upstream)?;
        Ok(row.to_string())
    }

    pub async fn global_media_pack_keys(&self, kind: &str, id: &str) -> Result<String, JsError> {
        let (_, types) = pack_types(kind)?;
        let id = RoomId::parse(id).map_err(upstream)?;
        let data = self.fetch_global_packs(types).await?;
        let keys: Vec<_> = data
            .rooms
            .get(&id)
            .into_iter()
            .flat_map(|packs| packs.keys())
            .collect();
        serde_json::to_string(&keys).map_err(upstream)
    }

    pub async fn set_global_media_pack(
        &self,
        kind: &str,
        id: &str,
        key: Option<String>,
        enabled: bool,
    ) -> Result<String, JsError> {
        let (event_types, types) = pack_types(kind)?;
        let id = RoomId::parse(id).map_err(upstream)?;
        let _guard = self.media_pack_edits.lock().await;
        let mut data = self.fetch_global_packs(types).await?;
        let packs = data.rooms.entry(id.clone()).or_default();
        match (key, enabled) {
            (Some(key), true) => {
                packs.entry(key).or_default();
            }
            (Some(key), false) => {
                packs.remove(&key);
            }
            (None, true) => {
                let room = self.room(id.as_str())?;
                if room.state() != RoomState::Joined {
                    return Err(JsError::new("Join the room to use its packs."));
                }
                let field = if kind == "sound" { "sounds" } else { "images" };
                for pack in self::packs(&room, event_types, None).await? {
                    if pack["content"][field].is_object()
                        && let Some(key) = pack["key"].as_str()
                    {
                        packs.entry(key.to_owned()).or_default();
                    }
                }
            }
            (None, false) => {
                packs.clear();
            }
        }
        let keys = serde_json::to_string(&packs.keys().collect::<Vec<_>>()).map_err(upstream)?;
        if packs.is_empty() {
            data.rooms.remove(&id);
        }
        self.client
            .account()
            .set_account_data_raw(
                types[0].into(),
                matrix_sdk::ruma::serde::Raw::new(&data)
                    .map_err(upstream)?
                    .cast_unchecked(),
            )
            .await
            .map_err(upstream)?;
        Ok(keys)
    }

    pub async fn upload_pack_media(&self, mime: &str, data: Vec<u8>) -> Result<String, JsError> {
        let response = self
            .client
            .media()
            .upload(&mime.parse().map_err(upstream)?, data, None)
            .await
            .map_err(upstream)?;
        Ok(response.content_uri.to_string())
    }

    pub fn pack_media_request(&self, url: &str) -> Result<String, JsError> {
        let (server, id) = <&MxcUri>::from(url).parts().map_err(upstream)?;
        let mut endpoint = self.client.homeserver();
        endpoint
            .path_segments_mut()
            .map_err(|_| JsError::new("Invalid homeserver URL"))?
            .pop_if_empty()
            .extend([
                "_matrix",
                "client",
                "v1",
                "media",
                "download",
                server.as_str(),
                id,
            ]);
        let token = self
            .client
            .access_token()
            .ok_or_else(|| JsError::new("Not signed in"))?;
        Ok(json!({"url":endpoint.as_str(),"token":token}).to_string())
    }
}
