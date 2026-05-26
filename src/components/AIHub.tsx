import { useEffect, useMemo, useState } from 'react';
import { Bot, Boxes, BrainCircuit, FileText, Layers3, MessageSquareText, Sparkles, Target, Wand2, Zap } from 'lucide-react';
import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';

import { useStore } from '../store/useStore';
import { loadItems, saveItems } from './aihub/constants';
import type { HubTab, HubItem, ViewMode } from './aihub/constants';
import HubEditor from './aihub/HubEditor';
import HubList from './aihub/HubList';

type HubMode = 'workbench' | 'skills' | 'builder' | 'artifacts' | 'advanced';
type Msg = { role: 'assistant' | 'user'; text: string };
type ExternalResource = { id: string; name: string; path: string; kind: 'file' | 'folder' };
type ContextSummary = { files: any[]; templates: any[]; commonInfos: any[] };
type DesignSkill = { id: string; name: string; category: string; description: string; color: string; outputLabel: string; requiredTools: string[]; rules: string[] };
type SkillDraft = { id: string; name: string; version: string; description: string; skillMd: string; skillJson: string; workflowJson: string; rules: string[]; packageFiles?: Array<{ path: string; description: string }>; outputs?: string[]; humanCheckpoints?: string[]; forbiddenRules?: string[] };
type SourceInsight = { label: string; files: string[]; templates: string[]; rules: string[]; gaps: string[] };
type SkillBuildSession = { stage: 'collecting' | 'researching' | 'clarifying' | 'drafting' | 'testing' | 'ready'; confirmedFacts: string[]; openQuestions: string[]; assumptions: string[]; risks: string[]; rounds: number };
type SkillAlignmentLog = { id: string; round: number; status: 'success' | 'fallback' | 'error'; summary: string; raw?: string; createdAt: string };
type TuningEntry = { id: string; feedback: string; rule: string; createdAt: string };

const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 22, boxShadow: 'var(--shadow-sm)' };
const primaryBtn: React.CSSProperties = { marginTop: 10, border: 'none', borderRadius: 13, padding: '11px 14px', background: 'var(--brand)', color: '#fff', fontWeight: 950, cursor: 'pointer' };
const codeStyle: React.CSSProperties = { margin: 0, padding: 14, borderRadius: 14, background: 'var(--bg-muted)', maxHeight: 520, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 11, lineHeight: 1.6 };

const baseSkills: DesignSkill[] = [
  { id: 'budget', name: '预算编制', category: '造价预算', description: '根据设计资料、材料清单、模板和规则生成预算成果。', color: '#3b82f6', outputLabel: '预算成果', requiredTools: ['项目资料', '文件读取', 'Excel生成', '规则检索'], rules: ['数量必须有来源', '单价和取费缺失时必须人工确认', '不得编造无依据条目'] },
  { id: 'description', name: '设计说明', category: '设计文本', description: '根据项目资料整理设计说明、范围、依据和章节内容。', color: '#8b5cf6', outputLabel: '设计说明', requiredTools: ['项目资料', 'Word生成', '模板匹配'], rules: ['章节结构跟随模板', '缺少依据时列为待确认'] },
  { id: 'material', name: '材料清单', category: '清单整理', description: '从图纸、说明和表格中提取设备材料及工程量。', color: '#14b8a6', outputLabel: '材料清单', requiredTools: ['表格提取', 'PDF读取', 'Excel生成'], rules: ['规格型号必须保留来源', '冲突数量必须提示人工确认'] },
  { id: 'review', name: '文件审查', category: '质量检查', description: '检查资料完整性、冲突、缺项和输出风险。', color: '#f59e0b', outputLabel: '审查报告', requiredTools: ['文件读取', '规则检索'], rules: ['只输出可追溯问题', '不确定项进入待确认列表'] },
];

const initialBuildSession: SkillBuildSession = { stage: 'collecting', confirmedFacts: [], openQuestions: [], assumptions: [], risks: [], rounds: 0 };
const fileName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path;
const slug = (name: string) => name.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '-');
const itemText = (item: any) => String((item?.name || item?.original_name || item?.key || '') + ' ' + (item?.category || '') + ' ' + (item?.stage || '') + ' ' + (item?.label || '') + ' ' + (item?.remarks || '') + ' ' + (item?.ai_summary || '')).toLowerCase();
const hasAny = (text: string, keys: string[]) => keys.some(key => text.includes(key.toLowerCase()));
const mergeResources = (oldList: ExternalResource[], next: ExternalResource[]) => {
  const map = new Map(oldList.map(item => [item.id, item]));
  next.forEach(item => map.set(item.id, item));
  return Array.from(map.values());
};

const inferSourceInsights = (context: ContextSummary, externalResources: ExternalResource[], notes = '', selectedFiles: Record<string, boolean> = {}): SourceInsight[] => {
  const pickedFiles = context.files.filter((file: any) => selectedFiles[file.id || file.path || file.name]);
  const files = pickedFiles.length ? pickedFiles : context.files;
  const materialFiles = files.filter(file => hasAny(itemText(file), ['材料', '设备', '清单', '工程量', '表']));
  const descFiles = files.filter(file => hasAny(itemText(file), ['说明', '设计', '方案', '文本']));
  const drawingFiles = [...files.filter(file => hasAny(itemText(file), ['图纸', 'cad', 'dwg', 'pdf', '平面', '系统图'])), ...externalResources.filter(item => hasAny(item.name, ['图纸', 'cad', 'dwg', 'pdf']))];
  const budgetTemplates = context.templates.filter(tpl => hasAny(itemText(tpl), ['预算', '概预算', '定额', 'excel', 'xlsx', '模板']));
  const priceRules = context.commonInfos.filter(info => hasAny(itemText(info), ['单价', '定额', '取费', '费率', '价格', '预算', '规则']));
  const externalExamples = externalResources.filter(item => hasAny(item.name, ['预算', '模板', '样例', '做好', '定额', 'excel', 'xlsx']));
  return [
    { label: '材料/工程量来源', files: materialFiles.map((file: any) => file.name || file.original_name).filter(Boolean), templates: [], rules: [], gaps: materialFiles.length ? [] : ['未识别到材料表/工程量清单'] },
    { label: '设计说明来源', files: descFiles.map((file: any) => file.name || file.original_name).filter(Boolean), templates: [], rules: [], gaps: descFiles.length ? [] : ['未识别到设计说明/方案文本'] },
    { label: '图纸/PDF来源', files: drawingFiles.map((file: any) => file.name || file.original_name).filter(Boolean), templates: [], rules: [], gaps: drawingFiles.length ? [] : ['未识别到图纸/PDF资料'] },
    { label: '预算模板/样例', files: externalExamples.map(item => item.name), templates: budgetTemplates.map((tpl: any) => tpl.name).filter(Boolean), rules: [], gaps: budgetTemplates.length || externalExamples.length ? [] : ['未识别到预算模板或正确样例'] },
    { label: '定额/单价/取费规则', files: [], templates: [], rules: priceRules.map((info: any) => info.key || info.name).filter(Boolean), gaps: priceRules.length || hasAny(notes, ['规则', '定额', '单价']) ? [] : ['未识别到单价/定额/取费规则'] },
  ];
};

const formatSourceInsights = (insights: SourceInsight[]) => insights.map(item => [
  '【' + item.label + '】',
  item.files.length ? '文件：' + item.files.slice(0, 6).join('、') : '',
  item.templates.length ? '模板：' + item.templates.slice(0, 6).join('、') : '',
  item.rules.length ? '规则：' + item.rules.slice(0, 6).join('、') : '',
  item.gaps.length ? '缺口：' + item.gaps.join('、') : '',
].filter(Boolean).join('\n')).join('\n\n');

const makeDraft = (notes: string, base?: DesignSkill): SkillDraft => {
  const skill = base || baseSkills[0];
  const safeName = slug(skill.name || 'design-skill');
  const rules = [...skill.rules, '先调研资料和模板，再追问疑点，不允许直接编造结果', '所有数量、单价、依据必须可追溯到来源或人工确认', '输出前必须列出人工检查点和未解决风险'];
  const skillMd = `# ${skill.name}\n\n## 适用场景\n${skill.description}\n\n## 工作流\n1. 读取项目资料、外部文件、模板和历史规则。\n2. 提取可确认事实、缺失信息、冲突项和人工确认点。\n3. 与用户逐轮对齐做法，直到关键疑点解决。\n4. 按模板生成成果，并附来源说明和检查清单。\n5. 根据试跑反馈沉淀新规则。\n\n## 规则\n${rules.map(rule => '- ' + rule).join('\n')}\n\n## 当前补充\n${notes || '暂无补充。'}\n`;
  return {
    id: safeName + '-' + Date.now(),
    name: skill.name,
    version: '0.1.0',
    description: skill.description,
    rules,
    outputs: [skill.outputLabel, '来源追溯表', '人工确认清单'],
    humanCheckpoints: ['缺少模板', '缺少单价/费率', '图纸和清单数量冲突', '用户要求与公司规则冲突'],
    forbiddenRules: ['不得臆造单价', '不得跳过追问直接生成正式成果', '不得把未确认项写成确定结论'],
    packageFiles: [
      { path: 'SKILL.md', description: '给 AI 执行的正式技能说明' },
      { path: 'skill.json', description: 'Skill 元数据、输入输出和风险边界' },
      { path: 'workflow.json', description: '调研、追问、生成、试跑的流程定义' },
      { path: 'references/', description: '模板、规则、样例资料目录' },
    ],
    skillMd,
    skillJson: JSON.stringify({ name: skill.name, version: '0.1.0', category: skill.category, inputs: ['project_files', 'external_files', 'user_notes', 'templates'], outputs: [skill.outputLabel, '来源追溯表', '人工确认清单'], rules, human_checkpoints: ['缺少模板', '缺少单价/费率', '数量冲突'], forbidden: ['编造依据', '跳过追问'] }, null, 2),
    workflowJson: JSON.stringify({ stages: ['collect_sources', 'research_practice', 'clarify_questions', 'draft_outputs', 'trial_run', 'tune_rules'], require_clarification_before_draft: true, allow_attach_files_anytime: true }, null, 2),
  };
};

const AIHubInner = () => {
  const { projects, activeProject, setActiveProject } = useStore();
  const [mode, setMode] = useState<HubMode>('builder');
  const [messages, setMessages] = useState<Msg[]>([{ role: 'assistant', text: '我是 AIHUB 设计工作台。选择 Skill 和资料后，我会先调研、追问，再生成成果。' }]);
  const [input, setInput] = useState('');
  const [activeSkillId, setActiveSkillId] = useState(baseSkills[0].id);
  const [externalResources, setExternalResources] = useState<ExternalResource[]>([]);
  const [selectedFiles, setSelectedFiles] = useState<Record<string, boolean>>({});
  const [showPicker, setShowPicker] = useState(false);
  const [builderNotes, setBuilderNotes] = useState('');
  const [clarifications, setClarifications] = useState('');
  const [builderReply, setBuilderReply] = useState('');
  const [buildSession, setBuildSession] = useState<SkillBuildSession>(initialBuildSession);
  const [alignmentLogs, setAlignmentLogs] = useState<SkillAlignmentLog[]>([]);
  const [draft, setDraft] = useState<SkillDraft | null>(null);
  const [trialOutput, setTrialOutput] = useState('');
  const [feedback, setFeedback] = useState('');
  const [tuningLog, setTuningLog] = useState<TuningEntry[]>([]);
  const [editingSkill, setEditingSkill] = useState<DesignSkill | null>(null);
  const [hubItems, setHubItems] = useState<HubItem[]>(() => loadItems());
  const [hubTab, setHubTab] = useState<HubTab>('skill');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [selectedHubItem, setSelectedHubItem] = useState<HubItem | null>(null);

  useEffect(() => { saveItems(hubItems); }, [hubItems]);

  const activeSkill = useMemo(() => baseSkills.find(skill => skill.id === activeSkillId) || baseSkills[0], [activeSkillId]);
  const context = useMemo<ContextSummary>(() => ({ files: (activeProject as any)?.files || [], templates: (activeProject as any)?.templates || [], commonInfos: (activeProject as any)?.commonInfos || [] }), [activeProject]);
  const selectedCount = Object.values(selectedFiles).filter(Boolean).length;
  const sourceInsights = useMemo(() => inferSourceInsights(context, externalResources, builderNotes + '\n' + clarifications, selectedFiles), [context, externalResources, builderNotes, clarifications, selectedFiles]);
  const skills = useMemo(() => {
    const savedSkills: DesignSkill[] = hubItems.filter(item => item.type === 'skill').map((item: any) => ({ id: item.id, name: item.title, category: item.category || '自定义Skill', description: item.description || '', color: '#06b6d4', outputLabel: '成果文件', requiredTools: ['项目资料', 'AI推理', '文件生成'], rules: item.tags || [] }));
    return [...baseSkills, ...savedSkills];
  }, [hubItems]);

  const pickFiles = async () => {
    const selected = await open({ multiple: true, directory: false });
    const paths = Array.isArray(selected) ? selected : selected ? [selected] : [];
    setExternalResources(prev => mergeResources(prev, paths.map(path => ({ id: 'file-' + path, name: fileName(path), path, kind: 'file' as const }))));
  };
  const pickFolder = async () => {
    const selected = await open({ multiple: false, directory: true });
    if (typeof selected === 'string') setExternalResources(prev => mergeResources(prev, [{ id: 'folder-' + selected, name: fileName(selected), path: selected, kind: 'folder' }]));
  };

  const sendWorkbench = async () => {
    if (!input.trim()) return;
    const userText = input.trim();
    setInput('');
    setMessages(prev => [...prev, { role: 'user', text: userText }]);
    const reply = `已按「${activeSkill.name}」理解你的需求。建议先确认资料来源、模板和人工确认点，再进入生成。`;
    setMessages(prev => [...prev, { role: 'assistant', text: reply }]);
  };

  const researchSkill = async () => {
    const round = buildSession.rounds + 1;
    const prompt = [
      '你是设计行业 Skill 架构师。不要直接生成最终文件，必须先调研做法、归纳规则、提出疑点。',
      '目标 Skill：' + (editingSkill?.name || activeSkill.name),
      '用户真实做法：' + (builderNotes || '未填写'),
      '本轮补充：' + (clarifications || '无'),
      '资料识别：\n' + formatSourceInsights(sourceInsights),
      '请只返回 JSON：summary, confirmed_facts[], open_questions[], assumptions[], risks[], ready_to_draft。open_questions 必须是下一轮需要用户回答的具体问题。',
    ].join('\n\n');
    setBuilderReply('AI 正在调研资料、模板和做法，并生成下一轮追问……');
    try {
      const result = await invoke<string>('chat_with_ai', { message: prompt });
      const jsonText = result.slice(result.indexOf('{'), result.lastIndexOf('}') + 1);
      const parsed = JSON.parse(jsonText || '{}');
      const nextSession: SkillBuildSession = {
        stage: parsed.ready_to_draft ? 'drafting' : 'clarifying',
        confirmedFacts: Array.isArray(parsed.confirmed_facts) ? parsed.confirmed_facts : [],
        openQuestions: Array.isArray(parsed.open_questions) ? parsed.open_questions : [],
        assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions : [],
        risks: Array.isArray(parsed.risks) ? parsed.risks : [],
        rounds: round,
      };
      setBuildSession(nextSession);
      setBuilderReply(parsed.summary || '已完成本轮调研，请继续回答待确认问题。');
      setAlignmentLogs(prev => [{ id: 'log-' + Date.now(), round, status: 'success', summary: parsed.summary || '', raw: result, createdAt: new Date().toLocaleString() }, ...prev]);
      setClarifications('');
    } catch (error) {
      const gaps = sourceInsights.flatMap(item => item.gaps).slice(0, 5);
      const nextSession: SkillBuildSession = {
        stage: gaps.length ? 'clarifying' : 'drafting',
        confirmedFacts: ['已选择资料来源', 'Skill 需要先调研再生成', '试跑反馈会沉淀为规则'],
        openQuestions: gaps.length ? gaps.map(gap => '请补充：' + gap) : ['请确认成果模板、字段顺序和人工检查点是否完整？'],
        assumptions: ['当前使用本地规则兜底生成追问'],
        risks: ['AI 调研接口未返回结构化 JSON'],
        rounds: round,
      };
      setBuildSession(nextSession);
      setBuilderReply('本轮已用本地规则完成资料梳理，请先回答待确认问题，再生成 Skill 包。');
      setAlignmentLogs(prev => [{ id: 'log-' + Date.now(), round, status: 'fallback', summary: String(error), createdAt: new Date().toLocaleString() }, ...prev]);
    }
  };

  const saveDraft = () => {
    if (!draft) return;
    const item: HubItem = { id: draft.id, type: 'skill', name: draft.name, description: draft.description, category: editingSkill?.category || activeSkill.category, tags: draft.rules.slice(0, 4), prompt: draft.skillMd, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as HubItem;
    setHubItems(prev => [item, ...prev.filter(existing => existing.id !== item.id)]);
    setMode('skills');
  };
  const copySkill = (skill: DesignSkill) => setHubItems(prev => [{ id: skill.id + '-copy-' + Date.now(), type: 'skill', name: skill.name + ' 副本', description: skill.description, category: skill.category, tags: skill.rules, prompt: skill.rules.join('\n'), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as HubItem, ...prev]);
  const exportSkill = (skill: DesignSkill) => {
    const data = JSON.stringify({ name: skill.name, category: skill.category, description: skill.description, rules: skill.rules }, null, 2);
    const blob = new Blob([data], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = slug(skill.name) + '.skill.json';
    a.click();
    URL.revokeObjectURL(url);
  };
  const optimizeSkill = (skill: DesignSkill) => { setEditingSkill(skill); setActiveSkillId(skill.id); setBuilderNotes(skill.rules.join('\n')); setDraft(null); setBuildSession(initialBuildSession); setMode('builder'); };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--bg-base)' }}>
      <Header mode={mode} setMode={setMode} />
      <div style={{ flex: 1, overflow: 'hidden', padding: 14 }}>
        {mode === 'workbench' && <WorkbenchWorkspace
          skills={skills}
          activeSkill={activeSkill}
          setActiveSkillId={setActiveSkillId}
          activeProject={activeProject}
          projects={projects}
          context={context}
          selectedFiles={selectedFiles}
          setSelectedFiles={setSelectedFiles}
          selectedCount={selectedCount}
          externalResources={externalResources}
          setActiveProject={setActiveProject}
          showPicker={showPicker}
          setShowPicker={setShowPicker}
          pickFiles={pickFiles}
          pickFolder={pickFolder}
          messages={messages}
          input={input}
          setInput={setInput}
          sendWorkbench={sendWorkbench}
          sourceInsights={sourceInsights}
          setMode={setMode}
          optimizeSkill={optimizeSkill}
        />}
        {mode === 'skills' && <SkillLibraryPage
          skills={skills}
          activeSkill={activeSkill}
          setActiveSkillId={setActiveSkillId}
          setMode={setMode}
          optimizeSkill={optimizeSkill}
          copySkill={copySkill}
          exportSkill={exportSkill}
        />}
        {mode === 'builder' && <BuilderWorkspace editingSkill={editingSkill} activeSkill={activeSkill} activeProject={activeProject} projects={projects} context={context} selectedFiles={selectedFiles} setSelectedFiles={setSelectedFiles} selectedCount={selectedCount} externalResources={externalResources} setActiveProject={setActiveProject} showPicker={showPicker} setShowPicker={setShowPicker} pickFiles={pickFiles} pickFolder={pickFolder} sourceInsights={sourceInsights} builderNotes={builderNotes} setBuilderNotes={setBuilderNotes} buildSession={buildSession} setBuildSession={setBuildSession} researchSkill={researchSkill} builderReply={builderReply} setBuilderReply={setBuilderReply} clarifications={clarifications} setClarifications={setClarifications} alignmentLogs={alignmentLogs} setAlignmentLogs={setAlignmentLogs} draft={draft} setDraft={setDraft} makeDraft={makeDraft} trialOutput={trialOutput} setTrialOutput={setTrialOutput} feedback={feedback} setFeedback={setFeedback} tuningLog={tuningLog} setTuningLog={setTuningLog} saveDraft={saveDraft} exportSkill={exportSkill} codeStyle={codeStyle} />}
        {mode === 'artifacts' && <Panel title="成果" icon={FileText}><Empty text="这里展示由工作台或 Skill 生成的预算、说明、清单和审查成果。" /></Panel>}
        {mode === 'advanced' && <div style={{ display: 'grid', gridTemplateColumns: '360px 1fr', gap: 14, height: '100%' }}><HubList tab={hubTab} items={hubItems} onEdit={setSelectedHubItem} onNew={() => setSelectedHubItem(null)} onDelete={(id: string) => setHubItems(prev => prev.filter(item => item.id !== id))} onRun={setSelectedHubItem} onCopy={(item: HubItem) => setHubItems(prev => [{ ...item, id: item.id + '-copy-' + Date.now(), name: item.name + ' 副本', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, ...prev])} onExport={(item: HubItem) => exportSkill({ id: item.id, name: item.name, category: item.type, description: item.description, color: '#06b6d4', outputLabel: '成果文件', requiredTools: ['项目资料'], rules: [] })} /><HubEditor tab={hubTab} item={selectedHubItem} allItems={hubItems} onBack={() => setSelectedHubItem(null)} onSave={(item: HubItem) => { setSelectedHubItem(item); setHubItems(prev => [item, ...prev.filter(existing => existing.id !== item.id)]); }} /></div>}
      </div>
    </div>
  );
};

const SectionHeader = ({ icon: Icon, title, desc, badge }: any) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 16 }}>
    <div style={{ padding: 12, borderRadius: 16, backgroundColor: 'var(--brand-subtle)', color: 'var(--brand)', display: 'flex' }}><Icon size={20} /></div>
    <div style={{ flex: 1, minWidth: 0 }}><h3 style={{ margin: '0 0 4px', fontSize: 18, fontWeight: 800, color: 'var(--text-primary)' }}>{title}</h3><p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>{desc}</p></div>
    {badge}
  </div>
);
const FlowStep = ({ index, title, desc, active }: any) => <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 12, backgroundColor: active ? 'var(--brand-subtle)' : 'var(--bg-muted)', border: active ? '1.5px solid var(--brand)' : '1px solid var(--border)' }}><div style={{ width: 26, height: 26, borderRadius: 9, background: active ? 'var(--brand)' : 'var(--bg-surface)', color: active ? '#fff' : 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 900, flexShrink: 0 }}>{index}</div><div style={{ minWidth: 0 }}><div style={{ fontSize: 13, fontWeight: 800 }}>{title}</div><div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{desc}</div></div></div>;
const InsightGrid = ({ insights }: { insights: SourceInsight[] }) => <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>{insights.map(item => { const sources = [...item.files, ...item.templates, ...item.rules].filter(Boolean); const ok = sources.length > 0; return <div key={item.label} style={{ padding: '12px 14px', borderRadius: 12, backgroundColor: 'var(--bg-muted)', border: ok ? '1px solid rgba(34,197,94,0.25)' : '1px solid rgba(245,158,11,0.28)' }}><div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}><span style={{ width: 8, height: 8, borderRadius: 999, background: ok ? 'var(--success)' : '#f59e0b' }} /><div style={{ fontSize: 12, fontWeight: 850 }}>{item.label}</div></div><div style={{ fontSize: 11, color: ok ? 'var(--text-muted)' : '#b45309', lineHeight: 1.55 }}>{ok ? sources.slice(0, 4).join('、') : item.gaps.join('、')}</div></div>; })}</div>;
const MiniInfoCard = ({ title, items, tone = 'normal' }: any) => <div style={{ padding: 12, borderRadius: 12, backgroundColor: tone === 'warn' ? 'rgba(245,158,11,0.08)' : 'var(--bg-muted)', border: tone === 'warn' ? '1px solid rgba(245,158,11,0.22)' : '1px solid var(--border)' }}><div style={{ fontSize: 12, fontWeight: 900, marginBottom: 8 }}>{title}</div><div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{(items.length ? items : ['暂无']).map((item: string, index: number) => <div key={index} style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5 }}>• {item}</div>)}</div></div>;

const SkillLibraryPage = (props: any) => {
  const categories = Array.from(new Set<string>(props.skills.map((skill: DesignSkill) => skill.category)));
  return (
    <div style={{ height: '100%', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Panel title="" icon={Boxes} style={{ padding: 18 }}>
        <SectionHeader
          icon={Boxes}
          title="Skill库"
          desc="以插件方式管理可复用设计能力，统一在 AIHUB 工作台中启用、优化、复制和导出。"
          badge={<button onClick={() => props.setMode('builder')} style={{ ...primaryBtn, marginTop: 0, padding: '10px 14px' }}>创建 Skill</button>}
        />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
          <MiniStat label="已安装" value={String(props.skills.length)} />
          <MiniStat label="分类" value={String(categories.length)} />
          <MiniStat label="当前启用" value={props.activeSkill.name} />
          <MiniStat label="模式" value="插件化" />
        </div>
      </Panel>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{['全部', ...categories].map(label => <FilterChip key={label} text={label} active={label === '全部'} />)}</div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 850 }}>共 {props.skills.length} 个 Skill</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14, paddingBottom: 8 }}>
        {props.skills.map((skill: DesignSkill, index: number) => {
          const enabled = props.activeSkill.id === skill.id;
          const isBuiltin = baseSkills.some(base => base.id === skill.id);
          return <div key={skill.id} style={{ ...card, padding: 16, border: enabled ? '1.5px solid var(--brand)' : '1px solid var(--border)', display: 'flex', flexDirection: 'column', minHeight: 342 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ width: 42, height: 42, borderRadius: 14, background: enabled ? 'var(--brand-subtle)' : 'var(--bg-muted)', color: enabled ? 'var(--brand)' : skill.color, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--border)', flexShrink: 0 }}><Bot size={20} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><div style={{ fontSize: 16, fontWeight: 950, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{skill.name}</div>{enabled && <PluginBadge text="启用中" active />}</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 }}><PluginBadge text={skill.category} /><PluginBadge text={isBuiltin ? '内置' : '自定义'} /><PluginBadge text={'v0.' + (index + 1)} /></div>
              </div>
            </div>
            <div style={{ marginTop: 13, color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.65, minHeight: 42 }}>{skill.description}</div>
            <div style={{ marginTop: 14, padding: 12, borderRadius: 12, background: 'var(--bg-muted)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 12, fontWeight: 900, marginBottom: 8, color: 'var(--text-primary)' }}>插件能力</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{skill.requiredTools.slice(0, 4).map(tool => <CapabilityPill key={tool} text={tool} />)}</div>
            </div>
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>{skill.rules.slice(0, 3).map(rule => <div key={rule} style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', gap: 7, lineHeight: 1.45 }}><span style={{ color: enabled ? 'var(--brand)' : skill.color, fontWeight: 950 }}>•</span><span>{rule}</span></div>)}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto auto', gap: 8, marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <button onClick={() => { props.setActiveSkillId(skill.id); props.setMode('workbench'); }} style={{ ...primaryBtn, marginTop: 0, padding: '9px 12px', borderRadius: 12 }}>{enabled ? '打开工作台' : '启用'}</button>
              <SmallBtn text="优化" onClick={() => props.optimizeSkill(skill)} />
              <SmallBtn text="复制" onClick={() => props.copySkill(skill)} />
              <SmallBtn text="导出" onClick={() => props.exportSkill(skill)} />
            </div>
          </div>;
        })}
      </div>
    </div>
  );
};

const MiniStat = ({ label, value }: { label: string; value: string }) => <div style={{ padding: '12px 14px', borderRadius: 12, background: 'var(--bg-muted)', border: '1px solid var(--border)' }}><div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>{label}</div><div style={{ fontSize: 18, fontWeight: 950, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</div></div>;
const FilterChip = ({ text, active }: { text: string; active?: boolean }) => <span style={{ padding: '7px 11px', borderRadius: 999, background: active ? 'var(--brand-subtle)' : 'var(--bg-surface)', color: active ? 'var(--brand)' : 'var(--text-muted)', border: '1px solid var(--border)', fontSize: 12, fontWeight: 850 }}>{text}</span>;
const CapabilityPill = ({ text }: { text: string }) => <span style={{ fontSize: 11, padding: '5px 8px', borderRadius: 999, background: 'var(--bg-surface)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>{text}</span>;
const PluginBadge = ({ text, active }: { text: string; active?: boolean }) => <span style={{ fontSize: 10, color: active ? 'var(--brand)' : 'var(--text-muted)', background: active ? 'var(--brand-subtle)' : 'var(--bg-muted)', border: '1px solid var(--border)', padding: '3px 7px', borderRadius: 999, fontWeight: 850 }}>{text}</span>;
const WorkbenchWorkspace = (props: any) => {
  const readySources = props.sourceInsights.filter((item: SourceInsight) => [...item.files, ...item.templates, ...item.rules].length > 0).length;
  const sourceScore = Math.round((readySources / Math.max(props.sourceInsights.length, 1)) * 100);
  const actionItems = ['先识别资料来源', '追问缺失规则', '按模板生成成果', '输出来源追溯与人工确认清单'];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '320px minmax(520px, 1fr) 340px', gap: 14, height: '100%', alignItems: 'stretch' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minHeight: 0 }}>
        <Panel title="" icon={Boxes} style={{ overflow: 'auto' }}>
          <SectionHeader icon={Boxes} title="Skill 驱动" desc="选择本次对话要调用的设计能力，预算、说明、清单都用同一个工作台承载。" />
          <SkillSelect skills={props.skills} active={props.activeSkill} setActive={props.setActiveSkillId} />
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <SmallBtn text="优化当前 Skill" onClick={() => props.optimizeSkill(props.activeSkill)} />
            <SmallBtn text="创建新 Skill" onClick={() => props.setMode('builder')} />
          </div>
        </Panel>
        <Panel title="" icon={FileText} style={{ overflow: 'auto', flex: 1, minHeight: 0 }}>
          <SectionHeader icon={FileText} title="资料来源" desc="支持项目管理资料、本机多文件和文件夹一起进入上下文。" />
          <AttachBar activeProject={props.activeProject} projects={props.projects} context={props.context} selectedFiles={props.selectedFiles} setSelectedFiles={props.setSelectedFiles} selectedCount={props.selectedCount} externalResources={props.externalResources} setActiveProject={props.setActiveProject} showPicker={props.showPicker} setShowPicker={props.setShowPicker} pickFiles={props.pickFiles} pickFolder={props.pickFolder} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
            <MetricCard label="项目文件" value={String(props.selectedCount)} />
            <MetricCard label="本机导入" value={String(props.externalResources.length)} />
          </div>
        </Panel>
      </div>
      <Panel title="" icon={MessageSquareText} style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <SectionHeader icon={MessageSquareText} title="AI 设计工作台" desc="像和助理沟通一样描述目标，AI 会先确认资料和规则，再执行生成。" badge={<span style={{ fontSize: 10, fontWeight: 900, color: 'var(--brand)', padding: '5px 9px', borderRadius: 999, background: 'var(--brand-subtle)' }}>{props.activeSkill.name}</span>} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginBottom: 12 }}>
          <MiniInfoCard title="当前能力" items={[props.activeSkill.category, props.activeSkill.outputLabel]} />
          <MiniInfoCard title="资料完整度" items={[sourceScore + '% 已识别', readySources + '/' + props.sourceInsights.length + ' 类资料']} />
          <MiniInfoCard title="执行原则" items={['先问清再生成', '不编造依据']} />
        </div>
        <div style={{ flex: 1, minHeight: 220, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 10, padding: 12, borderRadius: 16, background: 'var(--bg-muted)', border: '1px solid var(--border)' }}>
          {props.messages.map((msg: Msg, index: number) => <div key={index} style={{ alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '82%', padding: '12px 14px', borderRadius: msg.role === 'user' ? '16px 16px 4px 16px' : '16px 16px 16px 4px', background: msg.role === 'user' ? 'var(--brand)' : 'var(--bg-surface)', color: msg.role === 'user' ? '#fff' : 'var(--text-primary)', fontSize: 13, lineHeight: 1.6, boxShadow: 'var(--shadow-sm)' }}>{msg.text}</div>)}
        </div>
        <div style={{ marginTop: 12, padding: 10, borderRadius: 16, background: 'var(--bg-muted)', border: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', gap: 8 }}><input value={props.input} onChange={(event: any) => props.setInput(event.target.value)} onKeyDown={(event: any) => event.key === 'Enter' && props.sendWorkbench()} placeholder="例如：根据已选资料生成预算表，缺少单价先列待确认，不要直接编造……" style={{ flex: 1, borderRadius: 12, border: '1px solid var(--border)', padding: '12px 14px', background: 'var(--bg-surface)', color: 'var(--text-primary)' }} /><button onClick={props.sendWorkbench} style={{ ...primaryBtn, marginTop: 0, minWidth: 84 }}>发送</button></div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            {['做预算', '写设计说明', '整理材料清单'].map(text => <button key={text} onClick={() => props.setInput(text)} style={{ border: '1px solid var(--border)', background: 'var(--bg-surface)', color: 'var(--text-muted)', borderRadius: 999, padding: '6px 10px', fontSize: 11, cursor: 'pointer' }}>{text}</button>)}
          </div>
        </div>
      </Panel>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minHeight: 0 }}>
        <Panel title="" icon={Target}>
          <SectionHeader icon={Target} title="执行路线" desc="工作台每次对话都按可追溯流程推进，避免直接乱出文件。" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{actionItems.map((item, index) => <FlowStep key={item} index={String(index + 1)} title={item} desc={index < 2 ? '生成前置条件' : '成果输出阶段'} active={index === 0 || sourceScore > 40} />)}</div>
        </Panel>
        <Panel title="" icon={BrainCircuit} style={{ flex: 1, overflow: 'auto', minHeight: 0 }}>
          <SectionHeader icon={BrainCircuit} title="资料状态" desc="红/橙色代表需要补充，绿色代表已识别到可用依据。" />
          <InsightGrid insights={props.sourceInsights} />
          <Info title="当前 Skill 规则" items={props.activeSkill.rules.slice(0, 4)} />
        </Panel>
      </div>
    </div>
  );
};

const MetricCard = ({ label, value }: { label: string; value: string }) => <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-muted)', border: '1px solid var(--border)' }}><div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{label}</div><div style={{ fontSize: 20, fontWeight: 950, marginTop: 4 }}>{value}</div></div>;
const BuilderWorkspace = (props: any) => {
  const readyToDraft = props.buildSession.openQuestions.length === 0 && props.buildSession.rounds > 0;
  const hasResearch = props.buildSession.rounds > 0;
  const packageSkill = props.draft ? { id: props.draft.id, name: props.draft.name, category: props.editingSkill?.category || '设计Skill', description: props.draft.description, color: '#06b6d4', outputLabel: props.draft.name + '成果', requiredTools: ['项目资料', 'AI推理', '文件生成'], rules: props.draft.rules } : null;
  const draftButtonEnabled = readyToDraft || !hasResearch;
  return <div style={{ display: 'grid', gridTemplateColumns: 'minmax(480px, 0.96fr) minmax(520px, 1.04fr)', gap: 14, alignItems: 'start' }}>
    <Panel title="" icon={Wand2} style={{ maxHeight: 'calc(100vh - 104px)', overflow: 'auto' }}>
      <SectionHeader icon={Wand2} title={props.editingSkill ? '优化 Skill：' + props.editingSkill.name : '创建 Skill'} desc="先接入资料，再让 AI 调研做法、追问疑点、沉淀规则，最后生成可复用 Skill 包。" badge={<span style={{ fontSize: 10, fontWeight: 900, color: readyToDraft ? 'var(--success)' : '#f59e0b', padding: '5px 9px', borderRadius: 999, background: readyToDraft ? 'rgba(34,197,94,0.1)' : 'rgba(245,158,11,0.1)' }}>{readyToDraft ? '可生成' : '需对齐'}</span>} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10, marginBottom: 14 }}><FlowStep index="1" title="资料" desc="项目/本机多选" active /><FlowStep index="2" title="调研" desc="分析模板规则" active={hasResearch} /><FlowStep index="3" title="对齐" desc="逐轮确认疑点" active={props.buildSession.confirmedFacts.length > 0} /><FlowStep index="4" title="试跑" desc="反馈变规则" active={!!props.draft} /></div>
      <AttachBar activeProject={props.activeProject} projects={props.projects} context={props.context} selectedFiles={props.selectedFiles} setSelectedFiles={props.setSelectedFiles} selectedCount={props.selectedCount} externalResources={props.externalResources} setActiveProject={props.setActiveProject} showPicker={props.showPicker} setShowPicker={props.setShowPicker} pickFiles={props.pickFiles} pickFolder={props.pickFolder} />
      <div style={{ marginTop: 14, padding: 14, borderRadius: 14, backgroundColor: 'var(--bg-muted)', border: '1px solid var(--border)' }}><SectionHeader icon={BrainCircuit} title="资料理解" desc="AI 会把已选项目文件、模板、规则和缺口先拆清楚。" /><InsightGrid insights={props.sourceInsights} /></div>
      <div style={{ marginTop: 14, padding: 14, borderRadius: 14, backgroundColor: 'var(--bg-muted)', border: '1px solid var(--border)' }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}><div><div style={{ fontSize: 13, fontWeight: 900 }}>真实做法 / 目标成果</div><div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>描述日常做法、成果格式、禁忌规则；越具体，Skill 越像你的工作习惯。</div></div><span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>第 {props.buildSession.rounds} 轮</span></div><textarea value={props.builderNotes} onChange={(event: any) => props.setBuilderNotes(event.target.value)} placeholder="例如：我要做通信设计预算；先按项目图纸提工程量，再套公司预算模板；缺少单价不能猜，要列为待确认……" style={{ width: '100%', minHeight: 118, borderRadius: 12, border: '1px solid var(--border)', padding: 12, resize: 'vertical', background: 'var(--bg-surface)', color: 'var(--text-primary)', boxSizing: 'border-box' }} /><div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}><button onClick={props.researchSkill} style={{ ...primaryBtn, marginTop: 0 }}>调研并追问</button><button onClick={() => props.setDraft(props.makeDraft(props.builderNotes, props.editingSkill || props.activeSkill))} title={draftButtonEnabled ? '' : '还有未解决疑点，建议先继续对齐'} style={{ ...primaryBtn, marginTop: 0, background: draftButtonEnabled ? 'var(--brand)' : 'var(--bg-muted)', color: draftButtonEnabled ? '#fff' : 'var(--text-faint)', border: draftButtonEnabled ? 'none' : '1px solid var(--border)' }}>生成/重建 Skill 包</button><button onClick={() => { props.setBuildSession(initialBuildSession); props.setClarifications(''); props.setAlignmentLogs([]); props.setBuilderReply(''); }} style={{ ...primaryBtn, marginTop: 0, background: 'var(--bg-surface)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}>重置对齐</button></div>{props.builderReply && <div style={{ marginTop: 10, padding: 12, borderRadius: 12, background: 'var(--bg-surface)', fontSize: 12, lineHeight: 1.65, color: 'var(--text-muted)' }}>{props.builderReply}</div>}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}><MiniInfoCard title="已确认规则" items={props.buildSession.confirmedFacts.length ? props.buildSession.confirmedFacts : ['先点击“调研并追问”，让 AI 总结已确定做法。']} /><MiniInfoCard title="待确认问题" tone="warn" items={props.buildSession.openQuestions.length ? props.buildSession.openQuestions : ['当前没有阻塞问题，可以进入 Skill 包生成。']} /></div>
      <div style={{ marginTop: 12, padding: 14, borderRadius: 14, backgroundColor: 'var(--bg-muted)', border: '1px solid var(--border)' }}><div style={{ fontSize: 13, fontWeight: 900, marginBottom: 6 }}>继续对齐</div><div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>回答待确认问题，也可以随时补充新文件、新约束、新模板要求。</div><textarea value={props.clarifications} onChange={(event: any) => props.setClarifications(event.target.value)} placeholder="逐条回答疑点，例如：预算按公司 A 模板；税率按最新规则；缺少单价时先空着并标红……" style={{ width: '100%', minHeight: 72, borderRadius: 12, border: '1px solid var(--border)', padding: 10, background: 'var(--bg-surface)', color: 'var(--text-primary)', boxSizing: 'border-box' }} /><button onClick={props.researchSkill} disabled={!props.clarifications.trim()} style={{ ...primaryBtn, background: props.clarifications.trim() ? 'var(--success)' : 'var(--bg-surface)', color: props.clarifications.trim() ? '#fff' : 'var(--text-faint)', border: props.clarifications.trim() ? 'none' : '1px solid var(--border)' }}>提交回答，进入下一轮思考</button>{props.alignmentLogs.slice(0, 3).map((log: SkillAlignmentLog) => <details key={log.id} style={{ marginTop: 8, fontSize: 11 }}><summary>第 {log.round} 轮 · {log.status} · {log.createdAt}</summary><pre style={{ whiteSpace: 'pre-wrap', maxHeight: 120, overflow: 'auto' }}>{log.raw || log.summary}</pre></details>)}</div>
      {props.draft && <div style={{ marginTop: 12, padding: 14, borderRadius: 14, backgroundColor: 'var(--bg-muted)', border: '1px solid var(--border)' }}><SectionHeader icon={Sparkles} title="试跑 / 调教" desc="用当前 Skill 模拟生成成果，把不满意反馈转成稳定规则。" /><pre style={{ ...props.codeStyle, minHeight: 82 }}>{props.trialOutput || '点击试跑后，这里会展示 AI 按当前 Skill 生成成果的过程摘要。'}</pre><button onClick={() => { const output = ['使用 Skill：' + props.draft.name, '资料依据：' + formatSourceInsights(props.sourceInsights), '目标成果：' + (props.draft.outputs || ['成果文件.xlsx']).join('、'), '下一步：请检查格式、字段、缺项和人工确认点。'].join('\n'); props.setTrialOutput(output); }} style={primaryBtn}>试跑当前 Skill</button><textarea value={props.feedback} onChange={(event: any) => props.setFeedback(event.target.value)} placeholder="说明哪里不像你的真实做法，例如字段顺序不对、应该先查哪个表、哪些内容不能自动填……" style={{ width: '100%', minHeight: 70, borderRadius: 12, border: '1px solid var(--border)', padding: 10, marginTop: 10, boxSizing: 'border-box', background: 'var(--bg-surface)', color: 'var(--text-primary)' }} /><button onClick={() => { if (!props.draft || !props.feedback.trim()) return; const rule = props.feedback.includes('必须') || props.feedback.includes('不得') ? props.feedback : '调教规则：' + props.feedback; props.setDraft({ ...props.draft, rules: [...props.draft.rules, rule], skillMd: props.draft.skillMd + '\n\n## 调教记录\n- ' + rule + '\n' }); props.setTuningLog((prev: TuningEntry[]) => [{ id: 'tune-' + Date.now(), feedback: props.feedback, rule, createdAt: new Date().toLocaleString() }, ...prev]); props.setFeedback(''); }} disabled={!props.feedback.trim()} style={{ ...primaryBtn, background: props.feedback.trim() ? 'var(--success)' : 'var(--bg-surface)', color: props.feedback.trim() ? '#fff' : 'var(--text-faint)', border: props.feedback.trim() ? 'none' : '1px solid var(--border)' }}>把反馈沉淀为 Skill 规则</button>{props.tuningLog.slice(0, 3).map((entry: TuningEntry) => <div key={entry.id} style={{ marginTop: 8, fontSize: 11, color: 'var(--text-muted)' }}>已加入：{entry.rule}</div>)}</div>}
    </Panel>
    <Panel title="" icon={FileText} style={{ maxHeight: 'calc(100vh - 104px)', overflow: 'auto' }}><SectionHeader icon={FileText} title="Skill 包预览" desc="正式 Skill 至少包含 SKILL.md、skill.json、workflow.json，可继续扩展 references、templates、scripts。" />{props.draft ? <><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}><MiniInfoCard title="包结构" items={(props.draft.packageFiles || []).map((file: any) => file.path + '：' + file.description)} /><MiniInfoCard title="输出与规则" items={[...(props.draft.outputs || []), ...(props.draft.rules || []).slice(0, 4)]} /></div><pre style={props.codeStyle}>{props.draft.skillMd}</pre><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}><pre style={props.codeStyle}>{props.draft.skillJson}</pre><pre style={props.codeStyle}>{props.draft.workflowJson}</pre></div><div style={{ display: 'flex', gap: 8, marginTop: 10 }}><button onClick={props.saveDraft} style={{ ...primaryBtn, marginTop: 0 }}>{props.editingSkill ? '保存优化版' : '保存 Skill'}</button>{packageSkill && <button onClick={() => props.exportSkill(packageSkill)} style={{ ...primaryBtn, marginTop: 0, background: 'var(--bg-muted)', color: 'var(--text-muted)' }}>导出 Skill</button>}</div></> : <Empty text="完成调研对齐后，这里会生成 SKILL.md、skill.json、workflow.json。" />}</Panel>
  </div>;
};

const Header = ({ mode, setMode }: { mode: HubMode; setMode: (m: HubMode) => void }) => <div style={{ height: 70, borderBottom: '1px solid var(--border)', background: 'var(--bg-surface)', display: 'flex', alignItems: 'center', padding: '0 28px', gap: 10 }}><div style={{ display: 'flex', alignItems: 'center', gap: 10, marginRight: 18 }}><div style={{ padding: 10, borderRadius: 14, background: 'linear-gradient(135deg,#6366f1,#3b82f6)' }}><Zap size={20} color="#fff" /></div><div><div style={{ fontWeight: 950 }}>AIHUB</div><div style={{ fontSize: 10, color: 'var(--success)', fontWeight: 900 }}>READY</div></div></div>{[['workbench','设计工作台'],['skills','Skill库'],['builder','创建Skill'],['artifacts','成果'],['advanced','高级编排']].map(([id, label]) => <button key={id} onClick={() => setMode(id as HubMode)} style={{ border: 'none', background: mode === id ? 'var(--brand-subtle)' : 'transparent', color: mode === id ? 'var(--brand)' : 'var(--text-secondary)', borderRadius: 12, padding: '10px 14px', fontWeight: 900, cursor: 'pointer' }}>{label}</button>)}</div>;
const Panel = ({ title, icon: Icon, children, style }: any) => <div style={{ ...card, padding: 18, ...style }}><div style={{ display: title ? 'flex' : 'none', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: 950, marginBottom: 14 }}><Icon size={18} color="var(--brand)" />{title}</div>{children}</div>;
const Info = ({ title, items }: { title: string; items: string[] }) => <div style={{ marginTop: 12 }}><div style={{ fontSize: 12, fontWeight: 950, marginBottom: 8 }}>{title}</div><div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>{items.map((value, index) => <div key={index} style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>• {value}</div>)}</div></div>;
const SkillSelect = ({ skills, active, setActive }: any) => <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{skills.map((skill: DesignSkill) => <button key={skill.id} onClick={() => setActive(skill.id)} style={{ textAlign: 'left', padding: 11, borderRadius: 14, border: active.id === skill.id ? '1px solid ' + skill.color : '1px solid var(--border)', background: active.id === skill.id ? skill.color + '14' : 'var(--bg-raised)', cursor: 'pointer' }}><div style={{ fontWeight: 900 }}>{skill.name}</div><div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{skill.category}</div></button>)}</div>;
const AttachBar = ({ activeProject, projects, context, selectedFiles, setSelectedFiles, selectedCount, externalResources, setActiveProject, showPicker, setShowPicker, pickFiles, pickFolder }: any) => <div style={{ padding: 12, borderRadius: 16, background: 'var(--bg-muted)', border: '1px solid var(--border-subtle)' }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}><div style={{ fontSize: 12, fontWeight: 900 }}>资料来源：{activeProject?.name || '未选项目'} · 项目文件 {selectedCount} · 本机 {externalResources.length}</div><div style={{ display: 'flex', gap: 6 }}><SmallBtn text="项目" onClick={() => setShowPicker(!showPicker)} /><SmallBtn text="文件" onClick={pickFiles} /><SmallBtn text="文件夹" onClick={pickFolder} /></div></div>{showPicker && <div style={{ display: 'grid', gridTemplateColumns: '210px 1fr', gap: 8, marginTop: 8 }}><div>{projects.map((project: any) => <button key={project.id} onClick={() => { setActiveProject(project); setShowPicker(false); }} style={{ display: 'block', width: '100%', marginBottom: 6, padding: 8, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg-surface)' }}>{project.name}</button>)}</div><div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{context.files.slice(0, 18).map((file: any) => { const key = file.id || file.path || file.name; return <button key={key} onClick={() => setSelectedFiles({ ...selectedFiles, [key]: !selectedFiles[key] })} style={{ padding: '6px 8px', borderRadius: 999, border: selectedFiles[key] ? '1px solid var(--brand)' : '1px solid var(--border)', background: selectedFiles[key] ? 'var(--brand-subtle)' : 'var(--bg-surface)' }}>{file.name || file.original_name || '文件'}</button>; })}</div></div>}</div>;
const SmallBtn = ({ text, onClick }: { text: string; onClick: () => void }) => <button onClick={onClick} style={{ border: '1px solid var(--border)', background: 'var(--bg-raised)', borderRadius: 10, padding: '7px 9px', cursor: 'pointer', fontSize: 12, fontWeight: 850 }}>{text}</button>;
const Empty = ({ text }: { text: string }) => <div style={{ minHeight: 180, border: '1px dashed var(--border)', borderRadius: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}><Bot size={18} /> <span style={{ marginLeft: 8 }}>{text}</span></div>;

const AIHub = () => <ReactFlowProvider><AIHubInner /></ReactFlowProvider>;
export default AIHub;









