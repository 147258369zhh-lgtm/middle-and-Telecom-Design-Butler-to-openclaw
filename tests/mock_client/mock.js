import WebSocket from 'ws';

const PORT = 9966;
const TOKEN = "dev_token_x99"; 
const WS_URL = `ws://127.0.0.1:${PORT}/v1/bus`;

function connectMock() {
    console.log(`[Mock Client] Attempting to hook Core Bus at ${WS_URL}...`);
    
    const ws = new WebSocket(WS_URL, {
        headers: { "Authorization": `Bearer ${TOKEN}` }
    });

    ws.on('open', () => {
    console.log("[Mock Client] Handshake TCP passed! Connected.");
    
    // Test the T+3s registration Manifest Send
    const manifest = {
        app_id: "mock_node.tester",
        instance_id: `inst_mock_${Date.now()}`,
        node_type: "native_host",
        status: "registering",
        lease_ttl_ms: 15000,
    };
    
    console.log("[Mock Client] Sending Registration Manifest JSON...");
    ws.send(JSON.stringify(manifest));

    // Phase 2B/5: Periodic heartbeat mimicking alive host
    setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
            console.log("[Mock Client] Sending heartbeat ping...");
            ws.send(JSON.stringify({ event_type: "sys.ping", timestamp: Date.now() }));
        }
    }, 10000);
});

ws.on('message', (data) => {
    console.log("[Mock Client] Overheard from Command Bus:", data.toString());
});

ws.on('close', (code, reason) => {
    console.log(`[Mock Client] Bus Closed Connection. Code: ${code}, Reason: ${reason}`);
    setTimeout(connectMock, 3000);
});

ws.on('error', (err) => {
    console.log("[Mock Client] Hook Failed:", err.message, "- Retrying in 3s...");
    setTimeout(connectMock, 3000);
});
}

connectMock();
