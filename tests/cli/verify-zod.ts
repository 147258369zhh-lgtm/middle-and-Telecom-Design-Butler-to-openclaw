import { readFileSync } from 'fs';
import { AppManifestSchema } from '../../src/utils/gotongx-schemas';

export function testProtocolConsistency() {
  const validPath = 'tests/fixtures/protocol_samples/manifest_valid.json';
  const invalidPath = 'tests/fixtures/protocol_samples/manifest_invalid.json';
  
  const validJson = JSON.parse(readFileSync(validPath, 'utf-8'));
  const invalidJson = JSON.parse(readFileSync(invalidPath, 'utf-8'));

  console.log("=========================================");
  console.log("--- 1. Verification of Golden Positive Sample ---");
  console.log("=========================================");
  const validResult = AppManifestSchema.safeParse(validJson);
  console.log("Testing manifest_valid.json -> Success:", validResult.success);

  console.log("\n=========================================");
  console.log("--- 2. Verification of Golden Negative Sample ---");
  console.log("=========================================");
  const invalidResult = AppManifestSchema.safeParse(invalidJson);
  console.log("Testing manifest_invalid.json -> Success:", invalidResult.success);
  if (!invalidResult.success) {
      console.log("🛡️ SUCCESS: Zod Strict Interception Confirmed. Detected structural violations:");
      invalidResult.error.issues.forEach(e => {
        console.log(` ---> [Path: ${e.path.join('.') || 'Root'}] Error: ${e.message}`);
      });
  }
}

testProtocolConsistency();
