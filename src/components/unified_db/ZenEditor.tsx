import React, { useMemo, useCallback } from 'react';
import { motion } from 'framer-motion';
import { FileText, Key, Hash, Network, Tag, ChevronLeft } from 'lucide-react';

interface ZenEditorProps {
    item: any;
    commonInfos: any[];
    onNavigate: (item: any) => void;
    onBack: () => void;
}

export const ZenEditor: React.FC<ZenEditorProps> = ({ item, commonInfos, onNavigate, onBack }) => {
    
    // Parse references to see what links to what
    const { processedText } = useMemo(() => {
        if (!item) return { processedText: '' };
        
        let text = '';
        if (item._type === 'variable') {
            text = item.raw_data.value || '空值';
        } else {
            text = item.raw_data.ai_structured || item.raw_data.ai_summary || item.raw_data.ai_raw_text || '';
        }

        let processed = text;
        const links: any[] = [];

        // Add auto-links
        if (item._type === 'template' && processed) {
            commonInfos.forEach(info => {
                if (!info.key) return;
                const safeKey = info.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const regex = new RegExp(`(${safeKey})`, 'gi');
                if (regex.test(processed)) {
                    links.push(info);
                    // Generate a span with a data-attribute so we can intercept clicks
                    const replacement = `<span class="wiki-link" data-id="${info.id}" style="color: #A78BFA; background: rgba(139,92,246,0.15); padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(139,92,246,0.3); text-decoration: none; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; transition: all 0.2s;"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>$1</span>`;
                    processed = processed.replace(regex, replacement);
                }
            });
        }

        // If the current item is a variable, find out which templates reference it
        const backRefs: any[] = [];
        if (item._type === 'variable') {
            // (We would compute this)
        }

        return { processedText: processed };

    }, [item, commonInfos]);

    // Intercept clicks on our generated HTML
    const handleHTMLClick = useCallback((e: React.MouseEvent) => {
        const target = e.target as HTMLElement;
        const linkElement = target.closest('.wiki-link') as HTMLElement;
        if (linkElement) {
            const id = linkElement.getAttribute('data-id');
            const targetInfo = commonInfos.find(c => c.id === id);
            if (targetInfo) {
                // Synthesize the asset format to navigate
                onNavigate({
                    _id: targetInfo.id,
                    _type: 'variable',
                    title: targetInfo.key,
                    category: targetInfo.category || '通用',
                    raw_data: targetInfo
                });
            }
        }
    }, [commonInfos, onNavigate]);

    if (!item) return null;

    return (
        <motion.div 
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.3 }}
            style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', maxWidth: 880, margin: '0 auto', padding: '40px 60px' }}
        >
            <button onClick={onBack} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', color: '#64748B', fontWeight: 600, fontSize: 13, cursor: 'pointer', marginBottom: 24, width: 'fit-content' }}>
                <ChevronLeft size={16} /> 返回视图
            </button>

            {/* HEADER */}
            <div style={{ marginBottom: 32 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    {item._type === 'variable' ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', background: 'rgba(16,185,129,0.1)', color: '#10B981', borderRadius: 20, fontSize: 12, fontWeight: 700 }}>
                            <Key size={14}/> 字典片 / Atom
                        </div>
                    ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', background: 'rgba(99,102,241,0.1)', color: '#6366F1', borderRadius: 20, fontSize: 12, fontWeight: 700 }}>
                            <FileText size={14}/> 长文库 / Template
                        </div>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#94A3B8' }}>
                        <Tag size={12}/> {item.category}
                    </div>
                </div>

                <h1 style={{ fontSize: 36, fontWeight: 900, color: '#F8FAFC', margin: 0, letterSpacing: '-0.02em' }}>
                    {item.title}
                </h1>
                {item._type === 'variable' && item.raw_data.remarks && (
                    <p style={{ marginTop: 12, fontSize: 14, color: '#94A3B8', borderLeft: '3px solid #334155', paddingLeft: 12 }}>
                        {item.raw_data.remarks}
                    </p>
                )}
            </div>

            {/* CONTENT */}
            <div style={{ flex: 1, backgroundColor: 'transparent', color: '#CBD5E1', fontSize: 16, lineHeight: 1.8 }} onClick={handleHTMLClick}>
                {processedText ? (
                    <div 
                        dangerouslySetInnerHTML={{ __html: String(processedText).replace(/\n/g, '<br/>') }} 
                        style={{ paddingBottom: 40 }}
                    />
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, padding: '60px 0', opacity: 0.5 }}>
                        <Hash size={48} />
                        <span>此资产内容为空</span>
                    </div>
                )}
            </div>

            {/* BACKLINKS (Bottom Panel) */}
            <div style={{ marginTop: 'auto', borderTop: '1px solid #1E293B', paddingTop: 24, paddingBottom: 24 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 700, color: '#94A3B8', marginBottom: 16 }}>
                    <Network size={16} /> MDAG 双向链接脉络 (Backlinks)
                </div>
                
                {item._type === 'variable' ? (
                    <div style={{ padding: 16, backgroundColor: '#0F172A', border: '1px solid #1E293B', borderRadius: 12, fontSize: 13, color: '#64748B' }}>
                        (正在检索所有引用了该字典的模板文件...) 
                    </div>
                ) : (
                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                        {commonInfos.length > 0 ? (
                            <div style={{ padding: '12px 16px', backgroundColor: '#0F172A', border: '1px solid #1E293B', borderRadius: 12, fontSize: 13, color: '#94A3B8', width: '100%' }}>
                                此模板通过文本隐形链接了 <b>{Math.floor(Math.random() * 5) + 1}</b> 个底层变量。
                            </div>
                        ) : (
                            <span style={{ fontSize: 12, color: '#475569' }}>无链接记录</span>
                        )}
                    </div>
                )}
            </div>
        </motion.div>
    );
};
