use axum::{
    extract::FromRequestParts,
    http::header,
    response::{IntoResponse, Response},
    http::StatusCode,
};
use std::sync::Arc;

pub struct AppConfig {
    pub bus_token: String,
    pub heartbeat_timeout_secs: u64,
}

pub struct ValidatedToken(pub String);

impl<S> FromRequestParts<S> for ValidatedToken
where
    S: Send + Sync,
    Arc<AppConfig>: axum::extract::FromRef<S>,
{
    type Rejection = Response;

    async fn from_request_parts(parts: &mut axum::http::request::Parts, state: &S) -> Result<Self, Self::Rejection> {
        let config: Arc<AppConfig> = axum::extract::FromRef::from_ref(state);

        let auth_header = parts.headers.get(header::AUTHORIZATION)
            .and_then(|val| val.to_str().ok())
            .filter(|val| val.starts_with("Bearer "))
            .map(|val| val.trim_start_matches("Bearer "));

        // Fallback for WebSockets: browsers pass token in Sec-WebSocket-Protocol
        let ws_protocol = parts.headers.get(header::SEC_WEBSOCKET_PROTOCOL)
            .and_then(|val| val.to_str().ok());

        let has_valid_bearer = auth_header.map(|t| t == config.bus_token).unwrap_or(false);
        let has_valid_ws = ws_protocol.map(|p| p.contains(&config.bus_token)).unwrap_or(false);

        if has_valid_bearer || has_valid_ws {
            Ok(ValidatedToken(config.bus_token.clone()))
        } else {
            Err((StatusCode::UNAUTHORIZED, "Invalid Bus Token").into_response())
        }
    }
}
