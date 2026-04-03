use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SysTaskCompletedPayload {
    pub task_id: String,
    pub result: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SysTaskFailedPayload {
    pub task_id: String,
    pub code: i32,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SysNodeOfflinePayload {
    pub instance_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DomainTaskProgressPayload {
    pub task_id: String,
    pub progress: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "event_type")]
pub enum GotongxEvent {
    #[serde(rename = "sys.task_completed")]
    SysTaskCompleted(SysTaskCompletedPayload),
    
    #[serde(rename = "sys.task_failed")]
    SysTaskFailed(SysTaskFailedPayload),
    
    #[serde(rename = "sys.node_offline")]
    SysNodeOffline(SysNodeOfflinePayload),
    
    #[serde(rename = "domain.task_progress")]
    DomainTaskProgress(DomainTaskProgressPayload),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EventEnvelope {
    pub event_id: String,
    pub event_scope: String,
    #[serde(flatten)]
    pub event: GotongxEvent,
    pub source_app: String,
    pub timestamp: u64,
}
