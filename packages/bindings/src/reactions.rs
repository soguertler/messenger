use matrix_sdk::ruma::EventId;
use matrix_sdk::ruma::events::reaction::ReactionEventContent;
use matrix_sdk::ruma::events::relation::Annotation;
use wasm_bindgen::prelude::*;

use crate::MatrixClient;
use crate::upstream;

#[wasm_bindgen]
impl MatrixClient {
    pub fn own_user_id(&self) -> Result<String, JsError> {
        self.client
            .user_id()
            .map(ToString::to_string)
            .ok_or_else(|| JsError::new("Not signed in"))
    }

    pub async fn send_reaction(
        &self,
        room: &str,
        target: &str,
        key: &str,
    ) -> Result<String, JsError> {
        let annotation = Annotation::new(EventId::parse(target).map_err(upstream)?, key.to_owned());
        let response = self
            .room(room)?
            .send(ReactionEventContent::new(annotation))
            .await
            .map_err(upstream)?;
        Ok(response.response.event_id.to_string())
    }

    pub async fn remove_reaction(&self, room: &str, reaction: &str) -> Result<String, JsError> {
        let event_id = EventId::parse(reaction).map_err(upstream)?;
        let response = self
            .room(room)?
            .redact(&event_id, None, None)
            .await
            .map_err(upstream)?;
        Ok(response.event_id.to_string())
    }
}
