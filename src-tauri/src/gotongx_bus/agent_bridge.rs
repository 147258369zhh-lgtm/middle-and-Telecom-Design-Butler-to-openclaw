use serde_json::{json, Value};
use tokio::sync::oneshot;
use tokio::time::{timeout, Duration};
use super::server::ServerState;
use super::session::NodeStatus;

pub async fn call_agent_gateway(
    state: &ServerState,
    prompt: String,
    system_prompt: Option<String>,
    model: Option<String>,
) -> Result<String, String> {
    // 1. Find an online gateway node (OpenClaw)
    let mut target_instance = None;
    for entry in state.sessions.iter() {
        if entry.value().node_type == "gateway" && entry.value().status == NodeStatus::Online {
            target_instance = Some(entry.key().clone());
            break;
        }
    }

    let instance_id = target_instance.ok_or("No online Agent Gateway found on GO-TONGX Bus")?;
    
    // 2. Prepare the RPC call
    let request_id = uuid::Uuid::new_v4().to_string();
    let payload = json!({
        "jsonrpc": "2.0",
        "id": request_id.clone(),
        "method": "gotongx.gateway.chat",
        "params": {
            "prompt": prompt,
            "system_prompt": system_prompt,
            "model": model,
        }
    });

    // 3. Register the pending call
    let (tx, rx) = oneshot::channel();
    state.pending_calls.insert(request_id.clone(), tx);

    // 4. Dispatch to the node
    if let Some(session) = state.sessions.get(&instance_id) {
        if let Err(_) = session.tx.send(payload.to_string()).await {
            state.pending_calls.remove(&request_id);
            return Err("Failed to send message to gateway".into());
        }
    } else {
        state.pending_calls.remove(&request_id);
        return Err("Gateway session lost".into());
    }

    // 5. Wait for response with timeout
    match timeout(Duration::from_secs(45), rx).await {
        Ok(Ok(response)) => {
             // response is RpcResponse as Value
             if let Some(error) = response.get("error") {
                 return Err(format!("Gateway Error: {}", error));
             }
             let result = response.get("result")
                .and_then(|v| v.as_str())
                .ok_or("Invalid response format from gateway")?;
             Ok(result.to_string())
        },
        Ok(Err(_)) => Err("Gateay response channel closed".into()),
        Err(_) => {
            state.pending_calls.remove(&request_id);
            Err("Gateway response timeout (45s)".into())
        }
    }
}
