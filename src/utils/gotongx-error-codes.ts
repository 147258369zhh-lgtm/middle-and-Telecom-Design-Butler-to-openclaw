import { ProtocolErrorCodes } from '../types/gotongx-protocol';

/**
 * Standard utility to securely fetch standardized Error Code Strings.
 */
export function getUniversalErrorMessage(code: number): string {
    switch (code) {
        // ---- 1. JSON-RPC Base Specification ----
        case ProtocolErrorCodes.ParseError: return "Invalid JSON parsed.";
        case ProtocolErrorCodes.InvalidRequest: return "Format violates RPC schema.";
        case ProtocolErrorCodes.MethodNotFound: return "Action/Method strictly absent from routing tables.";
        case ProtocolErrorCodes.InvalidParams: return "Params fail Zod strict validation interception.";
        case ProtocolErrorCodes.InternalError: return "General internal structural malfunction.";
        
        // ---- 2. Security & Handshake Defenses (-32000) ----
        case ProtocolErrorCodes.PermissionDenied: return "Operation execution rejected by system level policy gate.";
        case ProtocolErrorCodes.InvalidBusToken: return "Bus Token is absent, expired, or failed cryptographic checks.";
        
        // ---- 3. Central Routing Discoveries (-32100) ----
        case ProtocolErrorCodes.TargetNodeNotFound: return "Specified operational node has flatlined or decoupled.";
        case ProtocolErrorCodes.NodeDegraded: return "Target node is severely degraded; task routing aborted to prevent crash.";
        
        // ---- 4. Task Context & Executions (-32200) ----
        case ProtocolErrorCodes.ActionTimeout: return "Asynchronous execution failed to report phase closure within timeout_hint_ms.";
        case ProtocolErrorCodes.ResourceInvalid: return "Specified gotongx:// resource lacks verification or is completely invalid.";
        
        default: return "Undocumented internal error code violation.";
    }
}
