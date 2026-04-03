import React, { useEffect } from 'react';
import { useGotongxStore } from '../../store/useGotongxStore';
import { NodeStatus, TaskStatus } from '../../types/gotongx-protocol';

export const GotongxDashboard: React.FC = () => {
  const { nodes, tasks, isConnected, initListeners } = useGotongxStore();

  useEffect(() => {
    initListeners();
    console.log("[Gotongx UI] Mounted live panel connected to Tauri Event stream.");
  }, [initListeners]);

  return (
    <div className="flex flex-col h-full bg-gray-950 border border-gray-800 rounded-xl text-gray-300 font-mono text-sm p-6 w-full max-w-4xl mx-auto shadow-2xl overflow-y-auto overflow-x-hidden">
      {/* 状态看板顶部 */}
      <div className="mb-5 flex items-center justify-between border-b border-gray-800 pb-3">
        <h2 className="text-sm font-bold tracking-tight text-gray-100 uppercase flex items-center space-x-2">
           <span className="text-blue-500 mr-1">⚡</span> GO-TONGX PANEL
        </h2>
        <span className={`px-2 py-0.5 text-[10px] rounded border ${isConnected ? 'bg-green-900 border-green-700 text-green-300' : 'bg-red-950 border-red-900 text-red-500 font-bold'}`}>
          {isConnected ? 'LINKED' : 'OFFLINE'}
        </span>
      </div>

      {/* 网络拓扑阵列 */}
      <div className="mb-6">
        <h3 className="text-gray-500 uppercase tracking-widest text-[10px] mb-3 font-semibold">
           Node Topology Hash
        </h3>
        <div className="flex flex-col gap-2">
            {Object.values(nodes).length === 0 ? (
                <div className="text-gray-700 text-xs italic py-2">0 Nodes detected on Bus.</div>
            ) : Object.values(nodes).map(node => (
                <div key={node.instance_id} className="bg-gray-900 p-2 rounded flex justify-between items-center border border-gray-800 hover:border-gray-600 transition-colors">
                    <div className="truncate pr-2">
                        <div className="text-gray-200 text-xs truncate max-w-[160px] font-medium">{node.instance_id}</div>
                        <div className="text-[9px] text-blue-400 mt-0.5">{node.node_type}</div>
                    </div>
                    <div className={`text-[9px] uppercase font-bold px-1.5 py-0.5 rounded ${
                        node.status === NodeStatus.Online ? 'bg-green-500/10 text-green-400 border border-green-900' :
                        node.status === NodeStatus.Offline ? 'bg-gray-800 text-gray-500 border border-gray-700' : 'bg-yellow-500/10 text-yellow-400 border border-yellow-900'
                    }`}>
                        {node.status}
                    </div>
                </div>
            ))}
        </div>
      </div>

      {/* 实时任务流跟踪 */}
      <div>
        <h3 className="text-gray-500 uppercase tracking-widest text-[10px] mb-3 font-semibold">
            Realtime Pipeline
        </h3>
        <div className="flex flex-col gap-2">
             {Object.values(tasks).length === 0 ? (
                <div className="text-gray-700 text-xs italic py-2">Standing by for dispatches...</div>
            ) : Object.values(tasks).map(task => (
                 <div key={task.task_id} className="bg-gray-900 border border-gray-800 rounded p-2.5">
                     <div className="flex justify-between items-center mb-2">
                         <span className="text-purple-300 truncate text-xs font-semibold max-w-[140px]">{task.action_name}</span>
                         <span className={`uppercase font-bold text-[9px] ${
                             task.status === TaskStatus.Success ? 'text-green-500' :
                             task.status === TaskStatus.Failed ? 'text-red-500' : 'text-yellow-500 animate-pulse'
                         }`}>{task.status}</span>
                     </div>
                     <div className="w-full bg-gray-950 border border-gray-800 rounded-full h-1 mb-2">
                        <div 
                           className={`h-1 rounded-full ${task.status === TaskStatus.Failed ? 'bg-red-600' : (task.status === TaskStatus.Success ? 'bg-green-500' : 'bg-blue-500')}`} 
                           style={{ width: `${Math.max(1, task.progress)}%`, transition: "width 0.3s ease" }}></div>
                     </div>
                     <div className="text-[9px] text-gray-500 flex justify-between font-mono">
                         <span className="truncate w-32 border border-gray-800 px-1 rounded bg-gray-950">ID:{task.task_id.substring(0, 8)}</span>
                         <span>{task.progress}%</span>
                     </div>
                 </div>
            ))}
        </div>
      </div>
    </div>
  );
};
