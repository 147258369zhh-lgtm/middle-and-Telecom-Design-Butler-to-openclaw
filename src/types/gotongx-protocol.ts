/**
 * GO-TONGX Middle Layer Core Protocol (v1.0 MVP Baseline)
 * This file contains strictly typed TS interfaces for internal core operations.
 */

// 1. Core Enumerations

export enum NodeStatus {
  Registering = 'registering',
  Online = 'online',
  Degraded = 'degraded',
  Expired = 'expired',
  Offline = 'offline',
}

export enum ConfirmationMode {
  None = 'none',
  UserRequired = 'user_required',
  PolicyBased = 'policy_based',
  AdminRequired = 'admin_required',
}

export enum TaskStatus {
  Pending = 'pending',
  Running = 'running',
  Paused = 'paused',
  Canceled = 'canceled',
  Success = 'success',
  Failed = 'failed',
}

export enum EventScope {
  System = 'system',
  Domain = 'domain',
}

// 2. Static Dictionaries

export const ProtocolErrorCodes = {
  // JSON-RPC 2.0 Base
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
  
  // Custom Guard & Auth (-32000 ~ -32099)
  PermissionDenied: -32001,
  InvalidBusToken: -32002,
  
  // Discovery & Routing (-32100 ~ -32199)
  TargetNodeNotFound: -32101,
  NodeDegraded: -32102,
  
  // Task & Logic Execution (-32200 ~ -32299)
  ActionTimeout: -32201,
  ResourceInvalid: -32202,
} as const;

export type ErrorCodeKeys = keyof typeof ProtocolErrorCodes;
export type ErrorCodeValues = typeof ProtocolErrorCodes[ErrorCodeKeys];

// 3. Schema Definitions

export interface AppManifest {
  app_id: string;
  instance_id: string;
  instance_label?: string; 
  node_type: string;
  status: NodeStatus;
  protocol_version: string;
  sdk_version: string;
  lease_ttl_ms: number;
  actions_version: string;
}

export interface ContextSelection {
  selection_type: string;
  selection_ref: string;
  summary?: string;
  [key: string]: any; 
}

export interface ContextNode {
  workspace_ref: string;
  document?: {
    ref: string;
    name: string;
  };
  mode: string;
  selection: ContextSelection;
  contextual_actions: string[];
  active_tasks: string[];
}

export interface ActionSchema {
  action_name: string;
  description: string;
  input_schema: any; 
  output_schema: any;
  risk_level: 'low' | 'medium' | 'high' | 'critical';
  confirmation_mode: ConfirmationMode;
  supports_cancel: boolean;
  supports_stream: boolean;
  timeout_hint_ms: number; // in milliseconds
}

// 4. RPC Envelope Interfaces

export interface RpcRequest<TParams = any> {
  jsonrpc: '2.0';
  id: string | number;
  method: string;
  params?: TParams;
}

export interface RpcSyncSuccessResult<TInfo = any> {
  status: 'completed';
  [key: string]: any; 
}

export interface RpcAsyncTicketResult {
  accepted: true;
  task_id: string;
}

export interface RpcError {
  code: number;
  message: string;
  data?: any;
}

export interface RpcResponse<TResult = any> {
  jsonrpc: '2.0';
  id: string | number;
  result?: TResult | RpcSyncSuccessResult | RpcAsyncTicketResult;
  error?: RpcError;
}

// 5. Tracking & Observability Interfaces

export interface TaskSchema {
  task_id: string;
  action_name: string;
  caller_id: string;
  status: TaskStatus;
  phase?: string;
  progress?: number; 
  error?: any;
}

export interface EventSchema<TPayload = any> {
  event_id: string;
  event_scope: EventScope;
  event_type: string;
  source_app: string;
  timestamp: number;
  trace_id?: string;
  payload: TPayload;
}

export interface TransportMeta {
  protocol: string;
  node_identifier: string;
  [key: string]: any;
}

export interface LogAudit {
  trace_id: string;
  caller_id: string;
  transport_meta: TransportMeta;
  audit_level: 'log_only' | 'full_payload' | 'high_record';
}

export interface ResourceModel {
  resource_id: string;
  uri: string;
  mime_type: string;
  owner_app: string;
}
