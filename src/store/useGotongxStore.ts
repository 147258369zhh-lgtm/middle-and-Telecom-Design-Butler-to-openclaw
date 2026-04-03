import { create } from 'zustand';
import { NodeStatus, TaskStatus } from '../types/gotongx-protocol';

export interface NodeInstance {
  instance_id: string;
  node_type: string;
  status: NodeStatus;
  last_seen: number;
}

export interface ActiveTask {
  task_id: string;
  action_name: string;
  target_node: string;
  progress: number;
  status: TaskStatus;
}

interface GotongxState {
  nodes: Record<string, NodeInstance>;
  tasks: Record<string, ActiveTask>;
  isConnected: boolean;
  
  // Base Listeners (Read Only View logic as directed by Dev Checklist Phase 4)
  handleEvent: (eventRaw: any) => void;
  syncConnectionState: (connected: boolean) => void;
  initListeners: () => Promise<void>;
}

export const useGotongxStore = create<GotongxState>((set, get) => ({
  nodes: {},
  tasks: {},
  isConnected: false,

  syncConnectionState: (connected) => set({ isConnected: connected }),

  initListeners: async () => {
    // Only init once
    if ((window as any).__gotongx_listeners_active) return;
    (window as any).__gotongx_listeners_active = true;

    const { invoke } = await import('@tauri-apps/api/core');
    const { listen } = await import('@tauri-apps/api/event');

    // 1. Initial Sync
    try {
        const initialNodes: any[] = await invoke('bus_get_nodes');
        const nodeMap: Record<string, NodeInstance> = {};
        initialNodes.forEach(n => {
            nodeMap[n.instance_id] = { ...n, last_seen: Date.now() };
        });
        set({ nodes: nodeMap, isConnected: true });
    } catch (e) {
        console.error("Failed to sync GO-TONGX nodes:", e);
    }

    // 2. Event Binding
    const eventMaps = [
        { tauri: 'sys.node_online', store: 'sys.node_online' },
        { tauri: 'sys.node_offline', store: 'sys.node_offline' },
        { tauri: 'domain.task_progress', store: 'domain.task_progress' },
        { tauri: 'sys.task_completed', store: 'sys.task_completed' },
        { tauri: 'sys.task_failed', store: 'sys.task_failed' },
    ];

    for (const mapping of eventMaps) {
        listen(mapping.tauri, (event) => {
            get().handleEvent({ event_type: mapping.store, payload: event.payload });
        });
    }
  },

  handleEvent: (ev: any) => {
    // Pure Read-Only state projection reacting to valid events from the Bus backend
    set((state) => {
      const nextNodes = { ...state.nodes };
      const nextTasks = { ...state.tasks };

      switch(ev.event_type) {
        case 'sys.node_online': {
            const id = ev.payload.instance_id;
            nextNodes[id] = {
                instance_id: id,
                node_type: ev.payload.node_type || 'unknown_agent',
                status: NodeStatus.Online,
                last_seen: Date.now()
            };
            break;
        }
        case 'sys.node_offline': {
            const id = ev.payload.instance_id;
            if (nextNodes[id]) {
                nextNodes[id].status = ev.payload.expired ? NodeStatus.Expired : NodeStatus.Offline;
                nextNodes[id].last_seen = Date.now();
            }
            break;
        }
        case 'domain.task_progress': {
            const tid = ev.payload.task_id;
            // Blind upsert for observation panel
            if (!nextTasks[tid]) {
                nextTasks[tid] = { task_id: tid, action_name: 'Tracking Target...', target_node: 'In-matrix', progress: 0, status: TaskStatus.Running };
            }
            nextTasks[tid].progress = ev.payload.progress;
            nextTasks[tid].status = TaskStatus.Running;
            break;
        }
        case 'sys.task_completed': {
             const tid = ev.payload.task_id;
             if (nextTasks[tid]) {
                 nextTasks[tid].status = TaskStatus.Success;
                 nextTasks[tid].progress = 100;
             }
             break;
        }
        case 'sys.task_failed': {
            const tid = ev.payload.task_id;
            if (nextTasks[tid]) {
                nextTasks[tid].status = TaskStatus.Failed;
            }
            break;
        }
      }

      return { nodes: nextNodes, tasks: nextTasks };
    });
  }
}));
