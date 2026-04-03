/**
 * GO-TONGX Middleware Client SDK
 * 
 * 架构铁律：此文件是一个纯净的 SDK 桥接插件。不包含特化的业务杂项。
 * 它的唯一职责是连接并向核心总线注册节点的声明周期。
 */
interface Manifest {
    app_id: string;
    instance_id: string;
    node_type: string;
    status: string;
    lease_ttl_ms: number;
    capabilities: string[];
}

export class GotongxClient {
    private url: string;
    private token: string;
    private manifest: Manifest;
    private ws: WebSocket | null = null;
    private reconnectTimer: any = null;
    private pingTimer: any = null;

    constructor(url: string, token: string, manifest: Manifest) {
        this.url = url;
        this.token = token;
        this.manifest = manifest;
    }

    public connect() {
        if (this.ws) return;

        try {
            console.log(`[GO-TONGX SDK] Connecting to ${this.url}`);
            this.ws = new WebSocket(this.url, ["bus-token", this.token]);

            this.ws.onopen = this.handleOpen.bind(this);
            this.ws.onmessage = this.handleMessage.bind(this);
            this.ws.onclose = this.handleClose.bind(this);
            this.ws.onerror = this.handleError.bind(this);
        } catch (e) {
            console.error("[GO-TONGX SDK] Failed to connect - running offline", e);
        }
    }

    private handleOpen() {
        console.log(`[GO-TONGX SDK] Connected! Registering manifest...`);
        // Send initial Registration
        this.ws?.send(JSON.stringify(this.manifest));

        // Start ping heartbeat (T-1 to ensure safety against ttl)
        const pingInterval = Math.max(2000, this.manifest.lease_ttl_ms - 2000);
        this.pingTimer = setInterval(() => {
            this.ws?.send(JSON.stringify({
                event_type: 'sys.ping',
                instance_id: this.manifest.instance_id,
                timestamp: Date.now()
            }));
        }, pingInterval);
    }

    private handleMessage(ev: MessageEvent) {
        // Drop network events if needed. The GUI mostly listens via Tauri events.
        console.debug("[GO-TONGX SDK] RAW RECV:", ev.data);
    }

    private handleClose(ev: CloseEvent) {
        console.warn(`[GO-TONGX SDK] Disconnected (Code: ${ev.code}). Reconnecting in 3s...`);
        this.cleanup();
        this.reconnectTimer = setTimeout(() => this.connect(), 3000);
    }

    private handleError(ev: Event) {
        // Native WS errors do not have much detail, handled by close
        console.error("[GO-TONGX SDK] Network error occurred.");
    }

    private cleanup() {
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = null;
        this.ws = null;
    }
}

// Singleton for easy access in React
let globalClient: GotongxClient | null = null;

export function startGotongxBridge(url: string, token: string, app_id: string, instance_id: string) {
    if (globalClient) return;
    
    globalClient = new GotongxClient(url, token, {
        app_id,
        instance_id,
        node_type: 'ui_client',
        status: 'online',
        lease_ttl_ms: 10000,
        capabilities: ["display", "user_input"]
    });
    
    globalClient.connect();
}
