import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const FRONTEND_SRC = path.join(ROOT, 'frontend', 'src');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function listTsFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      out.push(...listTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const errors = [];
const warnings = [];

// 1. UI modules outside api/adapters/ must not import client-side engine.ts directly
const nonAdapterEngineImports = [];
for (const file of listTsFiles(FRONTEND_SRC)) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (rel === 'frontend/src/engine.ts' || rel.startsWith('frontend/src/api/adapters/')) continue;
  const content = fs.readFileSync(file, 'utf8');
  if (/from\s+['"]\.{1,2}(?:\/\.\.)*\/engine['"]/.test(content)) {
    nonAdapterEngineImports.push(rel);
  }
}
if (nonAdapterEngineImports.length > 0) {
  errors.push(`Direct engine.ts imports outside api/adapters/: ${nonAdapterEngineImports.join(', ')}`);
}

// 2. Legacy monolithic API files must remain thin barrels
for (const barrel of ['frontend/src/control/controlApi.ts', 'frontend/src/discovery/discoveryApi.ts']) {
  const text = read(barrel);
  const loc = text.trim().split('\n').length;
  if (loc > 10) {
    errors.push(`${barrel} must remain a thin re-export barrel (found ${loc} LOC, expected <= 10).`);
  }
}

// 3. Unified API domains must exist
const requiredDomainFiles = [
  'frontend/src/api/domains/index.ts',
  'frontend/src/api/domains/discovery.ts',
  'frontend/src/api/domains/control/index.ts',
  'frontend/src/api/domains/control/errors.ts',
  'frontend/src/api/domains/control/baseClient.ts',
  'frontend/src/api/domains/control/marketsClient.ts',
  'frontend/src/api/domains/control/opsClient.ts',
  'frontend/src/api/domains/control/sourcesClient.ts',
  'frontend/src/api/domains/control/tradingClient.ts',
  'frontend/src/api/domains/control/discoveryClient.ts',
  'frontend/src/shared/stateSelectors.ts',
  'frontend/src/api/adapters/localExchangeFallback.ts',
  'frontend/src/api/adapters/localExchangeStub.ts',
];
for (const rel of requiredDomainFiles) {
  if (!fs.existsSync(path.join(ROOT, rel))) {
    errors.push(`Missing required Stage 4 module: ${rel}`);
  }
}

// 4. Release build must stub localExchangeFallback and mockAdapter
const viteSrc = read('vite.config.ts');
if (!viteSrc.includes('localExchangeFallback') || !viteSrc.includes('localExchangeStub')) {
  errors.push('vite.config.ts must alias localExchangeFallback -> localExchangeStub in backend release builds.');
}

// 5. Check for circular relative imports inside api/domains/
const domainDir = path.join(FRONTEND_SRC, 'api', 'domains');
const domainFiles = listTsFiles(domainDir);
const graph = new Map();
for (const file of domainFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const deps = [];
  for (const match of content.matchAll(/(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g)) {
    const spec = match[1];
    const base = path.resolve(path.dirname(file), spec);
    const candidates = [base + '.ts', base + '.tsx', path.join(base, 'index.ts')];
    const resolved = candidates.find((c) => fs.existsSync(c));
    if (resolved && resolved.startsWith(domainDir)) {
      deps.push(resolved);
    }
  }
  graph.set(file, deps);
}

const visiting = new Set();
const visited = new Set();
function dfs(node, stack) {
  if (visited.has(node)) return;
  if (visiting.has(node)) {
    const idx = stack.indexOf(node);
    const cycle = stack.slice(idx).concat(node).map((p) => path.relative(ROOT, p)).join(' -> ');
    errors.push(`Circular import in api/domains: ${cycle}`);
    return;
  }
  visiting.add(node);
  stack.push(node);
  for (const next of graph.get(node) ?? []) {
    dfs(next, stack);
  }
  stack.pop();
  visiting.delete(node);
  visited.add(node);
}
for (const file of domainFiles) dfs(file, []);

// 6. Track remaining oversized frontend modules (>600 LOC) as report-only warnings
const allFiles = listTsFiles(FRONTEND_SRC);
for (const file of allFiles) {
  const loc = fs.readFileSync(file, 'utf8').split('\n').length;
  if (loc > 600) {
    warnings.push(`${path.relative(ROOT, file)}: ${loc} LOC (> 600 LOC target)`);
  }
}

console.log(`Frontend boundary check across ${allFiles.length} TS/TSX modules:`);
console.log(`  Errors            : ${errors.length}`);
console.log(`  API domain files  : ${domainFiles.length}`);
console.log(`  Oversized (>600L) : ${warnings.length} warning(s)`);
for (const w of warnings.slice(0, 12)) {
  console.log(`  [WARN] ${w}`);
}
if (warnings.length > 12) {
  console.log(`  [WARN] ... and ${warnings.length - 12} more`);
}
if (errors.length > 0) {
  for (const e of errors) console.error(`  [ERROR] ${e}`);
  process.exit(1);
}
