const { execSync } = require('child_process');
const fs = require('fs');
try {
  let cwd = 'h:\\project\\混合平台\\middle-and-Telecom-Design-Butler-to-openclaw\\src-tauri';
  const out = execSync('C:\\Users\\29136\\.cargo\\bin\\cargo check --color never', { encoding: 'utf-8', cwd: cwd, stdio: ['pipe', 'pipe', 'pipe']});
  fs.writeFileSync(cwd + '\\errors.txt', out);
} catch (e) {
  fs.writeFileSync('h:\\project\\混合平台\\middle-and-Telecom-Design-Butler-to-openclaw\\src-tauri\\errors.txt', (e.stderr || '') + '\n' + (e.stdout || ''));
}
