use matrix_sdk::ruma::RoomAliasId;
use matrix_sdk::ruma::RoomId;
use matrix_sdk::ruma::RoomOrAliasId;
use matrix_sdk::ruma::ServerName;
use matrix_sdk::ruma::api::client::directory::get_public_rooms_filtered;
use matrix_sdk::ruma::api::client::room::Visibility;
use matrix_sdk::ruma::api::client::room::create_room::v3;
use matrix_sdk::ruma::directory::RoomTypeFilter;
use matrix_sdk::ruma::room::RoomType;
use matrix_sdk::ruma::serde::Raw;
use serde_json::json;
use wasm_bindgen::prelude::*;

use crate::MatrixClient;
use crate::upstream;

#[wasm_bindgen]
impl MatrixClient {
    pub async fn space_hierarchy(
        &self,
        space: &str,
        from: Option<String>,
    ) -> Result<String, JsError> {
        use matrix_sdk::ruma::api::client::space::get_hierarchy::v1::Request;
        let space = RoomId::parse(space).map_err(upstream)?;
        let mut request = Request::new(space.clone());
        request.from = from;
        request.max_depth = Some(1u32.into());
        request.limit = Some(50u32.into());
        let response = self.client.send(request).await.map_err(upstream)?;
        let rooms: Vec<_> = response
            .rooms
            .into_iter()
            .map(|chunk| chunk.summary)
            .filter(|room| room.room_id != space)
            .collect();
        Ok(json!({ "rooms": rooms, "next": response.next_batch }).to_string())
    }

    pub async fn join_space_child(&self, space: &str, child: &str) -> Result<String, JsError> {
        use matrix_sdk::ruma::events::space::child::SpaceChildEventContent;
        let parent = self.room(space)?;
        let child = RoomOrAliasId::parse(child).map_err(upstream)?;
        let via = parent
            .get_state_events_static::<SpaceChildEventContent>()
            .await
            .map_err(upstream)?
            .into_iter()
            .filter_map(|raw| raw.deserialize().ok())
            .filter_map(|event| {
                event
                    .as_sync()
                    .and_then(|event| event.as_original())
                    .cloned()
            })
            .find(|event| event.state_key.as_str() == child.as_str())
            .map(|event| event.content.via)
            .unwrap_or_default();
        let room = self
            .client
            .join_room_by_id_or_alias(&child, &via)
            .await
            .map_err(upstream)?;
        Ok(room.room_id().to_string())
    }

    pub async fn public_spaces(
        &self,
        server: &str,
        query: &str,
        since: Option<String>,
    ) -> Result<String, JsError> {
        let mut request = get_public_rooms_filtered::v3::Request::new();
        if !server.trim().is_empty() {
            request.server = Some(ServerName::parse(server.trim()).map_err(upstream)?);
        }
        request.limit = Some(30u32.into());
        request.since = since;
        request.filter.room_types = vec![RoomTypeFilter::Space];
        if !query.trim().is_empty() {
            request.filter.generic_search_term = Some(query.trim().to_owned());
        }
        let response = self
            .client
            .public_rooms_filtered(request)
            .await
            .map_err(upstream)?;
        let spaces: Vec<_> = response
            .chunk
            .into_iter()
            .filter(|room| room.room_type == Some(RoomType::Space))
            .collect();
        Ok(json!({ "spaces": spaces, "next": response.next_batch }).to_string())
    }

    pub async fn join_space(&self, id: &str, server: &str) -> Result<String, JsError> {
        let via = (!server.trim().is_empty())
            .then(|| server.trim().to_owned())
            .into_iter()
            .collect();
        self.join_room(id, via).await
    }

    pub async fn resolve_room_alias(&self, alias: &str) -> Result<String, JsError> {
        let alias = RoomAliasId::parse(alias).map_err(upstream)?;
        let response = self
            .client
            .resolve_room_alias(&alias)
            .await
            .map_err(upstream)?;
        Ok(json!({ "id": response.room_id, "via": response.servers }).to_string())
    }

    pub async fn join_room(&self, id: &str, via: Vec<String>) -> Result<String, JsError> {
        let id = RoomOrAliasId::parse(id).map_err(upstream)?;
        let via = via
            .into_iter()
            .map(ServerName::parse)
            .collect::<Result<Vec<_>, _>>()
            .map_err(upstream)?;
        let room = self
            .client
            .join_room_by_id_or_alias(&id, &via)
            .await
            .map_err(upstream)?;
        Ok(room.room_id().to_string())
    }

    pub async fn create_space(
        &self,
        name: &str,
        topic: &str,
        public: bool,
    ) -> Result<String, JsError> {
        let name = name.trim();
        if name.is_empty() {
            return Err(JsError::new("Enter a space name"));
        }
        let mut request = v3::Request::new();
        request.name = Some(name.to_owned());
        if !topic.trim().is_empty() {
            request.topic = Some(topic.trim().to_owned());
        }
        let mut creation = v3::CreationContent::new();
        creation.room_type = Some(RoomType::Space);
        request.creation_content = Some(Raw::new(&creation).map_err(upstream)?);
        request.preset = Some(if public {
            request.visibility = Visibility::Public;
            v3::RoomPreset::PublicChat
        } else {
            v3::RoomPreset::PrivateChat
        });
        let room = self.client.create_room(request).await.map_err(upstream)?;
        Ok(room.room_id().to_string())
    }

    pub async fn set_space_child(
        &self,
        space: &str,
        child: &str,
        linked: bool,
    ) -> Result<(), JsError> {
        let parent = self.room(space)?;
        if !parent.is_space() {
            return Err(JsError::new("The parent must be a space"));
        }
        let child_id = RoomId::parse(child).map_err(upstream)?;
        let content = if linked {
            if parent.room_id().as_str() == child_id.as_str() {
                return Err(JsError::new("A space cannot contain itself"));
            }
            self.room(child)?;
            let user = self
                .client
                .user_id()
                .ok_or_else(|| JsError::new("No signed-in user"))?;
            json!({ "via": [user.server_name()] })
        } else {
            json!({})
        };
        parent
            .send_state_event_raw("m.space.child", child_id.as_str(), content)
            .await
            .map_err(upstream)?;
        Ok(())
    }
}
