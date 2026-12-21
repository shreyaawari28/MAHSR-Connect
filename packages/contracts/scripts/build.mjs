import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Ensure runtime/typecheck dependency `zod` is resolvable inside packages/contracts
// even when installed standalone from `cd backend && npm install` (e.g. Railway CI).
if (!fs.existsSync(path.join(root, 'node_modules/zod/package.json'))) {
  console.log('[@pravaha/contracts] Installing production dependencies (zod)...');
  execSync('npm install --omit=dev --no-audit --no-fund', {
    cwd: root,
    stdio: 'inherit',
  });
}

const tscCandidates = [
  path.resolve(root, 'node_modules/typescript/bin/tsc'),
  path.resolve(root, '../../backend/node_modules/typescript/bin/tsc'),
  path.resolve(root, '../../web/node_modules/typescript/bin/tsc'),
  path.resolve(root, '../../node_modules/typescript/bin/tsc'),
];
const tscJs = tscCandidates.find((candidate) => fs.existsSync(candidate));

const typecheckOnly = process.argv.includes('--typecheck');

function runTsc(tsconfigName, extraArgs = []) {
  if (tscJs) {
    execFileSync(process.execPath, [tscJs, '-p', tsconfigName, ...extraArgs], {
      cwd: root,
      stdio: 'inherit',
    });
  } else {
    const suffix = extraArgs.length > 0 ? ` ${extraArgs.join(' ')}` : '';
    execSync(`npx tsc -p ${tsconfigName}${suffix}`, { cwd: root, stdio: 'inherit' });
  }
}

if (typecheckOnly) {
  runTsc('tsconfig.cjs.json', ['--noEmit']);
  runTsc('tsconfig.esm.json', ['--noEmit']);
  process.exit(0);
}

runTsc('tsconfig.cjs.json');
runTsc('tsconfig.esm.json');

fs.mkdirSync(path.join(root, 'dist/cjs'), { recursive: true });
fs.mkdirSync(path.join(root, 'dist/esm'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/cjs/package.json'), JSON.stringify({ type: 'commonjs' }, null, 2));
fs.writeFileSync(path.join(root, 'dist/esm/package.json'), JSON.stringify({ type: 'module' }, null, 2));
