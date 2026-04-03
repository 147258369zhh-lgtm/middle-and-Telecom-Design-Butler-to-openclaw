use dashmap::DashMap;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tokio::sync::mpsc;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum NodeStatus {
    #[serde(rename = "registering")]
    Registering,
    #[serde(rename = "online")]
    Online,
    #[serde(rename = "degraded")]
    Degraded,
    #[serde(rename = "expired")]
    Expired,
    #[serde(rename = "offline")]
    Offline,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppManifest {
    pub app_id: String,
    pub instance_id: String,
    pub node_type: String,
    pub status: NodeStatus,
    pub lease_ttl_ms: u64,
}

pub struct Session {
    pub app_id: String,
    pub instance_id: String,
    pub node_type: String,
    pub status: NodeStatus,
    pub tx: mpsc::Sender<String>,
}

pub type SessionMap = Arc<DashMap<String, Session>>;

pub fn create_session_map() -> SessionMap {
    Arc::new(DashMap::new())
}
