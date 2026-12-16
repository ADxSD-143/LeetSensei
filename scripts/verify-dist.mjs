// Verifies the built extension directories. Runs after `npm run build`.
//
// This is the check that stands in for "did the package actually come out right":
// every path the manifest references must exist, the bundles must be classic
// scripts, and nothing dangerous may appear in the shipped code.
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BROWSERS = ['chrome', 'firefox'];
const args = process.argv.slice(2);
const release = args.includes('--release');
const verifyZips = args.includes('--zips');
const CLIENT_ID = (process.env.LEETSENSEI_GITHUB_CLIENT_ID ?? '').trim();

const failures = [];
const notes = [];

const fail = (message) => failures.push(message);
const note = (message) => notes.push(message);

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

/** Collects every path the manifest points at. */
function referencedPaths(manifest) {
  const paths = new Set();
  const add = (value) => {
    if (typeof value === 'string' && value !== '') paths.add(value.replace(/^\//, ''));
  };

  const background = manifest.background ?? {};
  add(background.service_worker);
  for (const script of background.scripts ?? []) add(script);

  for (const entry of manifest.content_scripts ?? []) {
    for (const script of entry.js ?? []) add(script);
    for (const style of entry.css ?? []) add(style);
  }

  add(manifest.action?.default_popup);
  add(manifest.options_ui?.page);
  add(manifest.side_panel?.default_path);

  for (const size of Object.values(manifest.icons ?? {})) add(size);
  for (const size of Object.values(manifest.action?.default_icon ?? {})) add(size);

  return [...paths];
}

/** Extracts local href/src references from an HTML file. */
function htmlReferences(html) {
  const paths = [];
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const value = match[1];
    if (value === undefined) continue;
    if (/^(https?:|data:|#|mailto:)/.test(value)) continue;
    paths.push(value.replace(/^\//, ''));
  }
  return paths;
}

function listFilesRecursive(directory, root = directory, result = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = join(directory, entry.name);
    if (entry.isDirectory()) {
      listFilesRecursive(absolute, root, result);
    } else if (entry.isFile()) {
      result.push(relative(root, absolute).split(sep).join('/'));
    }
  }
  return result.sort();
}

/** Reads entry names from the ZIP central directory without external tools. */
function readZipEntries(path) {
  const buffer = readFileSync(path);
  let eocd = -1;
  for (let offset = buffer.length - 22; offset >= Math.max(0, buffer.length - 65557); offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) throw new Error('missing end-of-central-directory record');
  const count = buffer.readUInt16LE(eocd + 10);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  const entries = [];
  let offset = centralOffset;
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('invalid central directory entry');
    }
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    entries.push(name);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function verifyZip(browser, outdir) {
  const zipPath = `${outdir}.zip`;
  if (!existsSync(zipPath)) {
    if (verifyZips) fail(`[${browser}] missing release archive ${relative(ROOT, zipPath)}`);
    return;
  }
  let entries;
  try {
    entries = readZipEntries(zipPath);
  } catch (error) {
    fail(
      `[${browser}] zip is unreadable: ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }
  const expected = listFilesRecursive(outdir);
  const actual = [...entries].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail(`[${browser}] zip archive does not match dist/${browser}`);
  }
  if (!actual.includes('manifest.json')) fail(`[${browser}] archive has no root manifest.json`);
  for (const name of actual) {
    if (name.includes('\\')) fail(`[${browser}] archive entry uses a backslash: ${name}`);
    if (name.startsWith('/') || name.includes('../')) {
      fail(`[${browser}] archive entry escapes the package: ${name}`);
    }
    if (/\.(ts|map)$/.test(name) || name.includes('node_modules')) {
      fail(`[${browser}] archive contains development file: ${name}`);
    }
  }
  note(`[${browser}] archive verified (${actual.length} entries)`);
}

const DANGEROUS = [
  { pattern: /\beval\s*\(/, label: 'eval(' },
  { pattern: /new\s+Function\s*\(/, label: 'new Function(' },
  { pattern: /unpkg\.com|cdn\.jsdelivr|cdnjs\.cloudflare/, label: 'remote script CDN' },
  { pattern: /<all_urls>/, label: '<all_urls>' },
  { pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}/, label: 'hard-coded GitHub token' },
  { pattern: /\bclient_secret\b/, label: 'client_secret reference' },
  { pattern: /\/\/#\s*sourceMappingURL=data:/, label: 'inline source map in a release bundle' },
];

for (const browser of BROWSERS) {
  const outdir = join(ROOT, 'dist', browser);
  if (!existsSync(outdir)) {
    fail(`[${browser}] dist/${browser} does not exist — run the build first`);
    continue;
  }

  const manifestPath = join(outdir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    fail(`[${browser}] manifest.json is missing`);
    continue;
  }

  const manifest = await readJson(manifestPath);

  if (manifest.manifest_version !== 3) fail(`[${browser}] manifest_version must be 3`);
  if (manifest.permissions?.includes('<all_urls>')) fail(`[${browser}] <all_urls> in permissions`);
  if (manifest.host_permissions?.includes('<all_urls>')) {
    fail(`[${browser}] <all_urls> in host_permissions`);
  }

  const csp = manifest.content_security_policy?.extension_pages ?? '';
  if (csp.includes('unsafe-eval')) fail(`[${browser}] CSP allows unsafe-eval`);
  if (csp.includes('unsafe-inline')) fail(`[${browser}] CSP allows unsafe-inline`);

  if (browser === 'firefox') {
    if (typeof manifest.background?.scripts?.[0] !== 'string') {
      fail('[firefox] background.scripts is required');
    }
    if (manifest.background?.service_worker !== undefined) {
      fail('[firefox] must not declare background.service_worker');
    }
    if (typeof manifest.browser_specific_settings?.gecko?.id !== 'string') {
      fail('[firefox] browser_specific_settings.gecko.id is required');
    }
  } else {
    if (typeof manifest.background?.service_worker !== 'string') {
      fail('[chrome] background.service_worker is required');
    }
    if (manifest.background?.scripts !== undefined) {
      fail('[chrome] must not declare background.scripts');
    }
  }

  const referenced = referencedPaths(manifest);
  for (const path of referenced) {
    if (!existsSync(join(outdir, path)))
      fail(`[${browser}] manifest references missing file: ${path}`);
  }

  // Every HTML page's local references must resolve too.
  for (const path of referenced.filter((entry) => entry.endsWith('.html'))) {
    const html = await readFile(join(outdir, path), 'utf8');
    for (const ref of htmlReferences(html)) {
      if (!existsSync(join(outdir, ref))) {
        fail(`[${browser}] ${path} references missing file: ${ref}`);
      }
    }
    if (/<script(?![^>]*\bsrc=)[^>]*>/.test(html)) {
      fail(`[${browser}] ${path} contains an inline script, which the CSP forbids`);
    }
  }

  // CSS must not reference missing local assets (the artwork lives in art/).
  for (const name of await readdir(outdir)) {
    if (!name.endsWith('.css')) continue;
    const css = await readFile(join(outdir, name), 'utf8');
    for (const match of css.matchAll(/url\((['"]?)([^'")]+)\1\)/g)) {
      const ref = match[2];
      if (!ref || /^(data:|https?:|#)/.test(ref)) continue;
      if (!existsSync(join(outdir, ref.replace(/^\//, '')))) {
        fail(`[${browser}] ${name} references missing asset: ${ref}`);
      }
    }
  }

  // Shipped code must be safe and must be classic scripts.
  const entries = await readdir(outdir, { withFileTypes: true });
  let scriptCount = 0;
  let totalBytes = 0;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(outdir, entry.name);
    const info = await stat(path);
    totalBytes += info.size;

    if (/\.(js|html|css|json)$/.test(entry.name)) {
      const content = await readFile(path, 'utf8');
      for (const { pattern, label } of DANGEROUS) {
        if (pattern.test(content)) fail(`[${browser}] ${entry.name} contains ${label}`);
      }
      if (entry.name.endsWith('.js')) {
        scriptCount += 1;
        if (/^\s*(import|export)\s/m.test(content)) {
          fail(`[${browser}] ${entry.name} uses ES module syntax; bundles must be classic scripts`);
        }
      }
    }
  }

  if (release) {
    if (CLIENT_ID !== '') {
      const background = await readFile(join(outdir, 'background.js'), 'utf8');
      if (!background.includes(CLIENT_ID)) {
        fail(`[${browser}] release bundle does not contain the configured OAuth client id`);
      }
    }
    const options = await readFile(join(outdir, 'options.js'), 'utf8');
    if (options.includes('github_pat_') || options.includes('Save token')) {
      fail(`[${browser}] release bundle still offers the development PAT fallback`);
    }
    if (existsSync(join(outdir, 'background.js.map'))) {
      fail(`[${browser}] release bundle ships a source map`);
    }
  }

  if (scriptCount < 5) {
    fail(`[${browser}] expected at least 5 bundles, found ${scriptCount}`);
  }
  note(
    `[${browser}] ${referenced.length} manifest paths resolve, ${scriptCount} bundles, ${(totalBytes / 1024).toFixed(0)} KB`,
  );
  if (verifyZips) verifyZip(browser, outdir);
}

for (const message of notes) console.log(message);

if (failures.length > 0) {
  console.error('\nBuild output verification failed:');
  for (const message of failures) console.error(`  - ${message}`);
  process.exit(1);
}

console.log('\nBuild output verified: no missing files, no unsafe patterns, classic scripts only.');
