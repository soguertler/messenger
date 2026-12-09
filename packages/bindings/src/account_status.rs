use matrix_sdk::ruma::UserId;
use matrix_sdk::ruma::api::client::presence::get_presence;
use matrix_sdk::ruma::api::client::presence::set_presence;
use matrix_sdk::ruma::presence::PresenceState;
use serde_json::json;
use wasm_bindgen::prelude::*;

use crate::MatrixClient;
use crate::upstream;

#[wasm_bindgen]
impl MatrixClient {
    pub async fn account_profile(&self) -> Result<String, JsError> {
        let user = self
            .client
            .user_id()
            .ok_or_else(|| JsError::new("Not signed in"))?;
        self.user_profile(user.as_str()).await
    }

    pub async fn user_profile(&self, user: &str) -> Result<String, JsError> {
        let user = UserId::parse(user).map_err(upstream)?;
        let profile = self
            .client
            .account()
            .fetch_user_profile_of(&user)
            .await
            .map_err(upstream)?;
        Ok(
            json!({ "name": profile.get("displayname"), "avatarUrl": profile.get("avatar_url") })
                .to_string(),
        )
    }

    pub async fn account_presence(&self) -> Result<String, JsError> {
        let user = self
            .client
            .user_id()
            .ok_or_else(|| JsError::new("Not signed in"))?;
        let response = self
            .client
            .send(get_presence::v3::Request::new(user.to_owned()))
            .await
            .map_err(upstream)?;
        Ok(response.presence.as_str().to_owned())
    }

    pub async fn set_account_presence(&self, presence: &str) -> Result<(), JsError> {
        let presence = match presence {
            "online" => PresenceState::Online,
            "unavailable" => PresenceState::Unavailable,
            "offline" => PresenceState::Offline,
            _ => return Err(JsError::new("Unknown presence")),
        };
        let user = self
            .client
            .user_id()
            .ok_or_else(|| JsError::new("Not signed in"))?;
        self.client
            .send(set_presence::v3::Request::new(
                user.to_owned(),
                presence.clone(),
            ))
            .await
            .map_err(upstream)?;
        self.client
            .set_presence(presence, None, false)
            .await
            .map_err(upstream)
    }
}
