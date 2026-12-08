use std::borrow::Cow;
use std::io::Read;

use matrix_sdk::ruma::api::Metadata;
use matrix_sdk::ruma::api::OutgoingRequestExt;
use matrix_sdk::ruma::api::auth_scheme::SendAccessToken;
use matrix_sdk::ruma::api::client::authenticated_media;
use matrix_sdk::ruma::api::client::media;
use matrix_sdk::ruma::events::room::MediaSource;
use matrix_sdk_crypto::AttachmentDecryptor;
use serde_json::json;
use wasm_bindgen::prelude::*;

use crate::MatrixClient;
use crate::upstream;

#[wasm_bindgen]
impl MatrixClient {
    pub async fn preview_request(
        &self,
        source: &str,
        thumbnail_size: Option<u32>,
    ) -> Result<String, JsError> {
        let source: MediaSource = serde_json::from_str(source).map_err(upstream)?;
        let uri = match &source {
            MediaSource::Plain(uri) => uri,
            MediaSource::Encrypted(file) => &file.url,
        };
        uri.validate().map_err(upstream)?;
        let server = self.client.homeserver();
        let versions = self.client.supported_versions().await.map_err(upstream)?;
        let authenticated =
            authenticated_media::get_content::v1::Request::PATH_BUILDER.is_supported(&versions);
        let token = self.client.access_token();
        let auth = token
            .as_deref()
            .map_or(SendAccessToken::None, SendAccessToken::IfRequired);
        let thumbnail_size = thumbnail_size.filter(|_| matches!(source, MediaSource::Plain(_)));
        #[allow(deprecated)]
        let request = match (authenticated, thumbnail_size) {
            (true, Some(size)) => {
                authenticated_media::get_content_thumbnail::v1::Request::from_uri(
                    uri,
                    size.into(),
                    size.into(),
                )
                .map_err(upstream)?
                .try_into_http_request::<Vec<u8>>(
                    server.as_str(),
                    auth,
                    Cow::Borrowed(&versions),
                )
            }
            (false, Some(size)) => {
                media::get_content_thumbnail::v3::Request::from_url(uri, size.into(), size.into())
                    .map_err(upstream)?
                    .try_into_http_request::<Vec<u8>>(
                        server.as_str(),
                        SendAccessToken::None,
                        Cow::Borrowed(&versions),
                    )
            }
            (true, None) => authenticated_media::get_content::v1::Request::from_uri(uri)
                .map_err(upstream)?
                .try_into_http_request::<Vec<u8>>(server.as_str(), auth, Cow::Borrowed(&versions)),
            (false, None) => media::get_content::v3::Request::from_url(uri)
                .map_err(upstream)?
                .try_into_http_request::<Vec<u8>>(
                    server.as_str(),
                    SendAccessToken::None,
                    Cow::Borrowed(&versions),
                ),
        }
        .map_err(upstream)?;
        Ok(json!({
            "url": request.uri().to_string(),
            "authorization": request.headers().get("authorization").and_then(|value| value.to_str().ok()),
        })
        .to_string())
    }

    pub fn decrypt_preview(source: &str, mut data: &[u8]) -> Result<Vec<u8>, JsError> {
        let MediaSource::Encrypted(file) = serde_json::from_str(source).map_err(upstream)? else {
            return Err(JsError::new("Expected encrypted media"));
        };
        let mut bytes = Vec::with_capacity(data.len());
        let mut reader = AttachmentDecryptor::new(&mut data, (*file).into()).map_err(upstream)?;
        reader.read_to_end(&mut bytes).map_err(upstream)?;
        Ok(bytes)
    }
}
