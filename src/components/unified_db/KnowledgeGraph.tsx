import React, { useEffect } from 'react';
import { ReactFlow, Background, Controls, useNodesState, useEdgesState, MarkerType } from '@xyflow/react';
import type { Node, Edge } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { motion } from 'framer-motion';

interface KnowledgeGraphProps {
    assets: any[];
    commonInfos: any[];
    onNodeClick: (asset: any) => void;
}

export const KnowledgeGraph: React.FC<KnowledgeGraphProps> = ({ assets, commonInfos, onNodeClick }) => {
    const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

    useEffect(() => {
        // Build graph from assets
        const newNodes: Node[] = [];
        const newEdges: Edge[] = [];

        // Circle or simple random layout
        const radius = 300;
        const centerX = 400;
        const centerY = 300;

        let varCount = 0;
        let tempCount = 0;

        assets.forEach((asset, i) => {
            const angle = (i / assets.length) * 2 * Math.PI;
            
            // Put variables slightly closer to center, templates outside
            const r = asset._type === 'variable' ? radius * 0.4 : radius;
            const x = centerX + r * Math.cos(angle) + (Math.random() * 50 - 25);
            const y = centerY + r * Math.sin(angle) + (Math.random() * 50 - 25);

            newNodes.push({
                id: String(asset._id),
                position: { x, y },
                data: {
                    label: (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%' }}>
                            <div style={{ fontSize: 10, color: asset._type === 'variable' ? '#10B981' : '#6366F1', fontWeight: 800 }}>
                                {asset._type === 'variable' ? 'Atom' : 'Doc'}
                            </div>
                            <div style={{ fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 100 }}>
                                {asset.title}
                            </div>
                        </div>
                    ),
                    asset: asset
                },
                style: {
                    background: asset._type === 'variable' ? 'rgba(16,185,129,0.1)' : 'rgba(99,102,241,0.1)',
                    border: `1px solid ${asset._type === 'variable' ? '#10B981' : '#6366F1'}`,
                    borderRadius: asset._type === 'variable' ? '50%' : '8px',
                    width: asset._type === 'variable' ? 80 : 120,
                    height: asset._type === 'variable' ? 80 : 60,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#F8FAFC',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
                    cursor: 'pointer'
                }
            });

            // If it's a template, check if it contains any commonInfo keys
            if (asset._type === 'template') {
                const text = asset.raw_data.ai_structured || asset.raw_data.ai_summary || asset.raw_data.ai_raw_text || '';
                if (text && typeof text === 'string') {
                    commonInfos.forEach(info => {
                        if (!info.key) return;
                        if (text.includes(info.key)) {
                            newEdges.push({
                                id: `e-${asset._id}-${info.id}`,
                                source: String(asset._id),
                                target: String(info.id),
                                animated: true,
                                style: { stroke: 'rgba(139,92,246,0.6)', strokeWidth: 1.5 },
                                markerEnd: {
                                    type: MarkerType.ArrowClosed,
                                    color: 'rgba(139,92,246,0.6)',
                                }
                            });
                        }
                    });
                }
            }
        });

        setNodes(newNodes);
        setEdges(newEdges);
    }, [assets, commonInfos, setNodes, setEdges]);

    return (
        <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5 }}
            style={{ width: '100%', height: '100%', backgroundColor: 'transparent' }}
        >
            <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onNodeClick={(_, node) => onNodeClick(node.data.asset)}
                fitView
                proOptions={{ hideAttribution: true }}
            >
                <Background color="#334155" gap={20} size={1} />
                <Controls style={{ background: '#1E293B', border: '1px solid #334155', fill: '#CBD5E1' }} />
            </ReactFlow>
        </motion.div>
    );
};
