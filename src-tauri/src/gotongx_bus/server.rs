use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        State,
    },
    response::IntoResponse,
    routing::get,
    Router,
};
use futures::{sink::SinkExt, stream::StreamExt};
use std::sync::Arc;
use tokio::sync::{mpsc, oneshot};
use tokio::time::{timeout, Duration};
use tauri::{Manager, Emitter};
use dashmap::DashMap;

use super::auth::{AppConfig, ValidatedToken};
use super::session::{create_session_map, AppManifest, NodeStatus, Session, SessionMap};

#[derive(Clone)]
pub struct ServerState {
    pub config: Arc<AppConfig>,
    pub sessions: SessionMap,
    pub pending_calls: Arc<DashMap<String, oneshot::Sender<Value>>>,
    pub db: crate::gotongx_bus::db::BusDb,
    pub app_handle: tauri::AppHandle,
}

use serde_json::Value;

impl ServerState {
    /// Broadcast a raw string message to all connected sessions
    pub fn broadcast(&self, message: String) {
        for entry in self.sessions.iter() {
            let tx = entry.value().tx.clone();
            let msg = message.clone();
            tokio::spawn(async move {
                let _ = tx.send(msg).await;
            });
        }
    }

    /// Broadcast a structured event to all connected sessions
    pub fn broadcast_event(&self, event_type: &str, data: Value) {
        let event = serde_json::json!({
            "type": "event",
            "event": event_type,
            "data": data,
            "timestamp": chrono::Utc::now().to_rfc3339(),
        });
        // println!("📣 BUS BROADCAST: [{}]: {}", event_type, event);
        self.broadcast(event.to_string());
    }
}

impl axum::extract::FromRef<ServerState> for Arc<AppConfig> {
    fn from_ref(state: &ServerState) -> Self {
        state.config.clone()
    }
}

pub async fn run_bus_server(port: u16, bus_token: String, app_handle: tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let db = crate::gotongx_bus::db::init_bus_db(&app_handle).await?;

    let state = ServerState {
        config: Arc::new(AppConfig { 
            bus_token,
            heartbeat_timeout_secs: 3, 
        }),
        sessions: create_session_map(),
        pending_calls: Arc::new(DashMap::new()),
        db: db.clone(),
        app_handle: app_handle.clone(),
    };

    app_handle.manage(db);
    app_handle.manage(state.clone());

    let app = Router::new()
        .route("/v1/bus", get(ws_handler))
        .with_state(state.clone());

    let listener = tokio::net::TcpListener::bind(format!("127.0.0.1:{}", port)).await.expect("Failed to bind port");
    println!("GO-TONGX Central Core Bus listening on ws://127.0.0.1:{}/v1/bus", port);
    println!("Awaiting nodes with T+3s eviction enforcement...");
    axum::serve(listener, app).await.unwrap();

    Ok(())
}

async fn ws_handler(
    ws: WebSocketUpgrade,
    ValidatedToken(token): ValidatedToken,
    State(state): State<ServerState>,
) -> impl IntoResponse {
    ws.protocols(vec!["bus-token".to_string(), token]).on_upgrade(move |socket| handle_socket(socket, state))
}

async fn handle_socket(mut socket: WebSocket, state: ServerState) {
    let handshake_duration = Duration::from_secs(state.config.heartbeat_timeout_secs);
    
    // T+3s deadline for initial registration manifest
    let manifest_msg = match timeout(handshake_duration, socket.next()).await {
        Ok(Some(Ok(Message::Text(text)))) => text,
        _ => {
            println!("🔒 SECURITY: Connection rejected. Handshake timeout (3s) or invalid frame.");
            let _ = socket.close().await;
            return;
        }
    };

    let manifest: AppManifest = match serde_json::from_str(&manifest_msg) {
        Ok(m) => m,
        Err(e) => {
            println!("❌ REJECTED: Manifest JSON parse failed: {}", e);
            let _ = socket.close().await;
            return;
        }
    };

    let instance_id = manifest.instance_id.clone();
    let (tx, mut rx) = mpsc::channel(32);

    state.sessions.insert(instance_id.clone(), Session {
        app_id: manifest.app_id.clone(),
        instance_id: instance_id.clone(),
        node_type: manifest.node_type.clone(),
        status: NodeStatus::Online,
        tx,
    });

    // --- Persistence: Log Node Registration ---
    let db_clone = state.db.clone();
    let instance_id_db = instance_id.clone();
    let node_type_db = manifest.node_type.clone();
    let lease_ttl_db = manifest.lease_ttl_ms;
    
    tokio::spawn(async move {
        let _ = sqlx::query(
            "INSERT OR REPLACE INTO node_leases (instance_id, node_type, status, lease_ttl_ms, last_ping_at) 
             VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)"
        )
        .bind(instance_id_db)
        .bind(node_type_db)
        .bind("online")
        .bind(lease_ttl_db as i64)
        .execute(&db_clone.0)
        .await;
    });

    // --- Notify Frontend (Phase 3) ---
    let _ = state.app_handle.emit("sys.node_online", serde_json::json!({
        "instance_id": instance_id.clone(),
        "app_id": manifest.app_id,
        "node_type": manifest.node_type.clone(),
    }));

    println!("✅ REGISTERED: Node online -> {} ({})", instance_id, manifest.node_type);

    let (mut sender, mut receiver) = socket.split();

    let mut send_task = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if sender.send(Message::Text(msg.into())).await.is_err() {
                break;
            }
        }
    });

    let state_clone = state.sessions.clone();
    let instance_clone = instance_id.clone();
    let lease_ms = manifest.lease_ttl_ms;
    let app_handle_clone = state.app_handle.clone();
    let state_value = state.clone();
    
    let mut recv_task = tokio::spawn(async move {
        let lease_duration = Duration::from_millis(lease_ms);
        loop {
            match timeout(lease_duration, receiver.next()).await {
                Ok(Some(Ok(Message::Text(text)))) => {
                    // println!("📩 RECV [{}]: {}", instance_clone, text);
                    if let Err(e) = super::router::dispatch_incoming_message(&text, &state_value, &instance_clone).await {
                        println!("⚠️ Route Drop: {}", e);
                    }
                },
                Ok(Some(Ok(Message::Close(_)))) | Ok(None) => {
                    println!("🔌 OFFLINE: Node {} disconnected cleanly.", instance_clone);
                    let db_offline = state.db.clone();
                    let inst = instance_clone.clone();
                    let app_h = app_handle_clone.clone();
                    tokio::spawn(async move {
                        let _ = sqlx::query("UPDATE node_leases SET status = 'offline' WHERE instance_id = ?")
                           .bind(inst.clone())
                           .execute(&db_offline.0)
                           .await;
                        let _ = app_h.emit("sys.node_offline", serde_json::json!({ "instance_id": inst }));
                    });
                    break;
                },
                Ok(_) => {}, // Ignore binary or ping
                Err(_) => {
                    println!("☠️ EXPIRED: Node {} failed heartbeat ttl {}ms! Evicting.", instance_clone, lease_ms);
                    let db_expired = state.db.clone();
                    let inst = instance_clone.clone();
                    let app_h = app_handle_clone.clone();
                    tokio::spawn(async move {
                        let _ = sqlx::query("UPDATE node_leases SET status = 'expired' WHERE instance_id = ?")
                           .bind(inst.clone())
                           .execute(&db_expired.0)
                           .await;
                        let _ = app_h.emit("sys.node_offline", serde_json::json!({ "instance_id": inst, "expired": true }));
                    });
                    break;
                }
            }
        }
    });

    tokio::select! {
        _ = (&mut send_task) => recv_task.abort(),
        _ = (&mut recv_task) => send_task.abort(),
    };

    println!("♻️ CLEANUP: Erasing session for {}", instance_id);
    state.sessions.remove(&instance_id);
}
