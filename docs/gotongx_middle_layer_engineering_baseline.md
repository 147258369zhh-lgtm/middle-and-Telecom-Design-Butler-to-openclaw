# GO-TONGX AI 协同中间层工程执行基线 (v1.0 Engineering Baseline)

> **核心说明**：此版本专向前端/后端系统框架开发服务。本版本不仅约定了数据层形态，还明确接驳了网络传输层的握手时序、权限探针和硬编码级别错误表。

## 1. 术语、版本与枚举字典 (Conventions & Enums)

### 1.1 全局节点状态字典 (Global Node Status Enum)
日志、拓扑与心跳巡检**必须**且仅能使用以下枚举：
- `registering`：节点已发起连接，正在执行握手与能力协商。
- `online`：节点健康并接受总线调度。
- `degraded`：节点降级或负载极高，可以拒绝资源密集型派发。
- `expired`：节点因心跳租约超期被强制下线挂起处理。
- `offline`：节点主动发送的离线信号，或已确认的安全终态。

---

## 2. 核心架构设计强制原则 (The 5 Mandatory Principles)

1. **人机双驱原则 (Human-Machine Dual-Drive)**：UI 与 AI 地位对等，前端交互行为必须具有投射向总线的领域全量广播能力。
2. **协议兼容优先原则**：严格基于 JSON-RPC 2.0，能力范式兼容 OpenAPI/MCP Schema。
3. **节点动态发现优先原则**：所有子软件采取长连接自上报网络拓扑资源争夺权，禁止固定配置。
4. **异步作业落盘原则**：系统须内挂轻量持久核心（如 SQLite）进行长时任务和审计追踪保存。
5. **资源两级抽象原则**：使用只读的虚拟资源 URI，屏蔽并封杀业务界面的裸绝对路径投递。

---

## 3. 底层通讯网络与边界权限防线 (Wire & Handshake Protocol)
此节点解决零信任环境下建立长连接与心跳机制的关键边界。

### 3.1 本地网关指令盾 (Local Security Token)
1. **令牌生发层**：总线中控引擎每次被系统拉起/启动时，**必须**于安全边界（如 `~/.gotongx/core_bus.key` 被操作系统赋予 600 锁级权限的文件）写入一段重组生命周期的随机 `bus_token`。
2. **阻断鉴权头**：所有以 WebSocket 或 http 端点尝试链接此中控的请求，**必须**携带形如 `Authorization: Bearer <bus_token>` 的握手特征码。否则总网关**必须**在升级握手时即刻返回 `HTTP 401 Unauthorized` 掐断 TCP 句柄。

### 3.2 发现与准入握手时序控制 (Registration Sequence FSM)
1. **T=0s (物理层连接成功)**：带正确 Auth 的通道连接被接纳，该节点逻辑记录诞生，状态为 `registering`。
2. **T+0s 至 T+3s (强制通牒期)**：该端点服务**必须**在 3 秒之内立刻提交 `method: "gotongx.system.register"` 核心方法向中控暴露自己的 `App Manifest` 物理清单表。
3. **T+3s 之后 (逾期处死)**：中控若未收到 Manifest 或者协议版本协商不符（非小版本向后兼容），**应当**无情发送携带标准排查错误并当场销毁句柄（Kick 逻辑）。
4. **注册完成 (Online)**：中控回复响应并返回 `session_id`。状态随之改写为 `online`，总线派发系统级播报。

### 3.3 业务全息心跳规约 (Holographic Heartbeat)
摒弃盲目的框架底层 Ping/Pong 互发。改由业务层探测：
- 节点须在下放 `lease_ttl_ms` 周期过半前，主动发送 `method: "gotongx.system.heartbeat"`。
- **强制健康载荷**：心跳包的 Params 必须暴露 `{ "active_tasks_count": n, "load_factor_percentage": x }`；一旦负载爆表，总线防灾中心将主动将该节点在网内降权为 `degraded` 级并抑制资源下放分发。

### 3.4 异常核心字典段分配表 (Standard Error Codes Master List)
继承并扩展 JSON-RPC 2.0 (`-32700` 至 `-32600`) 的报文错误。以下属于框架级保留异常号，硬编码级占用：
- **风控与鉴权层 (-32000 ~ -32099)**
  - `-32001`: 操作触发权限熔断网关截获 (Permission Denied by Policy)
  - `-32002`: Token 无效或过期、签名破坏 (Invalid Bus Token)
- **节点路由与发现层 (-32100 ~ -32199)**
  - `-32101`: 无法路由指向的执行节点实体 (Target Node Offline / Not Found)
  - `-32102`: 目标节点负载过大无法承载投递 (Node Degraded and Rejected)
- **任务与逻辑执行失败界 (-32200 ~ -32299)**
  - `-32201`: 动作执行超时失败或断连 (Action Task Enqueue/Exec Timeout)
  - `-32202`: 资源被锁定或篡改导致解析崩溃无法执行 (Resource Locked/Invalid)

---

## 4. 传输核心结构化声明 (Core Object Schemas)

### 4.1 App Manifest (节点状态申报结构)
```json
{
  "app_id": "gotongx.video_editor",
  "instance_id": "inst_x81h29",
  "instance_label": "项目 01 工程", 
  "node_type": "native_host", 
  "status": "online", 
  "protocol_version": "0.3",
  "sdk_version": "1.2.0",
  "lease_ttl_ms": 15000,
  "actions_version": "v1_checksum_8fx8"
}
```

### 4.2 Context (微观结构化上下文)
```json
{
  "workspace_ref": "gotongx://resource/proj_991",
  "document": {
    "ref": "gotongx://resource/doc_442",
    "name": "2024战略企划.md"
  },
  "mode": "editing",
  "selection": {
    "selection_type": "text_block",
    "selection_ref": "gotongx://resource/doc_442#L10",
    "summary": "要求缩减项目周期"
  },
  "contextual_actions": ["extract_summary"], 
  "active_tasks": ["task_991823"]
}
```

### 4.3 Action Schema (对中控能力暴露与审批锁)
```json
{
  "action_name": "export_timeline",
  "description": "以给定预设分辨率对时间线执行编码导出（该动作耗时极长，将进入异步挂列进行排队流转）。", 
  "input_schema": { "$ref": "#/.../Input" },
  "output_schema": { "$ref": "#/.../Output" },
  "risk_level": "medium", 
  "confirmation_mode": "user_required", 
  "supports_cancel": true, 
  "supports_stream": true, 
  "timeout_hint_ms": 600000 
}
```

### 4.4 RPC Request & Response 并行双轨终态
#### C.1 动作触发总览体 (Action Request)
```json
{
  "jsonrpc": "2.0",
  "id": "req-10293",
  "method": "gotongx.video_editor.export_timeline",
  "params": {
    "preset": "1080p_60fps",
    "track_id": "trk_1982"
  }
}
```

#### C.2 立即完结型答复 (Synchronous Response)
```json
{ "jsonrpc": "2.0", "id": "req-10293", "result": { "status": "completed", "filesize": 2048 } }
```

#### C.3 凭票流转挂起型答复 (Asynchronous Ticket Response)
```json
{ "jsonrpc": "2.0", "id": "req-10293", "result": { "accepted": true, "task_id": "task_8829" } }
```

### 4.5 Task Schema (严格禁欲任务溯源体系)
> **状态限制锁**：一旦落入枚举中的三种死态终极标记 `success`, `failed`, `canceled`，当前 `task_id` 生命终结进入只读。
```json
{
  "task_id": "task_8829",
  "action_name": "gotongx.video_editor.export_timeline", 
  "caller_id": "ext.openclaw.sys", 
  "status": "running", // Status 枚举集合 [ pending | running | paused | canceled | success | failed ]
  "phase": "encoding_video_stream",
  "progress": 45, 
  "error": null
}
```

### 4.6 Event Schema (事件通道约束流)
```json
{
  "event_id": "evt_099182", 
  "event_scope": "domain", 
  "event_type": "domain.task_progress", 
  "source_app": "gotongx.video_editor", 
  "timestamp": 1712160012, 
  "trace_id": "tr_9901_ax", 
  "payload": { "task_id": "task_8829", "progress": 46 } 
}
```

### 4.7 追查结构 (Log Audit & Transport Meta)
```json
{
  "trace_id": "tr_9901_ax",
  "caller_id": "system.user_1",
  "transport_meta": {
    "protocol": "ipc_pipe", 
    "node_identifier": "win32_local_hwnd"
  },
  "audit_level": "high_record" 
}
```

### 4.8 寻址边界规范 (Resource Model)
```json
{
  "resource_id": "res_video_1001",
  "uri": "gotongx://resource/res_video_1001",
  "mime_type": "video/mp4",
  "owner_app": "gotongx.video_editor"
}
```

---

## 5. 项目工程化试网改造分层 (Minimum Compliance Scopes)

- **Lv1 外围挂载化接入线**
  - 要求：完成带有 `Auth` 校验的 WebSocket 链路连接；确保心跳规约生效。
  - 兜底：无法构建全局拓扑则罢，但系统级别的生死线播报 `sys.node_offline`/`sys.task_completed` 系列**必须流转**返回。
- **Lv2 半原生业务级渗透线**
  - 要求：能够将当前图形窗口的内容焦点化为 JSON 吐出 (`Context`); 对于耗时编码提供反馈支持 (`supports_stream`); 同时提供应对拦截请求打回能力。
- **Lv3 终极引擎中枢线 (GO-TONGX 大管家本体)**
  - 要求：全原生响应开发并统辖底层 SQLite 时序数据库，对所有连入节点的 `registering` 进行裁决接驳控制；前端 UI 即服务，没有任何隔离逻辑池。
