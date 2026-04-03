use tauri::State;
use serde_json::Value;
use super::server::ServerState;
use crate::gotongx_bus::db::BusDb;
use serde::Serialize;
use sqlx::FromRow;

#[derive(Serialize, FromRow)]
pub struct TraceAuditLog {
    trace_id: String,
    event_type: String,
    source_app: String,
    payload: Option<String>,
    created_at: Option<String>,
}

#[derive(Serialize, FromRow)]
pub struct GotongxTaskRow {
    task_id: String,
    action_name: String,
    caller_id: String,
    target_node: String,
    status: String,
    params: Option<String>,
    result: Option<String>,
    created_at: Option<String>,
    updated_at: Option<String>,
}

#[tauri::command]
pub async fn bus_get_nodes(state: State<'_, ServerState>) -> Result<Value, String> {
    let mut nodes = Vec::new();
    for entry in state.sessions.iter() {
        nodes.push(serde_json::json!({
            "instance_id": entry.key(),
            "app_id": entry.value().app_id,
            "node_type": entry.value().node_type,
            "status": entry.value().status,
        }));
    }
    Ok(serde_json::to_value(nodes).unwrap())
}

#[tauri::command]
pub async fn bus_get_logs(pool: State<'_, BusDb>) -> Result<Value, String> {
    let logs: Vec<TraceAuditLog> = sqlx::query_as::<_, TraceAuditLog>(
        "SELECT * FROM trace_audit_logs ORDER BY created_at DESC LIMIT 50"
    )
    .fetch_all(&pool.inner().0)
    .await
    .map_err(|e| e.to_string())?;
    
    Ok(serde_json::to_value(logs).unwrap())
}

#[tauri::command]
pub async fn bus_get_tasks(pool: State<'_, BusDb>) -> Result<Value, String> {
    let tasks: Vec<GotongxTaskRow> = sqlx::query_as::<_, GotongxTaskRow>(
        "SELECT * FROM tasks ORDER BY updated_at DESC LIMIT 20"
    )
    .fetch_all(&pool.inner().0)
    .await
    .map_err(|e| e.to_string())?;
    
    Ok(serde_json::to_value(tasks).unwrap())
}
