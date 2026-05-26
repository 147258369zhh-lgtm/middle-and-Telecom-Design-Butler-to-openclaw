use serde::{Deserialize, Serialize};
use serde_json::Value;
use super::session::SessionMap;
use tauri::{Emitter, Manager};

#[derive(Debug, Serialize, Deserialize)]
pub struct RpcRequest {
    pub jsonrpc: String,
    pub id: Value,
    pub method: String,
    pub params: Option<Value>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct RpcResponse {
    pub jsonrpc: String,
    pub id: Value,
    pub result: Option<Value>,
    pub error: Option<Value>,
}

pub async fn dispatch_incoming_message(
    msg: &str, 
    state: &super::server::ServerState,
    sender_instance_id: &str,
) -> Result<(), String> {
    let _session_map = &state.sessions;
    let db = &state.db;
    let app_handle = &state.app_handle;
    let pending_calls = &state.pending_calls;
    // --- Telemetry & Audit Logging (Phase 2) ---
    let log_msg = msg.to_string();
    let db_clone = db.clone();
    
    // Extract metadata for logging
    let (event_type, source_app, trace_id) = if let Ok(json) = serde_json::from_str::<Value>(msg) {
        (
            json["event_type"].as_str().unwrap_or("rpc.request").to_string(),
            json["source_app"].as_str().or(json["caller_id"].as_str()).unwrap_or("unknown").to_string(),
            json["trace_id"].as_str().unwrap_or(&uuid::Uuid::new_v4().to_string()).to_string(),
        )
    } else {
        ("unknown".into(), "unknown".into(), uuid::Uuid::new_v4().to_string())
    };

    tokio::spawn(async move {
        let _ = sqlx::query(
            "INSERT INTO trace_audit_logs (trace_id, event_type, source_app, payload) VALUES (?, ?, ?, ?)"
        )
        .bind(trace_id)
        .bind(event_type)
        .bind(source_app)
        .bind(log_msg)
        .execute(&db_clone.0)
        .await;
    });

    // Phase 2B Event Subsystem detection
    if let Ok(event) = serde_json::from_str::<super::events::EventEnvelope>(msg) {
        println!("🚀 P2B-ROUTED Event [{}]: {:?}", event.source_app, event.event);
        // Map GotongxEvent to frontend event names
        let event_name = match &event.event {
            super::events::GotongxEvent::SysTaskCompleted(_) => "sys.task_completed",
            super::events::GotongxEvent::SysTaskFailed(_) => "sys.task_failed",
            super::events::GotongxEvent::SysNodeOffline(_) => "sys.node_offline",
            super::events::GotongxEvent::DomainTaskProgress(_) => "domain.task_progress",
        };
        let _ = app_handle.emit(event_name, &event.event);
        return Ok(());
    }

    // Ping / Heartbeat check (Update lease status)
    if let Ok(json) = serde_json::from_str::<Value>(msg) {
        let is_heartbeat = json["method"].as_str() == Some("gotongx.system.heartbeat") 
                        || json["event_type"].as_str() == Some("sys.ping");
        
        if is_heartbeat {
             if let Some(instance_id) = json["params"]["instance_id"].as_str().or(json["instance_id"].as_str()) {
                 let db_h = db.clone();
                 let inst = instance_id.to_string();
                 tokio::spawn(async move {
                     let _ = sqlx::query("UPDATE node_leases SET last_ping_at = CURRENT_TIMESTAMP WHERE instance_id = ?")
                        .bind(inst)
                        .execute(&db_h.0)
                        .await;
                 });
             }
             return Ok(());
        }
    }

    if let Ok(resp) = serde_json::from_str::<RpcResponse>(msg) {
        if let Some(id_str) = resp.id.as_str() {
            if let Some((_, tx)) = pending_calls.remove(id_str) {
                let _ = tx.send(serde_json::to_value(resp).unwrap_or(Value::Null));
                return Ok(());
            }
        } else if let Some(id_num) = resp.id.as_i64() {
             if let Some((_, tx)) = pending_calls.remove(&id_num.to_string()) {
                let _ = tx.send(serde_json::to_value(resp).unwrap_or(Value::Null));
                return Ok(());
            }
        }
    }

    if let Ok(req) = serde_json::from_str::<RpcRequest>(msg) {
        println!("📨 P2B-ROUTED RPC Request {}: {}", req.id, req.method);
        
        // --- INTERNAL METHODS (Phase 6) ---
        if req.method == "bus.get_snapshot" {
            let projects = sqlx::query_as::<_, crate::models::Project>("SELECT * FROM projects ORDER BY created_at DESC")
                .fetch_all(&*(state.app_handle.state::<crate::db::DbPool>()))
                .await
                .unwrap_or_default();
            
            let res = serde_json::json!({
                "jsonrpc": "2.0",
                "id": req.id,
                "result": {
                    "projects": projects,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }
            });

            if let Some(session) = _session_map.get(sender_instance_id) {
                let _ = session.tx.send(res.to_string()).await;
                println!("📸 SNAPSHOT-SENT: {} -> {}", req.id, sender_instance_id);
            }
            return Ok(());
        }

        // --- Core Forwarding Logic (Phase 2) ---
        // Expected format: gotongx.{app_id}.{method}
        let parts: Vec<&str> = req.method.split('.').collect();
        if parts.len() >= 3 && parts[0] == "gotongx" {
            let target_app_id = format!("{}.{}", parts[0], parts[1]);
            
            // Find a suitable node for this app_id
            let mut target_instance = None;
            for entry in _session_map.iter() {
                if entry.value().app_id == target_app_id && entry.value().status == super::session::NodeStatus::Online {
                    target_instance = Some(entry.key().clone());
                    break;
                }
            }

            if let Some(inst_id) = target_instance {
                if let Some(session) = _session_map.get(&inst_id) {
                    let _ = session.tx.send(msg.to_string()).await;
                    println!("🎯 ROUTED: {} -> {}", req.id, inst_id);
                    return Ok(());
                }
            } else {
                println!("⚠️ ROUTE-FAIL: No online provider for {}", target_app_id);
            }
        }
        
        return Ok(());
    }

    Err("Unknown protocol frame dropped".into())
}
