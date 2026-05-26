import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ClipboardList, Hammer, Play, ShieldCheck, Wrench } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';

type ToolStatus = 'ready' | 'partial' | 'concept';
type ToolRisk = 'low' | 'medium' | 'high';
type ToolSource = 'built-in' | 'business' | 'mcp' | 'plugin';

type ToolInfo = {
  name: string;
  label: string;
  category: string;
  description: string;
  source: ToolSource;
  risk: ToolRisk;
  status: ToolStatus;
  schema?: Record<string, string>;
  output?: string;
  notes?: string[];
  input_schema?: Record<string, unknown>;
  output_schema?: Record<string, unknown>;
};

type ToolCallResult = {
  ok: boolean;
  tool_name: string;
  summary: string;
  data: unknown;
  warnings: string[];
  error?: string | null;
};

const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 22, boxShadow: 'var(--shadow-sm)' };
const primaryBtn: React.CSSProperties = { border: 'none', borderRadius: 13, padding: '10px 14px', background: 'var(--brand)', color: '#fff', fontWeight: 950, cursor: 'pointer' };

const builtInTools: ToolInfo[] = [
  { name: 'file_read', label: '读取文件', category: '文件', source: 'built-in', risk: 'low', status: 'ready', description: '读取文本类文件内容，适合让 AI 获取资料正文。', schema: { path: '文件绝对路径' }, output: '文本内容' },
  { name: 'file_write', label: '写入文件', category: '文件', source: 'built-in', risk: 'medium', status: 'ready', description: '写入或覆盖文件内容。需要权限与路径边界。', schema: { path: '输出路径', content: '写入内容' }, output: '写入结果' },
  { name: 'file_list', label: '列出目录', category: '文件', source: 'built-in', risk: 'low', status: 'ready', description: '列出目录文件，用于资料发现。', schema: { directory: '目录路径', recursive: '是否递归' }, output: '文件列表' },
  { name: 'excel_read', label: '读取 Excel', category: 'Office', source: 'built-in', risk: 'low', status: 'ready', description: '读取 Excel 指定 sheet 的表格内容。', schema: { path: 'Excel路径', sheet: '可选sheet', max_rows: '最大行数' }, output: 'TSV表格文本' },
  { name: 'excel_write', label: '写入 Excel', category: 'Office', source: 'built-in', risk: 'medium', status: 'ready', description: '按表头和行数据创建 Excel。可作为成果生成底层工具。', schema: { output_path: '输出路径', headers: '表头', rows: '行数据' }, output: 'Excel文件' },
  { name: 'excel_update_rows', label: '更新 Excel 行', category: 'Office', source: 'built-in', risk: 'medium', status: 'ready', description: '按匹配列更新指定列值。适合预算修正。', schema: { path: '文件路径', match_column: '匹配列', match_value: '匹配值', update_column: '更新列', new_value: '新值' }, output: '更新结果' },
  { name: 'word_read', label: '读取 Word', category: 'Office', source: 'built-in', risk: 'low', status: 'ready', description: '读取 docx 正文，用于设计说明、模板识别。', schema: { path: 'Word路径' }, output: '正文文本' },
  { name: 'word_fill_template', label: '填充 Word 模板', category: '模板', source: 'built-in', risk: 'medium', status: 'ready', description: '替换 Word 占位符生成文件。', schema: { template_path: '模板路径', output_path: '输出路径', data: '字段JSON' }, output: 'Word成果' },
  { name: 'pdf_read', label: '读取 PDF', category: 'Office', source: 'built-in', risk: 'low', status: 'partial', description: '读取 PDF 文本。复杂图纸/扫描件仍需 OCR 或专业解析。', schema: { path: 'PDF路径' }, output: 'PDF文本', notes: ['对扫描件和 CAD 图纸能力有限'] },
  { name: 'project_context', label: '项目上下文', category: '项目', source: 'business', risk: 'low', status: 'ready', description: '读取项目资料、模板、通用信息摘要。', schema: { project_id: '项目ID' }, output: '项目上下文' },
  { name: 'rag_query', label: '知识库检索', category: 'AI/RAG', source: 'business', risk: 'low', status: 'partial', description: '从索引中检索相关资料。依赖索引状态。', schema: { query: '查询问题' }, output: '检索片段' },
  { name: 'mcp_call_tool', label: '调用 MCP 工具', category: 'MCP', source: 'mcp', risk: 'medium', status: 'partial', description: '桥接外部 MCP Server 工具。', schema: { server: '服务名', tool: '工具名', arguments: '参数' }, output: '外部工具结果', notes: ['依赖外部服务在线与权限'] },
  { name: 'budget_extract_materials', label: '预算-提取工程量', category: '预算', source: 'business', risk: 'medium', status: 'concept', description: '预算专用工具：从清单/图纸/说明提取材料和工程量。', schema: { sources: '资料列表' }, output: '工程量结构化数据', notes: ['当前建议新增，不应只靠通用 excel_read'] },
  { name: 'budget_fill_template', label: '预算-套模板', category: '预算', source: 'business', risk: 'medium', status: 'concept', description: '预算专用工具：按预算模板生成草稿 Excel。', schema: { template: '预算模板', rows: '预算明细' }, output: '预算草稿.xlsx', notes: ['当前缺少专用 pipeline'] },
  { name: 'budget_validate', label: '预算-校验', category: '预算', source: 'business', risk: 'low', status: 'concept', description: '预算专用工具：检查金额、缺单价、来源、冲突。', schema: { budget_path: '预算文件' }, output: '校验报告' },
];

const statusText: Record<ToolStatus, string> = { ready: '可执行', partial: '半可用', concept: '待实现' };
const riskText: Record<ToolRisk, string> = { low: '低风险', medium: '需确认', high: '高风险' };
const statusColor: Record<ToolStatus, string> = { ready: 'var(--success)', partial: '#f59e0b', concept: 'var(--text-muted)' };

const ToolCenter = () => {
  const [category, setCategory] = useState('全部');
  const [selected, setSelected] = useState<ToolInfo>(builtInTools[0]);
  const [backendTools, setBackendTools] = useState<ToolInfo[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [testArgs, setTestArgs] = useState('{}');
  const [testResult, setTestResult] = useState('');
  const [backendState, setBackendState] = useState('连接中');

  useEffect(() => {
    invoke<ToolInfo[]>('tool_center_list').then(list => {
      if (Array.isArray(list) && list.length) {
        setBackendTools(list.map(normalizeTool));
        setBackendState(`后端已注册 ${list.length} 个工具`);
      } else {
        setBackendState('后端未返回工具，已使用本地目录');
      }
    }).catch(error => {
      console.warn('[ToolCenter] tool_center_list failed, using frontend fallback catalog', error);
      setBackendState('后端连接失败，已使用本地目录');
      setBackendTools([]);
    });
    invoke<any[]>('tool_center_logs', { limit: 20 }).then(list => setLogs(Array.isArray(list) ? list : [])).catch(() => setLogs([]));
  }, []);

  const catalog = backendTools.length ? mergeToolCatalog(backendTools) : builtInTools;
  const categories = useMemo(() => ['全部', ...Array.from(new Set(catalog.map(tool => tool.category)))], [catalog]);
  const tools = category === '全部' ? catalog : catalog.filter(tool => tool.category === category);
  const readyCount = catalog.filter(tool => tool.status === 'ready').length;
  const partialCount = catalog.filter(tool => tool.status === 'partial').length;
  const conceptCount = catalog.filter(tool => tool.status === 'concept').length;

  const runTest = async () => {
    setTestResult('正在调用工具……');
    try {
      const args = JSON.parse(testArgs || '{}');
      const result = await invoke<ToolCallResult>('tool_center_call', { req: { tool_name: selected.name, arguments: args, caller: 'tool_center_ui' } });
      setTestResult(JSON.stringify(result, null, 2));
      invoke<any[]>('tool_center_logs', { limit: 20 }).then(list => setLogs(Array.isArray(list) ? list : [])).catch(() => undefined);
    } catch (error) {
      setTestResult('调用失败：' + String(error));
    }
  };

  return (
    <div style={{ height: '100%', display: 'grid', gridTemplateColumns: '320px minmax(620px, 1fr) 380px', gap: 16, padding: 16, overflow: 'hidden', background: 'linear-gradient(180deg, var(--bg-base), rgba(248,250,252,0.65))' }}>
      <Panel title="工具标准" icon={ShieldCheck} style={{ display: 'flex', flexDirection: 'column', gap: 14, overflow: 'auto' }}>
        <div style={{ padding: 18, borderRadius: 20, background: 'linear-gradient(135deg, var(--brand-subtle), rgba(255,255,255,0.82))', border: '1px solid rgba(37,99,235,0.16)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <div style={{ width: 44, height: 44, borderRadius: 16, background: '#fff', color: 'var(--brand)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: 'var(--shadow-sm)', flexShrink: 0 }}><ShieldCheck size={21} /></div>
            <div style={{ minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 22, letterSpacing: '-0.02em' }}>工具中心</h2>
              <div style={{ marginTop: 6 }}><Badge text={backendState} /></div>
            </div>
          </div>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.75 }}>统一管理软件的真实执行能力。AIHUB、模板、项目、编排都应该调用同一套工具，而不是各做各的假按钮。</p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Metric label="可执行" value={String(readyCount)} />
          <Metric label="半可用" value={String(partialCount)} />
          <Metric label="待实现" value={String(conceptCount)} />
          <Metric label="后端注册" value={String(catalog.length)} />
        </div>
        <InfoBlock title="参考标准" items={['MCP：工具必须可发现、带 schema、返回结构化结果', 'Claude Code/Codex：工具调用要可审计、可权限控制、可回放', 'OpenClaw/Hermes 类系统：工具、Skill、Workflow 分层，不混在 UI 里']} />
        <InfoBlock title="成熟度定义" items={['可执行：当前后端已有真实实现', '半可用：能跑基础场景，但边界不足', '待实现：业务上需要，但当前只是规划']} />
      </Panel>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minHeight: 0, overflow: 'hidden' }}>
        <div style={{ ...card, padding: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 950 }}>工具库</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>像插件市场一样选择、查看、测试真实工具</div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>{categories.map(item => <button key={item} onClick={() => setCategory(item)} style={{ border: category === item ? '1px solid rgba(37,99,235,0.35)' : '1px solid var(--border)', background: category === item ? 'var(--brand)' : 'var(--bg-muted)', color: category === item ? '#fff' : 'var(--text-muted)', borderRadius: 999, padding: '8px 12px', fontWeight: 900, cursor: 'pointer', boxShadow: category === item ? '0 8px 18px rgba(37,99,235,0.18)' : 'none' }}>{item}</button>)}</div>
        </div>
        <div style={{ overflow: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(285px, 1fr))', gap: 14, paddingRight: 4, alignContent: 'start' }}>
          {!tools.length && <div style={{ ...card, padding: 22, gridColumn: '1 / -1', color: 'var(--text-muted)', fontSize: 13 }}>当前分类没有工具。请切回“全部”，或等待后端工具目录加载。</div>}
          {tools.map(tool => <button key={tool.name} onClick={() => setSelected(tool)} style={{ ...card, padding: 16, textAlign: 'left', cursor: 'pointer', border: selected.name === tool.name ? '1.5px solid var(--brand)' : '1px solid var(--border)', background: selected.name === tool.name ? 'linear-gradient(180deg, #fff, var(--brand-subtle))' : 'var(--bg-surface)', transition: 'transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease' }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <div style={{ width: 38, height: 38, borderRadius: 13, background: 'var(--brand-subtle)', color: 'var(--brand)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Wrench size={18} /></div>
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 950, fontSize: 14 }}>{tool.label}</div><div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{tool.name}</div></div>
              <span style={{ width: 8, height: 8, borderRadius: 999, background: statusColor[tool.status], marginTop: 6 }} />
            </div>
            <div style={{ marginTop: 12, minHeight: 42, fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.65 }}>{tool.description}</div>
            <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}><Badge text={tool.category} /><Badge text={statusText[tool.status]} /><Badge text={riskText[tool.risk]} /></div>
          </button>)}
        </div>
      </div>

      <Panel title="工具详情" icon={ClipboardList} style={{ overflow: 'auto', display: 'flex', flexDirection: 'column' }}>
        <SectionHeader icon={Hammer} title={selected.label} desc={selected.description} badge={<Badge text={statusText[selected.status]} tone={selected.status} />} />
        <DetailRow label="工具名" value={selected.name} />
        <DetailRow label="分类" value={selected.category} />
        <DetailRow label="来源" value={selected.source} />
        <DetailRow label="风险" value={riskText[selected.risk]} />
        <InfoBlock title="参数 Schema" items={Object.entries(selected.schema || {}).map(([key, value]) => `${key}：${value}`)} />
        <InfoBlock title="输出" items={[selected.output || '结构化 ToolResult']} />
        {selected.notes?.length ? <InfoBlock title="注意" items={selected.notes} warn /> : null}
        <div style={{ marginTop: 14, padding: 14, borderRadius: 18, background: 'var(--bg-muted)', border: '1px solid var(--border)' }}>
          <div style={{ fontWeight: 950, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8 }}><Play size={15} />工具测试台</div>
          <textarea value={testArgs} onChange={event => setTestArgs(event.target.value)} style={{ width: '100%', minHeight: 112, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', padding: 10, boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 12 }} />
          <button onClick={runTest} disabled={selected.status === 'concept'} style={{ ...primaryBtn, marginTop: 10, background: selected.status === 'concept' ? 'var(--bg-muted)' : 'var(--brand)', color: selected.status === 'concept' ? 'var(--text-faint)' : '#fff' }}>{selected.status === 'concept' ? '待实现，不能测试' : '运行测试'}</button>
          {testResult && <pre style={{ margin: '10px 0 0', padding: 10, borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--border)', whiteSpace: 'pre-wrap', maxHeight: 220, overflow: 'auto', fontSize: 11 }}>{testResult}</pre>}
        </div>
      </Panel>
    </div>
  );
};

const mergeToolCatalog = (serverTools: ToolInfo[]) => {
  const map = new Map<string, ToolInfo>();
  builtInTools.forEach(tool => map.set(tool.name, tool));
  serverTools.map(normalizeTool).forEach(tool => map.set(tool.name, { ...map.get(tool.name), ...tool }));
  return Array.from(map.values());
};

const normalizeTool = (tool: ToolInfo): ToolInfo => {
  const input = tool.schema || stringifySchema(tool.input_schema);
  const output = tool.output || (tool.output_schema ? JSON.stringify(tool.output_schema) : undefined);
  return {
    ...tool,
    source: normalizeEnum(tool.source, ['built-in', 'business', 'mcp', 'plugin'], 'built-in'),
    risk: normalizeEnum(tool.risk, ['low', 'medium', 'high'], 'medium'),
    status: normalizeEnum(tool.status, ['ready', 'partial', 'concept'], 'partial'),
    schema: input,
    output,
  };
};

const stringifySchema = (schema?: Record<string, unknown>) => {
  if (!schema) return undefined;
  return Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]));
};

const normalizeEnum = <T extends string>(value: string, allowed: readonly T[], fallback: T): T => {
  return allowed.includes(value as T) ? value as T : fallback;
};

const Panel = ({ title, icon: Icon, children, style }: any) => <div style={{ ...card, padding: 18, ...style }}><div style={{ display: title ? 'flex' : 'none', alignItems: 'center', gap: 8, fontWeight: 950, marginBottom: 14, letterSpacing: '-0.01em' }}><Icon size={18} color="var(--brand)" />{title}</div>{children}</div>;
const SectionHeader = ({ icon: Icon, title, desc, badge }: any) => <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, marginBottom: 16 }}><div style={{ width: 42, height: 42, borderRadius: 16, backgroundColor: 'var(--brand-subtle)', color: 'var(--brand)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Icon size={19} /></div><div style={{ flex: 1, minWidth: 0 }}><h3 style={{ margin: '0 0 5px', fontSize: 18, fontWeight: 950, letterSpacing: '-0.02em' }}>{title}</h3><p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.65 }}>{desc}</p></div>{badge}</div>;
const Metric = ({ label, value }: { label: string; value: string }) => <div style={{ padding: 13, borderRadius: 16, background: '#fff', border: '1px solid var(--border)', boxShadow: 'var(--shadow-xs)' }}><div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 750 }}>{label}</div><div style={{ fontSize: 22, fontWeight: 950, marginTop: 5, letterSpacing: '-0.03em' }}>{value}</div></div>;
const Badge = ({ text, tone }: { text: string; tone?: ToolStatus }) => <span style={{ display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap', fontSize: 11, padding: '4px 9px', borderRadius: 999, background: tone === 'ready' ? 'rgba(34,197,94,0.1)' : tone === 'partial' ? 'rgba(245,158,11,0.1)' : 'var(--bg-muted)', color: tone ? statusColor[tone] : 'var(--text-muted)', border: '1px solid var(--border)', fontWeight: 900 }}>{text}</span>;
const DetailRow = ({ label, value }: { label: string; value: string }) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--border)' }}><span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{label}</span><span style={{ fontWeight: 900, fontSize: 12, color: 'var(--text-primary)', textAlign: 'right', wordBreak: 'break-all' }}>{value}</span></div>;
const InfoBlock = ({ title, items, warn }: { title: string; items: string[]; warn?: boolean }) => <div style={{ marginTop: 14, padding: 14, borderRadius: 18, background: warn ? 'rgba(245,158,11,0.08)' : 'var(--bg-muted)', border: warn ? '1px solid rgba(245,158,11,0.22)' : '1px solid var(--border)' }}><div style={{ fontSize: 12, fontWeight: 950, marginBottom: 9, display: 'flex', alignItems: 'center', gap: 6 }}>{warn && <AlertTriangle size={14} color="#f59e0b" />}{title}</div><div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>{(items.length ? items : ['暂无参数']).map((item, index) => <div key={index} style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6, wordBreak: 'break-word' }}>• {item}</div>)}</div></div>;

export default ToolCenter;


