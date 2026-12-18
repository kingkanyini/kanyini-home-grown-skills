#!/usr/bin/env node
// scripts/leak-audit.mjs
// Standalone leak audit — scans plugins/ for any residual Kanyini-specific identity tokens
// post-sanitize. Used by pre-commit hooks + CI + manual `npm run leak-audit`.
// Per PLAN-v3.1 §4 (CIPHER dry-run mandate).
//
// Exit 0 = clean. Exit 1 = at least one hit found.
// Generates LEAK-AUDIT.md at repo root.

import { promises as fs } from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1'), '..');
const PLUGINS_DIR = path.join(REPO_ROOT, 'plugins');

// System/placeholder emails — false positives, don't flag.
const SYSTEM_EMAIL_ALLOWLIST = [
  /no-?reply@/i,
  /calendar-notification@google\.com/i,
  /drive-shares-noreply@google\.com/i,
  /email@domain\.com/i,
  // RFC 2606 reserves example.com/.net/.org for documentation — an address there is
  // by definition not a real person. Was pinned to user@example.com only, which left
  // pat@example.com, postmaster@example.com etc. failing the gate.
  /@example\.(com|net|org)\b/i,
  /<example-client>@example\.com/i,
  // Obvious synthetic test domains used in inbox-digest's reply-matching fixtures.
  /@(x|ac|mail\.example)\.com\b/i,
  /@(y|b|evil)\.com\b/i,
  // Bounce/system senders the digest must recognize — infrastructure, not people.
  /mailer-daemon@/i,
  /^bounces\+/i,
  /jack@greensock\.com/i,  // GSAP author attribution inside vendored gsap.min.js (license header, not a leak)
  /support@blotato\.com/i,  // Blotato's public support address in soulcial-posts-v2 attribution (credit, not a leak)
];

// Real client and owner names live in scripts/leak-tokens.local.mjs, which is gitignored so the
// names never ship in this public repo. CI writes that file from the LEAK_TOKENS_LOCAL_MJS secret.
// Fail closed: without the private list the scan would pass while blind to the names that matter most.
let PRIVATE_LEAK_TOKENS = [], PRIVATE_FILENAME_LEAK_PATTERNS = [];
try {
  ({ PRIVATE_LEAK_TOKENS, PRIVATE_FILENAME_LEAK_PATTERNS } = await import('./leak-tokens.local.mjs'));
} catch (e) {
  if (e.code !== 'ERR_MODULE_NOT_FOUND' || !String(e.message).includes('leak-tokens.local.mjs')) throw e;
  if (process.env.LEAK_AUDIT_PUBLIC_ONLY === '1') {
    console.warn('leak-audit: WARNING: private name list missing; running the public checks only (LEAK_AUDIT_PUBLIC_ONLY=1).');
  } else {
    console.error('leak-audit: scripts/leak-tokens.local.mjs is missing, so the scan cannot check for real client and owner names.');
    console.error('Restore it from your private backup (it is gitignored on purpose). Refusing to report clean.');
    process.exit(2);
  }
}
if (process.env.LEAK_AUDIT_PUBLIC_ONLY !== '1' && (!PRIVATE_LEAK_TOKENS?.length || !PRIVATE_FILENAME_LEAK_PATTERNS?.length)) {
  console.error('leak-audit: scripts/leak-tokens.local.mjs loaded but its lists are empty. Refusing to report clean.');
  process.exit(2);
}

const PUBLIC_LEAK_TOKENS = [
  { name: 'Kanyini (capitalized)', pattern: /Kanyini/g },
  // The public marketplace name ("kanyini-home-grown-skills") is required in install commands.
  { name: 'kanyini (lowercase)', pattern: /\bkanyini\b(?!-home-grown-skills)/g },
  { name: 'kingkanyini (GitHub handle)', pattern: /kingkanyini(?!\/sixth-sense-engine)/gi },
  { name: 'C:\\Users (Windows path)', pattern: /C:[\\\/]Users/g },
  { name: 'claude-secrets reference', pattern: /\.claude-secrets/g },
  // ── Fail-CLOSED heuristic (CONDUIT A): catch the NEXT unknown client by shape, not denylist.
  // US phone numbers; allowlist the reserved 555-01xx fictional block.
  { name: 'Phone number (possible PII)', pattern: /\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g, allowlist: [/555[-.\s]?01\d\d/] },
  // mdYmlOnly: [[...]] in .js/.json is code (nested arrays, template literals), not a vault wikilink —
  // matches the sanitizer's mdOnly semantics (Wave-2 fix: the old scrub corrupted shipped JS).
  { name: 'Wikilink', pattern: /\[\[[^\]]+\]\]/g, mdYmlOnly: true },
  // Generic email with allowlist for system addresses
  { name: 'Generic email', pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, allowlist: SYSTEM_EMAIL_ALLOWLIST },
];

const LEAK_TOKENS = [...PUBLIC_LEAK_TOKENS, ...PRIVATE_LEAK_TOKENS];

// Client slugs in FILE NAMES: find-replace only scans contents, so client-named files sail through.
// The patterns name real clients, so they live in the private list too.
const FILENAME_LEAK_PATTERNS = PRIVATE_FILENAME_LEAK_PATTERNS;

// Allowlist — files where these tokens are EXPECTED (legitimate attribution).
const ALLOWLIST_PATHS = [
  /README\.md$/,
  /LICENSE$/,
  /CHANGELOG\.md$/,
  /\.gitleaks\.toml$/,
  /\.claude-plugin[\\\/]marketplace\.json$/,
  /\.claude-plugin[\\\/]plugin\.json$/,
  // obsidian-brain-install teaches Obsidian [[wikilink]] syntax — its command + template
  // docs legitimately contain [[...]] examples (generic syntax like [[links]], never vault-note names).
  /obsidian-brain-install[\\\/]commands[\\\/].*\.md$/,
  /obsidian-brain-install[\\\/]scripts[\\\/]templates[\\\/].*\.md$/,
  // overlay-director move implementations are pure SVG geometry. Coordinate triplets
  // like "1072 245 1004" inside a path/points attribute match the US phone-number
  // pattern. These files contain no prose and no addresses.
  /overlay-director[\\\/]references[\\\/]moves-library[\\\/]_impl[\\\/].*\.html$/,
];

async function isTextFile(filePath) {
  try {
    const buf = await fs.readFile(filePath);
    return !buf.slice(0, 8192).includes(0);
  } catch { return false; }
}

function isAllowed(filePath) {
  return ALLOWLIST_PATHS.some(p => p.test(filePath));
}

async function main() {
  const hits = [];

  async function walk(dir) {
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); }
    catch { return; }
    for (const entry of entries) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '__pycache__' || entry.name === '.git') continue;
        await walk(p);
      } else if (entry.isFile()) {
        const rel = path.relative(REPO_ROOT, p);
        if (isAllowed(rel)) continue;
        // Filename-level scan — runs even for binary files (names leak regardless of content)
        for (const { name, pattern } of FILENAME_LEAK_PATTERNS) {
          if (pattern.test(entry.name)) {
            hits.push({ file: rel, line: 0, token: name, match: entry.name });
          }
        }
        if (!await isTextFile(p)) continue;
        const content = await fs.readFile(p, 'utf8');
        for (const { name, pattern, allowlist, mdYmlOnly } of LEAK_TOKENS) {
          if (mdYmlOnly && !/\.(md|markdown|ya?ml(\.example)?)$/i.test(p)) continue;
          const matches = [...content.matchAll(pattern)];
          for (const m of matches) {
            if (allowlist && allowlist.some(a => a.test(m[0]))) continue;
            hits.push({
              file: rel,
              line: content.slice(0, m.index).split('\n').length,
              token: name,
              match: m[0].slice(0, 80),
            });
          }
        }
      }
    }
  }

  await walk(PLUGINS_DIR);

  // Report
  const lines = ['# LEAK-AUDIT.md', '', `Generated: ${new Date().toISOString()}`, ''];
  lines.push(`**Total hits:** ${hits.length}`);
  lines.push('');
  if (hits.length === 0) {
    lines.push('✅ NO RESIDUAL IDENTITY TOKENS DETECTED in plugins/.');
    lines.push('Safe to proceed to gitleaks gate.');
  } else {
    lines.push('⚠️ RESIDUAL TOKENS DETECTED. Review each before commit.');
    lines.push('');
    lines.push('| File | Line | Token | Match |');
    lines.push('|------|------|-------|-------|');
    for (const h of hits) {
      lines.push(`| \`${h.file}\` | ${h.line} | ${h.token} | \`${h.match.replace(/\|/g, '\\|')}\` |`);
    }
  }

  await fs.writeFile(path.join(REPO_ROOT, 'LEAK-AUDIT.md'), lines.join('\n'));
  console.log(`leak-audit: ${hits.length} hits across ${new Set(hits.map(h => h.file)).size} files`);
  console.log(`Report: LEAK-AUDIT.md`);

  if (hits.length > 0) process.exit(1);
}

main().catch(err => { console.error('FATAL:', err); process.exit(2); });
