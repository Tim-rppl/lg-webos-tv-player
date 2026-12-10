#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Both apps: webOS影视 (webos-app) and webOS直播 (live-app)
const ROOT = path.resolve(__dirname, '..');
const APP_DIRS = ['webos-app', 'live-app'].map((d) => path.join(ROOT, d));
const errors = [];

function walk(dir, extFilter, out) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, extFilter, out);
    else if (extFilter.test(e.name)) out.push(full);
  }
}

function stripCommentsAndStrings(code) {
  // Strip comments, string literals, and regex literals so checks don't false-positive
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/\/(?:\\.|[^\/\\\n])+\/[gimsuy]*/g, '/re/');
}

const jsFiles = [];
const cssFiles = [];

const FORBIDDEN_JS = [
  { name: 'Optional chaining (?.)', re: /\?\./g },
  { name: 'Nullish coalescing (??)', re: /\?\?/g },
  { name: 'Array.prototype.flat/flatMap', re: /\.flat(?:Map)?\s*\(/g },
  { name: 'Object.fromEntries', re: /Object\.fromEntries/g },
  { name: 'String.prototype.matchAll/replaceAll', re: /\.(?:matchAll|replaceAll)\s*\(/g },
  { name: 'structuredClone', re: /\bstructuredClone\b/g },
];

const FORBIDDEN_DEMO = [
  /VirtualRemoteWidget/,
  /simulatedError/,
  /演示画面播放中/,
  /player-scene-motion/,
  /@google\/genai/,
  /lucide-react/,
  /tailwindcss/,
];

function checkJs(files) {
for (const file of files) {
  const raw = fs.readFileSync(file, 'utf8');
  const rel = path.relative(ROOT, file);

  // Syntax parse check via Node vm.Script
  try {
    new vm.Script(raw, { filename: rel });
  } catch (e) {
    errors.push(`[JS Syntax] ${rel}: ${e.message}`);
  }

  // Third-party minified builds (vendor/) are only syntax-checked: the regex
  // rules below would false-positive on minified code. They are verified as
  // ES5 when vendored (see README).
  if (rel.split(path.sep)[1] === 'vendor') continue;

  const clean = stripCommentsAndStrings(raw);
  for (const rule of FORBIDDEN_JS) {
    if (rule.re.test(clean)) {
      errors.push(`[Chrome 68 JS] ${rel} uses forbidden ${rule.name}`);
    }
  }
  for (const re of FORBIDDEN_DEMO) {
    if (re.test(raw)) {
      errors.push(`[Demo Leftover] ${rel} matched ${re}`);
    }
  }
}
}

const FORBIDDEN_CSS = [
  { name: 'aspect-ratio', re: /\baspect-ratio\s*:/i },
  { name: 'inset property', re: /(?:^|[;{\s])inset\s*:/im },
  { name: ':is() / :where()', re: /:(?:is|where)\s*\(/i },
  { name: 'backdrop-filter', re: /backdrop-filter\s*:/i },
  { name: '@container', re: /@container\b/i },
  { name: '@layer', re: /@layer\b/i },
  { name: 'oklch()', re: /oklch\s*\(/i },
  { name: 'color-mix()', re: /color-mix\s*\(/i },
  { name: 'Flexbox gap (use margin instead; Grid should use grid-gap)', re: /(?:^|[;{\s])gap\s*:/im },
];

function checkCss(files) {
for (const file of files) {
  const raw = fs.readFileSync(file, 'utf8');
  const rel = path.relative(ROOT, file);
  const noComments = raw.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const rule of FORBIDDEN_CSS) {
    if (rule.re.test(noComments)) {
      errors.push(`[Chrome 68 CSS] ${rel} uses forbidden ${rule.name}`);
    }
  }
}
}

for (const appDir of APP_DIRS) {
  const app = path.basename(appDir);
  const before = { js: jsFiles.length, css: cssFiles.length };
  walk(appDir, /\.js$/, jsFiles);
  walk(appDir, /\.css$/, cssFiles);
  const appJs = jsFiles.slice(before.js);
  const appCss = cssFiles.slice(before.css);

  // 1. JS files
  checkJs(appJs);
  // 2. CSS files
  checkCss(appCss);

  // 3. index.html: no modules / lazy images, and every script and stylesheet
  // must exist (in the app, or copied in from webos-app via shared.txt)
  const html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
  if (/type\s*=\s*["']module["']/i.test(html)) {
    errors.push(`[HTML] ${app}/index.html must not use <script type="module">`);
  }
  if (/loading\s*=\s*["']lazy["']/i.test(html)) {
    errors.push(`[HTML] ${app}/index.html must not use img loading="lazy"`);
  }
  const sharedPath = path.join(appDir, 'shared.txt');
  const shared = fs.existsSync(sharedPath)
    ? fs.readFileSync(sharedPath, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && l[0] !== '#')
    : [];
  for (const f of shared) {
    if (!fs.existsSync(path.join(ROOT, 'webos-app', f))) errors.push(`[Shared] ${app}/shared.txt: webos-app/${f} is missing`);
  }
  const refs = html.match(/(?:src|href)="(?!https?:)([^"]+\.(?:js|css))"/g) || [];
  for (const ref of refs) {
    const f = ref.replace(/^(?:src|href)="|"$/g, '');
    if (!fs.existsSync(path.join(appDir, f)) && shared.indexOf(f) === -1) {
      errors.push(`[HTML] ${app}/index.html refers to missing ${f}`);
    }
  }
}

// 4. Check pinyin-dict.js size < 80KB
const dictPath = path.join(ROOT, 'webos-app/js/data/pinyin-dict.js');
if (fs.existsSync(dictPath)) {
  const kb = fs.statSync(dictPath).size / 1024;
  if (kb >= 80) {
    errors.push(`[Size] pinyin-dict.js is ${kb.toFixed(1)}KB (must be < 80KB)`);
  } else {
    console.log(`OK: pinyin-dict.js size = ${kb.toFixed(2)} KB (< 80 KB)`);
  }
}

if (errors.length > 0) {
  console.error('Syntax & Compatibility Check FAILED:');
  for (const err of errors) console.error('  -', err);
  process.exit(1);
}

console.log(`OK: Checked ${jsFiles.length} JS files, ${cssFiles.length} CSS files, and ${APP_DIRS.length} index.html files. Zero Chromium 68 compatibility issues.`);
