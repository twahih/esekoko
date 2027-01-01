import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'frontend', 'dist');
const assetsDir = path.join(distDir, 'assets');
const indexPath = path.join(distDir, 'index.html');
const controlPath = path.join(distDir, 'control.html');

const FORBIDDEN_MARKERS = [
  '__ESEKOKO_MOCK_ADAPTER__',
  'Claire Mukamana (Demo)',
  'SportScore NBA (Demo)',
  'sample_applicant_1',
  'Invalid verification code (demo uses 123456)',
  'Demo Trader',
  'Market Review Admin',
  'led_signup_admin',
  'sug_seed_kic',
  'VITE_API_MODE:"mock"',
  "VITE_API_MODE:'mock'",
];

const REQUIRED_BACKEND_MARKERS = ['/api/markets', '/api/health'];

function collectFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full));
    } else if (/\.(js|mjs|cjs|html)$/i.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

if (!fs.existsSync(distDir) || !fs.existsSync(indexPath)) {
  console.error('RELEASE VERIFY FAILED: dist/index.html does not exist. Run npm run build first.');
  process.exit(1);
}

if (!fs.existsSync(controlPath)) {
  console.error('RELEASE VERIFY FAILED: dist/control.html does not exist. Run npm run build first.');
  process.exit(1);
}

const files = collectFiles(assetsDir);
files.push(indexPath, controlPath);

if (files.length <= 2) {
  console.error('RELEASE VERIFY FAILED: No built JS files found in dist/assets/.');
  process.exit(1);
}

function verifyHtmlScripts(htmlPath, label) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const scriptRefs = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]);
  if (scriptRefs.length === 0) {
    console.error(`RELEASE VERIFY FAILED: ${label} references no bundled script.`);
    process.exit(1);
  }
  for (const ref of scriptRefs) {
    const rel = ref.replace(/^\/+/, '');
    const resolved = path.join(distDir, rel);
    if (!fs.existsSync(resolved)) {
      console.error(`RELEASE VERIFY FAILED: Referenced script in ${label} does not exist on disk: ${ref}`);
      process.exit(1);
    }
  }
}

verifyHtmlScripts(indexPath, 'dist/index.html');
verifyHtmlScripts(controlPath, 'dist/control.html');

const findings = [];
let combinedJs = '';
for (const file of files) {
  const content = fs.readFileSync(file, 'utf8');
  if (/\.(js|mjs|cjs)$/i.test(file)) {
    combinedJs += `\n${content}`;
  }
  for (const marker of FORBIDDEN_MARKERS) {
    if (content.includes(marker)) {
      findings.push({ file: path.relative(process.cwd(), file), marker });
    }
  }
}

if (findings.length > 0) {
  console.error('RELEASE VERIFY FAILED: Mock adapter or demo markers found in release bundle:');
  for (const f of findings) {
    console.error(`  - ${f.file}: contains "${f.marker}"`);
  }
  process.exit(1);
}

for (const marker of REQUIRED_BACKEND_MARKERS) {
  if (!combinedJs.includes(marker)) {
    console.error(`RELEASE VERIFY FAILED: Required backend API route marker missing from bundle: ${marker}`);
    process.exit(1);
  }
}

console.log(
  `RELEASE VERIFY OK: scanned ${files.length} file(s), 0 mock/demo markers found, backend API bundle verified.`
);
