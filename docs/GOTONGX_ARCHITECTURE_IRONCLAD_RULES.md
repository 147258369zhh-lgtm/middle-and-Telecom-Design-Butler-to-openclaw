# GO-TONGX Architecture Ironclad Rules (架构铁律)

本文件永久记录 GO-TONGX 系统开发的最高架构原则。在后续任何版本的迭代、功能开发或对接中，必须无条件遵守以下铁律：

## 铁律一：极致解耦与云端化就绪理念 (Absolute Decoupling & Cloud-Readiness)
**GO-TONGX 中间层（核心总线）是一个完全独立的系统。**
- 它**绝对不是**项目管理软件的附属模块，也**绝对不是** OpenClaw 的衍生服务。
- 它未来必须能作为一个独立的容器/实例部署到云端服务器。
- **数据隔离**：总线不得与本地业务应用（如 Tauri 项目管理软件）共享数据库实例（如共用 `project_manager.db`）。总线必须拥有独立的内存状态、专有 SQLite 缓存文件或独立的 Redis 存储。

## 铁律二：客户端无侵入接入原则 (Non-Intrusive Client SDK Integration)
所有的业务软件（不论是项目管理 UI、OpenClaw 大模型网关、还是 CLIP JIANJI 剪辑软件），对总线而言都只是平级的 **Node（节点/乘客）**。
- **SDK 化**：为外部软件接入总线时，必须采用独立的 SDK 或极轻量级的 Adapter 桥接文件套件接入（例如 `gotongx-client-sdk.ts`）。
- **零业务污染**：接入代码严禁修改客户端软件原有的核心业务逻辑、内部状态流或 UI 组件。注入点只允许出现在程序的生命周期边缘（如入口文件、网关启动末尾），且必须具备静默失败能力（即：即使无法连接到总线，软件本身的既有功能也必须 100% 正常运行）。

## 铁律三：标准网络契约交互 (Standardized Network Contracts)
中枢与节点间的对话**仅限网络层面上（基于 JSON-RPC 和 WebSocket）的标准协议交互**。
- 严禁通过进程内函数调用、共享内存或直接修改文件系统来实现跨软件协作。
- 所有的数据传递都需遵循 `App Manifest` 报到、标准事件分发和标准任务调用的通信流。
