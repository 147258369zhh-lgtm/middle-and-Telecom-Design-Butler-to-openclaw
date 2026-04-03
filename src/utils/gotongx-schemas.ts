import { z } from 'zod';
import { NodeStatus, ConfirmationMode, TaskStatus, EventScope } from '../types/gotongx-protocol';

// ==========================================
// 1. App Manifest & Registration
// ==========================================
export const AppManifestSchema = z.object({
  app_id: z.string().min(1, "app_id is mandatory"),
  instance_id: z.string().min(1, "instance_id is mandatory"),
  instance_label: z.string().optional(),
  node_type: z.string().min(1, "node_type is required explicitly (e.g., native_host)"),
  status: z.nativeEnum(NodeStatus, { 
    errorMap: () => ({ message: "Provided status violates the NodeStatus Enum bounds." }) 
  }),
  protocol_version: z.string(),
  sdk_version: z.string().optional(),
  lease_ttl_ms: z.number().int().positive("lease_ttl_ms must be a valid positive millisecond duration"),
  actions_version: z.string(),
});

// ==========================================
// 2. Action Capabilities
// ==========================================
export const ActionSchemaSchema = z.object({
  action_name: z.string().min(1),
  description: z.string().min(1),
  input_schema: z.record(z.any()),
  output_schema: z.record(z.any()),
  risk_level: z.enum(['low', 'medium', 'high', 'critical']),
  confirmation_mode: z.nativeEnum(ConfirmationMode),
  supports_cancel: z.boolean(),
  supports_stream: z.boolean(),
  timeout_hint_ms: z.number().int().positive(),
});

// ==========================================
// 3. Event & Task Data
// ==========================================
export const EventSchemaSchema = z.object({
  event_id: z.string().min(1),
  event_scope: z.nativeEnum(EventScope),
  event_type: z.string().min(1),
  source_app: z.string().min(1),
  timestamp: z.number().int().positive(),
  trace_id: z.string().optional(),
  payload: z.record(z.any()),
});

// ==========================================
// 4. RPC Envelope Security Boundaries
// ==========================================
export const RpcRequestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]),
  method: z.string().min(1),
  params: z.any().optional(),
});
