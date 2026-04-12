import React, { useState, useEffect, useMemo } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useTemplateStore } from '../store/useTemplateStore';
import { 
  Database, Search, Key, FileText, Network, Plus, Activity, Upload, Loader2, FileUp
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { open } from '@tauri-apps/plugin-dialog';
import { listen } from '@tauri-apps/api/event';
import { extractTextFromFilePath } from '../utils/documentParser';

import { KnowledgeGraph } from './unified_db/KnowledgeGraph';
import { ZenEditor } from './unified_db/ZenEditor';

type CommonInfoRecord = {
    id: string;
    key: string;
    value: string;
    category?: string | null;
    ai_structured?: string | null;
    remarks?: string | null;
};

class ErrorBoundary extends React.Component<{children: React.ReactNode}, {hasError: boolean, error: Error | null}> {
    constructor(props: any) { super(props); this.state = { hasError: false, error: null }; }
    static getDerivedStateFromError(error: Error) { return { hasError: true, error }; }
    render() {
        if (this.state.hasError) {
            return <div style={{padding: 40, color: 'red'}}>
                <h1>UI Runtime Crash Error</h1>
                <pre>{this.state.error?.toString()}</pre>
                <pre>{this.state.error?.stack}</pre>
            </div>;
        }
        return this.props.children;
    }
}

const UnifiedDatabaseManagerInner: React.FC = () => {
    // ---- 1. Data Sources ----
    const templates = useTemplateStore(state => state.templates);

    const [commonInfos, setCommonInfos] = useState<CommonInfoRecord[]>([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedItem, setSelectedItem] = useState<any>(null); // selected asset
    const [viewMode, setViewMode] = useState<'editor' | 'graph'>('editor');
    
    // Quick Add Modal State
    const [isAdding, setIsAdding] = useState(false);
    const [newAtom, setNewAtom] = useState({ key: '', value: '', remarks: '' });

    // Document Import State
    const [isImporting, setIsImporting] = useState(false);
    const [importStatus, setImportStatus] = useState('');

    const fetchCommonInfo = async () => {
        try {
            const data: CommonInfoRecord[] = await invoke('list_common_info');
            setCommonInfos(data);
        } catch (e) {
            console.error("Failed to load generic info database", e);
        }
    };

    const fetchTemplates = async () => {
        try {
            const data: any[] = await invoke('list_templates');
            useTemplateStore.getState().setTemplates(data);
        } catch (e) {
            console.error("Failed to load templates", e);
        }
    };

    useEffect(() => {
        fetchCommonInfo();
        fetchTemplates();
        
        let unlisten: () => void;
        const setupDropListener = async () => {
            unlisten = await listen('tauri://drop', async (event: any) => {
                const paths = event.payload?.paths;
                if (paths && paths.length > 0) {
                    await processImportDocuments(paths);
                }
            });
        };
        setupDropListener();

        return () => {
            if (unlisten) unlisten();
        };
    }, []);

    // ---- 2. Unified Asset Pool ----
    const unifiedAssets = useMemo(() => {
        const assets: any[] = [];
        (templates || []).forEach(t => {
            assets.push({
                _id: t.id,
                _type: 'template',
                title: t.name || t.file_name || '未命名',
                category: t.label || t.category || '未分类模板',
                raw_data: t
            });
        });

        (commonInfos || []).forEach(c => {
            assets.push({
                _id: String(c.id),
                _type: 'variable',
                title: c.key || '未命名',
                category: c.category || '变量词典',
                raw_data: c
            });
        });

        return assets;
    }, [templates, commonInfos]);

    const filteredAssets = useMemo(() => {
        if (!searchQuery) return unifiedAssets;
        return unifiedAssets.filter(a => 
            (a.title || '').toLowerCase().includes(searchQuery.toLowerCase()) || 
            (a.category || '').toLowerCase().includes(searchQuery.toLowerCase())
        );
    }, [unifiedAssets, searchQuery]);

    // Handle Quick Add Atom
    const handleSaveAtom = async () => {
        if (!newAtom.key || !newAtom.value) return;
        try {
            await invoke('update_common_info', {
                key: newAtom.key,
                value: newAtom.value,
                remarks: newAtom.remarks || null,
                infoType: 'text',
                filePath: null,
                url: null,
                category: '快捷字典',
                aiStructured: null
            });
            setIsAdding(false);
            setNewAtom({ key: '', value: '', remarks: '' });
            fetchCommonInfo();
        } catch (e) {
            alert("创建失败: " + e);
        }
    };

    // Handle Document Processing logic
    const processImportDocuments = async (paths: string[]) => {
        setIsImporting(true);
        try {
            for (const path of paths) {
                const fileName = path.split(/[\\/]/).pop() || path;
                setImportStatus(`解析 ${fileName}...`);
                
                // 1. 入库基础记录（无论解析是否成功都必须在界面显示）
                setImportStatus(`构建 ${fileName} 资产...`);
                await invoke('create_template', {
                    name: fileName,
                    stage: '知识资产',
                    label: '长文文档',
                    namePattern: null,
                    sourceFilePath: path
                });

                // 获取刚才插入的模板
                const currentTemplates: any[] = await invoke('list_templates');
                const newTpl = currentTemplates.find(t => t.name === fileName && t.source_file_path === path);
                if (!newTpl) continue;

                // 2. 本地硬解提取
                let rawText = '';
                let parseErrorMsg = '';
                try {
                    rawText = await extractTextFromFilePath(path) || '';
                } catch (err: any) {
                    console.error('Extraction hard crash', err);
                    parseErrorMsg = err?.message || String(err);
                }

                if (!rawText) {
                    console.warn(`Could not extract text from ${fileName}`);
                    await invoke('update_template_structured', {
                        id: newTpl.id,
                        aiStructured: `> [!WARNING]\n> 文件解析失败：暂不支持该格式或读取时发生异常。\n\n**原始错误：**\n\`\`\`\n${parseErrorMsg}\n\`\`\`\n\n原文件路径：${path}\n\n建议排查 PDF.js Worker 或文件完整性。`
                    });
                    continue;
                }

                // 3. 拦截：如果是 PDF，由于底层 Python 侧车已经完美转为结构化 MD，直接存库，零 Token 消耗
                if (path.toLowerCase().endsWith('.pdf')) {
                    setImportStatus(`存储无损长文: ${fileName}...`);
                    await invoke('update_template_structured', {
                        id: newTpl.id,
                        aiStructured: rawText
                    });
                    continue;
                }

                // 4. 其他普通文件：AI 降维转 MD
                setImportStatus(`AI 洗稿降维中: ${fileName}...`);
                const prompt = `你是知识库结构清洗专家。请将以下从本地硬解抽取的长文本，清洗转换为排版优雅的纯 Markdown 格式。
要求：
- 严格保留所有的核心技术参数、条款。
- 修复换行、乱码，梳理为带有层级标题（# / ##）和列表（-）的结构。
- 直接输出 Markdown 源码，不要任何开头问候语。

提取的原文：
${rawText.substring(0, 8000)} // 截断防爆`;

                const res: string = await invoke('chat_with_ai', { req: { prompt, module: 'general' } });
                
                // 5. 存储 MD 真身
                await invoke('update_template_structured', {
                    id: newTpl.id,
                    aiStructured: res
                });
            }
            
            setImportStatus('');
            setIsImporting(false);
            await fetchTemplates(); // Refresh UI
            
        } catch (e) {
            alert("导入流程因异常中止: " + e);
            setIsImporting(false);
        }
    };

    // Handle Document Import via Dialog
    const handleImportDocument = async () => {
        try {
            const selected = await open({
                multiple: true,
                title: '导入规范、手册或长文档',
                filters: [{ name: '文档', extensions: ['pdf', 'doc', 'docx', 'txt', 'md'] }]
            });
            if (!selected) return;
            const paths = Array.isArray(selected) ? selected : [selected];
            await processImportDocuments(paths);
        } catch (e) {
            alert("导入流程因异常中止: " + e);
            setIsImporting(false);
        }
    };

    return (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-root)', color: 'var(--text-primary)', height: '100%', overflow: 'hidden' }}>
            
            {/* ====== HEADER ====== */}
            <header style={{ 
                height: 64, display: 'flex', alignItems: 'center', justifyContent: 'space-between', 
                padding: '0 24px', borderBottom: '1px solid var(--border)', background: 'var(--bg-surface)' 
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ padding: 8, background: 'rgba(139,92,246,0.1)', borderRadius: 10 }}>
                        <Database size={20} style={{ color: '#8B5CF6' }} />
                    </div>
                    <div>
                        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, letterSpacing: '-0.01em' }}>MDAG 知识网络管理矩阵</h2>
                        <div style={{ fontSize: 11, color: 'var(--text-faint)', fontWeight: 700 }}>
                            已贯通 {templates.length} 份文档域与 {commonInfos.length} 项字典域
                        </div>
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    {isImporting && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: 'var(--brand)' }}>
                            <Loader2 size={12} style={{ animation: 'spin 1s linear infinite' }} />
                            {importStatus}
                        </div>
                    )}
                    
                    <button 
                        onClick={handleImportDocument}
                        disabled={isImporting}
                        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: '1px solid var(--border)', backgroundColor: 'transparent', color: 'var(--text-secondary)', fontWeight: 700, fontSize: 12, cursor: isImporting ? 'wait' : 'pointer', transition: 'var(--transition)' }}
                        onMouseEnter={e => !isImporting && (e.currentTarget.style.backgroundColor = 'var(--bg-muted)')}
                        onMouseLeave={e => !isImporting && (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                        <FileUp size={14} /> 引入浩瀚文库
                    </button>

                    <button 
                        onClick={() => setIsAdding(true)}
                        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 10, border: 'none', backgroundColor: 'var(--brand)', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer', transition: 'var(--transition)' }}
                    >
                        <Plus size={14} /> 铸造核心词条
                    </button>
                    
                    <div style={{ display: 'flex', background: 'var(--bg-muted)', padding: 4, borderRadius: 12, border: '1px solid var(--border)' }}>
                        <button 
                            onClick={() => { setViewMode('editor'); if(selectedItem) setSelectedItem(null); }}
                            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: 'none', background: viewMode === 'editor' && !selectedItem ? 'var(--bg-surface)' : 'transparent', color: viewMode === 'editor' && !selectedItem ? 'var(--text-primary)' : 'var(--text-muted)', fontWeight: 600, fontSize: 12, cursor: 'pointer', transition: 'all 0.2s', boxShadow: viewMode === 'editor' && !selectedItem ? '0 2px 8px rgba(0,0,0,0.1)' : 'none' }}
                        >
                            <FileText size={14} /> 万物列表
                        </button>
                        <button 
                            onClick={() => setViewMode('graph')}
                            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: 'none', background: viewMode === 'graph' ? 'var(--bg-surface)' : 'transparent', color: viewMode === 'graph' ? '#A78BFA' : 'var(--text-muted)', fontWeight: 600, fontSize: 12, cursor: 'pointer', transition: 'all 0.2s', boxShadow: viewMode === 'graph' ? '0 2px 8px rgba(0,0,0,0.1)' : 'none' }}
                        >
                            <Network size={14} /> 溯源星空图
                        </button>
                    </div>
                </div>
            </header>

            {/* ====== MAIN WORKSPACE ====== */}
            <div style={{ flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>
                
                {/* LEFT: Explorer (Always visible in list/editor, hidden in pure graph if we wanted, but let's keep it visible) */}
                <div style={{ 
                    width: 320, background: 'var(--bg-surface)', borderRight: '1px solid var(--border)', 
                    display: 'flex', flexDirection: 'column', zIndex: 10
                }}>
                    <div style={{ padding: 16 }}>
                        <div style={{ position: 'relative' }}>
                            <Search size={14} color="var(--text-faint)" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
                            <input 
                                type="text" placeholder="探索规范与词条..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                                style={{ width: '100%', padding: '10px 12px 10px 34px', background: 'var(--input-bg)', border: '1.5px solid var(--border)', borderRadius: 10, color: 'var(--text-primary)', fontSize: 13, outline: 'none', boxSizing: 'border-box', transition: 'var(--transition)' }}
                                onFocus={e => e.target.style.borderColor = 'var(--brand)'}
                                onBlur={e => e.target.style.borderColor = 'var(--border)'}
                            />
                        </div>
                    </div>

                    <div className="custom-scrollbar" style={{ flex: 1, overflowY: 'auto', padding: '0 12px 16px 12px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {filteredAssets.map(asset => {
                            const isSelected = selectedItem?._id === asset._id;
                            return (
                                <div 
                                    key={asset._id}
                                    onClick={() => { setSelectedItem(asset); setViewMode('editor'); }}
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10, cursor: 'pointer',
                                        background: isSelected ? (asset._type === 'variable' ? 'rgba(16,185,129,0.1)' : 'rgba(99,102,241,0.1)') : 'transparent',
                                        border: '1px solid', borderColor: isSelected ? (asset._type === 'variable' ? 'rgba(16,185,129,0.3)' : 'rgba(99,102,241,0.3)') : 'transparent',
                                        transition: 'all 0.1s'
                                    }}
                                    onMouseEnter={e => {if(!isSelected) e.currentTarget.style.background = 'var(--bg-muted)'}}
                                    onMouseLeave={e => {if(!isSelected) e.currentTarget.style.background = 'transparent'}}
                                >
                                    <div style={{ color: asset._type === 'variable' ? '#10B981' : '#6366F1' }}>
                                        {asset._type === 'variable' ? <Hash size={16}/> : <FileText size={16}/>}
                                    </div>
                                    <div style={{ flex: 1, overflow: 'hidden' }}>
                                        <div style={{ fontSize: 13, fontWeight: isSelected ? 800 : 600, color: isSelected ? (asset._type === 'variable' ? '#34D399' : '#818CF8') : 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                            {asset.title}
                                        </div>
                                    </div>
                                    <div style={{ fontSize: 10, color: 'var(--text-faint)', fontWeight: 700, padding: '2px 6px', background: 'var(--bg-subtle)', borderRadius: 6 }}>
                                        {asset._type === 'variable' ? '词条' : '规范'}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* RIGHT: Content Area */}
                <div style={{ flex: 1, backgroundColor: 'var(--bg-root)', position: 'relative', overflow: 'hidden' }}>
                    <AnimatePresence mode="wait">
                        {viewMode === 'graph' ? (
                            <motion.div key="graph" style={{ width: '100%', height: '100%' }}>
                                <KnowledgeGraph 
                                    assets={unifiedAssets} 
                                    commonInfos={commonInfos} 
                                    onNodeClick={(asset) => {
                                        setSelectedItem(asset);
                                        setViewMode('editor');
                                    }} 
                                />
                            </motion.div>
                        ) : selectedItem ? (
                            <motion.div key="editor" style={{ width: '100%', height: '100%', overflowY: 'auto' }} className="custom-scrollbar">
                                <ZenEditor 
                                    item={selectedItem} 
                                    commonInfos={commonInfos} 
                                    onNavigate={(asset) => setSelectedItem(asset)}
                                    onBack={() => setSelectedItem(null)}
                                />
                            </motion.div>
                        ) : (
                            <motion.div key="empty" 
                                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                                style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-faint)' }}
                            >
                                <Database size={64} style={{ opacity: 0.1, marginBottom: 24 }} />
                                <h3 style={{ margin: 0, fontSize: 24, fontWeight: 900, color: 'var(--text-muted)' }}>全息知识引擎已就绪</h3>
                                <p style={{ marginTop: 12, fontSize: 14 }}>从左侧选择任何规范或词条，或点击上方「溯源星空图」总揽全局。</p>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </div>

            {/* Quick Add Modal */}
            {isAdding && (
                <div style={{ position: 'fixed', inset: 0, zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--modal-bg)', backdropFilter: 'blur(8px)' }}>
                    <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                        style={{ width: 440, background: 'var(--bg-surface)', borderRadius: 24, border: '1px solid var(--border)', padding: 32, boxShadow: 'var(--shadow-lg)' }}
                    >
                        <h3 style={{ margin: '0 0 24px 0', fontSize: 20, fontWeight: 900, color: 'var(--text-primary)' }}>铸造新核心词条</h3>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                            <div>
                                <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: 'var(--text-faint)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.1em' }}>索引口令 (Key)</label>
                                <input value={newAtom.key} onChange={e => setNewAtom({...newAtom, key: e.target.value})} style={{ width: '100%', padding: '12px 14px', background: 'var(--input-bg)', border: '1.5px solid var(--border)', borderRadius: 12, color: 'var(--text-primary)', outline: 'none', transition: 'all 0.2s', boxSizing: 'border-box' }} placeholder="如: 二期工程验收标准..." onFocus={e => e.target.style.borderColor='var(--brand)'} onBlur={e => e.target.style.borderColor='var(--border)'}/>
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: 'var(--text-faint)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.1em' }}>长释义 (Value/Content)</label>
                                <textarea value={newAtom.value} onChange={e => setNewAtom({...newAtom, value: e.target.value})} style={{ width: '100%', height: 100, resize: 'none', padding: '12px 14px', background: 'var(--input-bg)', border: '1.5px solid var(--border)', borderRadius: 12, color: 'var(--text-primary)', outline: 'none', transition: 'all 0.2s', boxSizing: 'border-box', fontFamily: 'inherit' }} placeholder="详细描述该原子的内容..." onFocus={e => e.target.style.borderColor='var(--brand)'} onBlur={e => e.target.style.borderColor='var(--border)'}/>
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: 'var(--text-faint)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.1em' }}>备注 (Optional)</label>
                                <input value={newAtom.remarks} onChange={e => setNewAtom({...newAtom, remarks: e.target.value})} style={{ width: '100%', padding: '12px 14px', background: 'var(--input-bg)', border: '1.5px solid var(--border)', borderRadius: 12, color: 'var(--text-primary)', outline: 'none', transition: 'all 0.2s', boxSizing: 'border-box' }} onFocus={e => e.target.style.borderColor='var(--brand)'} onBlur={e => e.target.style.borderColor='var(--border)'}/>
                            </div>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 32 }}>
                            <button onClick={() => setIsAdding(false)} style={{ padding: '10px 20px', borderRadius: 12, border: 'none', background: 'transparent', color: 'var(--text-muted)', fontWeight: 700, cursor: 'pointer' }}>取消</button>
                            <button onClick={handleSaveAtom} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '10px 20px', borderRadius: 12, border: 'none', background: 'var(--brand)', color: '#fff', fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 12px rgba(37,99,235,0.3)' }}><Activity size={16}/> 熔铸刻录</button>
                        </div>
                    </motion.div>
                </div>
            )}
        </div>
    );
};

export const UnifiedDatabaseManager = () => <ErrorBoundary><UnifiedDatabaseManagerInner /></ErrorBoundary>;
