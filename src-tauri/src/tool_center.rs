use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::State;

use crate::db::DbPool;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ToolCenterInfo {
    pub name: String,
    pub label: String,
    pub category: String,
    pub description: String,
    pub source: String,
    pub risk: String,
    pub status: String,
    pub input_schema: Value,
    pub output_schema: Value,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ToolCallRequest {
    pub tool_name: String,
    pub arguments: Value,
    pub caller: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ToolCallResult {
    pub ok: bool,
    pub tool_name: String,
    pub summary: String,
    pub data: Value,
    pub warnings: Vec<String>,
    pub error: Option<String>,
}

fn builtin_tools() -> Vec<ToolCenterInfo> {
    vec![
        tool("file_read", "读取文件", "文件", "读取文本类文件内容，作为 AI 理解资料的入口。", "built-in", "low", "ready", json!({"path":"string"}), json!({"content":"string","size":"number","lines":"number"})),
        tool("file_write", "写入文件", "文件", "写入或覆盖文件内容，生成成果文件或中间文件。", "built-in", "medium", "ready", json!({"path":"string","content":"string"}), json!({"path":"string","bytes_written":"number"})),
        tool("file_create", "创建文件", "文件", "创建新文件，避免覆盖已有文件。", "built-in", "medium", "ready", json!({"path":"string","content":"string?"}), json!({"path":"string","created":"boolean"})),
        tool("file_delete", "删除文件", "文件", "删除指定文件，属于高风险操作，后续应加入二次确认。", "built-in", "high", "ready", json!({"path":"string"}), json!({"deleted":"boolean"})),
        tool("file_move", "移动/重命名", "文件", "移动文件或重命名文件。", "built-in", "medium", "ready", json!({"from":"string","to":"string"}), json!({"from":"string","to":"string"})),
        tool("file_list", "列出目录", "文件", "列出目录下文件，用于资料发现和项目扫描。", "built-in", "low", "ready", json!({"path":"string","recursive":"boolean?"}), json!({"items":"array"})),
        tool("file_search", "搜索文件内容", "文件", "按关键词在目录中搜索文件名或文本内容，类似 Grep/Glob 能力。", "built-in", "low", "ready", json!({"path":"string","query":"string","pattern":"string?"}), json!({"matches":"array"})),
        tool("file_compress", "压缩文件", "文件", "把多个文件或目录压缩为归档包，用于交付和备份。", "built-in", "medium", "ready", json!({"sources":"array|string","output_path":"string"}), json!({"path":"string"})),
        tool("file_hash", "文件指纹", "文件", "计算文件哈希，用于变更检测、去重和审计。", "built-in", "low", "ready", json!({"path":"string","algorithm":"string?"}), json!({"hash":"string"})),
        tool("excel_read", "读取 Excel", "Office", "读取 Excel 表格内容，支持预算、清单、台账等资料。", "built-in", "low", "ready", json!({"path":"string","sheet":"string?","max_rows":"number?"}), json!({"rows":"array|string"})),
        tool("excel_write", "写入 Excel", "Office", "按表头和行数据生成 Excel。", "built-in", "medium", "ready", json!({"output_path":"string","headers":"string|array","rows":"string|array"}), json!({"path":"string"})),
        tool("excel_update_rows", "更新 Excel 行", "Office", "按匹配列更新 Excel 行，适合预算修正和台账维护。", "built-in", "medium", "ready", json!({"path":"string","match_column":"string","match_value":"string","update_column":"string","new_value":"string"}), json!({"updated":"number"})),
        tool("word_read", "读取 Word", "Office", "读取 Word 正文，用于设计说明、投标文件、模板识别。", "built-in", "low", "ready", json!({"path":"string"}), json!({"text":"string"})),
        tool("word_write", "写入 Word", "Office", "生成 Word 文档。", "built-in", "medium", "ready", json!({"output_path":"string","content":"string"}), json!({"path":"string"})),
        tool("word_fill_template", "填充 Word 模板", "模板", "替换 Word 模板占位符，生成说明、报告等成果。", "built-in", "medium", "ready", json!({"template_path":"string","output_path":"string","data":"object"}), json!({"path":"string"})),
        tool("ppt_read", "读取 PPT", "Office", "读取 PPT 文本内容，用于汇报材料理解。", "built-in", "low", "ready", json!({"path":"string"}), json!({"slides":"array","text":"string"})),
        tool("ppt_create", "生成 PPT", "Office", "根据结构化大纲生成 PPT，当前仅有占位返回，后续接入模板引擎。", "built-in", "medium", "concept", json!({"output_path":"string","slides":"array","template_path":"string?"}), json!({"path":"string"})),
        tool("pdf_read", "读取 PDF", "Office", "读取 PDF 文本，复杂扫描件和图纸需要 OCR/图纸解析增强。", "built-in", "low", "partial", json!({"path":"string"}), json!({"text":"string"})),
        tool("pdf_generate", "生成 PDF", "Office", "从文档或模板导出 PDF，当前需补模板/渲染引擎。", "built-in", "medium", "concept", json!({"input_path":"string","output_path":"string"}), json!({"path":"string"})),
        tool("doc_convert", "文档转换", "Office", "在 Word/Excel/PDF/文本之间做格式转换，当前为基础能力。", "built-in", "medium", "partial", json!({"input_path":"string","output_path":"string","format":"string"}), json!({"path":"string","status":"string"})),
        tool("budget_extract_materials", "预算-提取工程量", "预算", "从 Excel 材料清单提取名称、规格、单位、数量、单价和来源行。", "business", "medium", "partial", json!({"path":"string","sheet":"string?","max_rows":"number?"}), json!({"items":"array","warnings":"array"})),
        tool("budget_fill_template", "预算-套模板", "预算", "根据结构化预算明细生成预算草稿 Excel。", "business", "medium", "partial", json!({"output_path":"string","items":"array"}), json!({"artifact":"string","rows":"number"})),
        tool("budget_validate", "预算-校验", "预算", "检查预算明细缺名称、缺数量、缺单价等基础问题。", "business", "low", "partial", json!({"items":"array","path":"string?"}), json!({"issues":"array","ok":"boolean"})),
        tool("browser_open", "打开网页", "浏览器", "打开指定 URL，作为浏览器自动化入口。", "built-in", "medium", "ready", json!({"url":"string"}), json!({"opened":"boolean"})),
        tool("browser_extract", "网页提取", "浏览器", "抓取网页标题、正文或链接，用于查资料和网页资料归档。", "built-in", "low", "ready", json!({"url":"string","selector":"string?"}), json!({"title":"string","text":"string","links":"array"})),
        tool("browser_fill", "浏览器填表", "浏览器", "填网页表单，建议后续接 Playwright/MCP 并加入权限确认。", "mcp", "medium", "partial", json!({"selector":"string","value":"string"}), json!({"status":"string"})),
        tool("browser_click", "浏览器点击", "浏览器", "点击网页元素，适合自动化办理流程。", "mcp", "medium", "partial", json!({"selector":"string"}), json!({"status":"string"})),
        tool("browser_scroll", "浏览器滚动", "浏览器", "滚动页面并加载更多内容。", "mcp", "low", "partial", json!({"direction":"string","amount":"number?"}), json!({"status":"string"})),
        tool("browser_navigate", "浏览器跳转", "浏览器", "在浏览器自动化会话中跳转页面。", "mcp", "medium", "partial", json!({"url":"string"}), json!({"status":"string"})),
        tool("browser_script", "网页脚本", "浏览器", "执行脚本抽取或处理网页内容，高风险，后续需沙箱化。", "built-in", "high", "partial", json!({"script":"string"}), json!({"stdout":"string","stderr":"string"})),
        tool("http_request", "HTTP 请求", "网络", "调用 HTTP API，适合外部系统集成。", "built-in", "medium", "ready", json!({"url":"string","method":"string?","headers":"object?","body":"any?"}), json!({"status":"number","body":"string"})),
        tool("api_call", "API 调用", "网络", "HTTP 请求的业务别名。", "built-in", "medium", "ready", json!({"url":"string","method":"string?","headers":"object?","body":"any?"}), json!({"status":"number","body":"string"})),
        tool("download_file", "下载文件", "网络", "从 URL 下载文件到本地。", "built-in", "medium", "ready", json!({"url":"string","output_path":"string"}), json!({"path":"string","bytes":"number"})),
        tool("upload_file", "上传文件", "网络", "上传文件到指定服务，当前需要补目标服务配置。", "built-in", "medium", "partial", json!({"path":"string","url":"string","headers":"object?"}), json!({"status":"string"})),
        tool("ai_chat", "AI 对话", "AI/RAG", "把内容交给模型推理，适合 Skill/工作台编排。", "business", "low", "partial", json!({"prompt":"string","context":"string?"}), json!({"answer":"string"})),
        tool("ai_summary", "AI 摘要", "AI/RAG", "对文件、网页、项目资料做摘要。", "business", "low", "partial", json!({"content":"string","style":"string?"}), json!({"summary":"string"})),
        tool("ai_translate", "AI 翻译", "AI/RAG", "中英互译或专业术语翻译。", "business", "low", "partial", json!({"content":"string","target_language":"string"}), json!({"text":"string"})),
        tool("ai_classify", "AI 分类", "AI/RAG", "对资料、需求、问题做分类。", "business", "low", "partial", json!({"content":"string","labels":"array"}), json!({"label":"string","confidence":"number"})),
        tool("rag_query", "知识库检索", "AI/RAG", "从本地索引检索相关资料片段。", "business", "low", "partial", json!({"query":"string","top_k":"number?"}), json!({"results":"array"})),
        tool("mcp_list_tools", "列出 MCP 工具", "MCP", "发现外部 MCP Server 暴露的工具。", "mcp", "low", "partial", json!({"server":"string?"}), json!({"tools":"array"})),
        tool("mcp_call_tool", "调用 MCP 工具", "MCP", "调用外部 MCP Server 工具。", "mcp", "medium", "partial", json!({"server":"string","tool":"string","arguments":"object"}), json!({"result":"any"})),
        tool("automation_list", "自动化列表", "MCP", "列出可运行的自动化任务。", "plugin", "low", "partial", json!({}), json!({"items":"array"})),
        tool("automation_run", "运行自动化", "MCP", "运行指定自动化任务。", "plugin", "medium", "partial", json!({"id":"string","arguments":"object?"}), json!({"result":"any"})),
        tool("json_parse", "JSON 解析", "数据", "解析、格式化或校验 JSON。", "built-in", "low", "ready", json!({"content":"string|object"}), json!({"data":"object"})),
        tool("csv_process", "CSV 处理", "数据", "读取、筛选或转换 CSV 数据。", "built-in", "low", "ready", json!({"path":"string?","content":"string?","delimiter":"string?"}), json!({"rows":"array"})),
        tool("data_stats", "数据统计", "数据", "对数字列做计数、合计、均值等基础统计。", "built-in", "low", "ready", json!({"data":"array","field":"string?"}), json!({"stats":"object"})),
        tool("sql_query", "SQL 查询", "数据", "查询本地数据库，后续需要权限和只读保护。", "business", "high", "partial", json!({"sql":"string","params":"array?"}), json!({"rows":"array"})),
        tool("data_chart", "图表生成", "数据", "根据数据生成图表，当前应由前端渲染。", "business", "low", "concept", json!({"data":"array","type":"string"}), json!({"chart":"object"})),
        tool("shell_run", "运行命令", "系统", "执行本机命令，能力强但风险高，应加入权限边界和审计。", "built-in", "high", "ready", json!({"command":"string","cwd":"string?"}), json!({"stdout":"string","stderr":"string","status":"number"})),
        tool("clipboard_read", "读剪贴板", "系统", "读取剪贴板文本。", "built-in", "low", "ready", json!({}), json!({"content":"string"})),
        tool("clipboard_write", "写剪贴板", "系统", "写入剪贴板文本。", "built-in", "low", "ready", json!({"content":"string"}), json!({"ok":"boolean"})),
        tool("env_info", "环境信息", "系统", "读取系统、路径、运行环境信息，用于诊断。", "built-in", "low", "ready", json!({}), json!({"os":"string","cwd":"string"})),
        tool("send_email", "发送邮件", "通信", "发送邮件，当前依赖本地或外部邮件配置。", "built-in", "medium", "partial", json!({"to":"string","subject":"string","body":"string","attachments":"array?"}), json!({"status":"string"})),
        tool("send_notification", "发送通知", "通信", "发系统通知或应用内通知。", "built-in", "low", "ready", json!({"title":"string","body":"string"}), json!({"ok":"boolean"})),
        tool("image_process", "图片处理", "多媒体", "图片裁剪、压缩、格式转换，当前需补图像库实现。", "built-in", "medium", "concept", json!({"path":"string","operation":"string","output_path":"string"}), json!({"path":"string"})),
        tool("ocr_recognize", "OCR 识别", "多媒体", "识别扫描件、截图、图纸文字，后续接 Tesseract 或云 OCR。", "built-in", "low", "partial", json!({"path":"string","language":"string?"}), json!({"text":"string"})),
        tool("tts_speak", "语音播报", "多媒体", "将文本转为语音播报。", "built-in", "low", "ready", json!({"text":"string","voice":"string?"}), json!({"status":"string"})),
        tool("qrcode_generate", "二维码生成", "多媒体", "生成二维码图片，当前需补 qrcode 实现。", "built-in", "low", "concept", json!({"text":"string","output_path":"string"}), json!({"path":"string"})),
        tool("delay_wait", "等待", "流程", "等待指定时间，用于自动化流程节奏控制。", "built-in", "low", "ready", json!({"seconds":"number"}), json!({"waited":"number"})),
        tool("condition_check", "条件判断", "流程", "根据输入表达式返回真假，用于工作流分支。", "built-in", "low", "ready", json!({"left":"any","operator":"string","right":"any"}), json!({"result":"boolean"})),
        tool("loop_repeat", "循环执行", "流程", "循环由工作流/Agent Runtime 负责，工具中心展示为编排能力。", "built-in", "medium", "partial", json!({"times":"number","steps":"array"}), json!({"status":"string"})),
        tool("project_list", "项目列表", "项目", "读取项目管理模块中的项目列表。", "business", "low", "partial", json!({}), json!({"projects":"array"})),
        tool("project_files", "项目文件", "项目", "读取指定项目的资料文件。", "business", "low", "partial", json!({"project_id":"string"}), json!({"files":"array"})),
        tool("project_context", "项目上下文", "项目", "读取项目资料、模板和通用信息摘要。", "business", "low", "ready", json!({"project_id":"string?"}), json!({"context":"string"})),
        tool("template_list", "模板列表", "模板", "读取全局模板模块中的模板。", "business", "low", "partial", json!({}), json!({"templates":"array"})),
        tool("template_create", "创建模板", "模板", "把成果或规则保存为模板。", "business", "medium", "partial", json!({"name":"string","content":"string","type":"string"}), json!({"id":"string"})),
        tool("common_info_list", "通用信息列表", "项目", "读取通用信息模块中的企业、人员、资质等资料。", "business", "low", "partial", json!({}), json!({"items":"array"})),
        tool("common_info_update", "更新通用信息", "项目", "更新通用信息资料。", "business", "medium", "partial", json!({"id":"string","data":"object"}), json!({"ok":"boolean"})),
        tool("survey_get", "读取查勘", "项目", "读取差旅/查勘管理中的现场资料。", "business", "low", "partial", json!({"project_id":"string?"}), json!({"survey":"object"})),
        tool("survey_update", "更新查勘", "项目", "更新查勘或现场信息。", "business", "medium", "partial", json!({"project_id":"string","data":"object"}), json!({"ok":"boolean"})),
    ]
}

fn tool(name: &str, label: &str, category: &str, description: &str, source: &str, risk: &str, status: &str, input_schema: Value, output_schema: Value) -> ToolCenterInfo {
    ToolCenterInfo { name: name.into(), label: label.into(), category: category.into(), description: description.into(), source: source.into(), risk: risk.into(), status: status.into(), input_schema, output_schema }
}

#[tauri::command]
pub async fn tool_center_list(pool: State<'_, DbPool>) -> Result<Vec<ToolCenterInfo>, String> {
    ensure_tool_logs_schema(&pool).await?;
    Ok(builtin_tools())
}

#[tauri::command]
pub async fn tool_center_call(pool: State<'_, DbPool>, req: ToolCallRequest) -> Result<ToolCallResult, String> {
    ensure_tool_logs_schema(&pool).await?;
    let known = builtin_tools().into_iter().find(|tool| tool.name == req.tool_name);
    if matches!(known.as_ref().map(|tool| tool.status.as_str()), Some("concept")) {
        let result = ToolCallResult { ok: false, tool_name: req.tool_name.clone(), summary: "工具仍处于规划阶段，尚不能执行".into(), data: Value::Null, warnings: vec![], error: Some("concept_tool_not_executable".into()) };
        insert_tool_log(&pool, &req, &result).await;
        return Ok(result);
    }

    let executed = crate::tools::execute_tool(&req.tool_name, req.arguments.clone()).await;
    let result = match executed {
        Ok(data) => ToolCallResult { ok: true, tool_name: req.tool_name.clone(), summary: summarize_tool_data(&data), data, warnings: vec![], error: None },
        Err(error) => ToolCallResult { ok: false, tool_name: req.tool_name.clone(), summary: "工具执行失败".into(), data: Value::Null, warnings: vec![], error: Some(error) },
    };
    insert_tool_log(&pool, &req, &result).await;
    Ok(result)
}

#[tauri::command]
pub async fn tool_center_logs(pool: State<'_, DbPool>, limit: Option<i64>) -> Result<Vec<Value>, String> {
    ensure_tool_logs_schema(&pool).await?;
    let rows: Vec<(i64, String, String, String, String, bool, String)> = sqlx::query_as(
        "SELECT id, tool_name, caller, arguments, summary, ok, created_at FROM tool_center_logs ORDER BY id DESC LIMIT ?"
    )
    .bind(limit.unwrap_or(50).clamp(1, 200))
    .fetch_all(&*pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(rows.into_iter().map(|(id, tool_name, caller, arguments, summary, ok, created_at)| json!({
        "id": id,
        "tool_name": tool_name,
        "caller": caller,
        "arguments": arguments,
        "summary": summary,
        "ok": ok,
        "created_at": created_at,
    })).collect())
}

fn summarize_tool_data(data: &Value) -> String {
    if let Some(path) = data.get("path").and_then(|v| v.as_str()) {
        return format!("执行成功：{}", path);
    }
    if let Some(count) = data.get("count") {
        return format!("执行成功，数量：{}", count);
    }
    "执行成功".into()
}

async fn ensure_tool_logs_schema(pool: &sqlx::SqlitePool) -> Result<(), String> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS tool_center_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tool_name TEXT NOT NULL,
            caller TEXT,
            arguments TEXT,
            summary TEXT,
            ok BOOLEAN,
            error TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )"
    )
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

async fn insert_tool_log(pool: &sqlx::SqlitePool, req: &ToolCallRequest, result: &ToolCallResult) {
    let _ = sqlx::query(
        "INSERT INTO tool_center_logs (tool_name, caller, arguments, summary, ok, error, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))"
    )
    .bind(&req.tool_name)
    .bind(req.caller.clone().unwrap_or_else(|| "unknown".into()))
    .bind(serde_json::to_string(&req.arguments).unwrap_or_default())
    .bind(&result.summary)
    .bind(result.ok)
    .bind(result.error.clone().unwrap_or_default())
    .execute(pool)
    .await;
}


