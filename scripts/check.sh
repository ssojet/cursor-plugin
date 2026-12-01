#!/usr/bin/env bash
# Structural and content validation for the SSOJet Cursor plugin.
# Exit 0 = all checks pass. Prints one line per failure.
cd "$(dirname "$0")/.." || exit 1
exec node --input-type=module - <<'JS'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const failures = [];
const fail = (message) => failures.push(message);
const read = (path) => readFileSync(path, 'utf8');
const list = (dir) => (existsSync(dir) ? readdirSync(dir) : []);
const walk = (path) => !existsSync(path) ? [] : statSync(path).isDirectory() ? readdirSync(path).flatMap((n) => walk(join(path, n))) : [path];
const frontmatter = (path) => {
  const match = read(path).match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) { fail(`${path}: no frontmatter`); return {}; }
  return Object.fromEntries([...match[1].matchAll(/^([\w-]+):\s*(.*)$/gm)].map((m) => [m[1], m[2].trim()]));
};

// Manifest (field list: https://cursor.com/docs/reference/plugins)
const manifestPath = '.cursor-plugin/plugin.json';
if (!existsSync(manifestPath)) fail(`${manifestPath} missing`);
else {
  let manifest = {};
  try { manifest = JSON.parse(read(manifestPath)); } catch (e) { fail(`${manifestPath}: ${e.message}`); }
  const allowed = ['name', 'description', 'version', 'author', 'homepage', 'repository', 'license', 'keywords', 'logo', 'rules', 'agents', 'skills', 'commands', 'hooks', 'mcpServers', 'variables'];
  for (const key of Object.keys(manifest)) if (!allowed.includes(key)) fail(`${manifestPath}: unknown field ${key}`);
  for (const key of ['name', 'description', 'version', 'author', 'license', 'logo']) if (!manifest[key]) fail(`${manifestPath}: missing ${key}`);
  if (manifest.name !== 'ssojet') fail(`${manifestPath}: name must be ssojet`);
  if (manifest.version && !/^\d+\.\d+\.\d+$/.test(manifest.version)) fail(`${manifestPath}: version is not semver`);
  if (manifest.logo && !existsSync(manifest.logo)) fail(`${manifestPath}: logo not found: ${manifest.logo}`);
  if (manifest.mcpServers || existsSync('mcp.json')) fail('v1 ships no MCP server');
}

// Skill and references
const skill = 'skills/ssojet/SKILL.md';
if (!existsSync(skill)) fail(`${skill} missing`);
else {
  const meta = frontmatter(skill);
  if (meta.name !== 'ssojet') fail(`${skill}: name must match folder`);
  if (!meta.description || meta.description.length > 1024) fail(`${skill}: description missing or over 1024 characters`);
  const body = read(skill);
  const named = new Set([...body.matchAll(/`(references\/[a-z0-9-]+\.md)`/g)].map((m) => m[1]));
  const present = new Set(list('skills/ssojet/references').map((n) => `references/${n}`));
  for (const ref of named) if (!present.has(ref)) fail(`${skill} names missing ${ref}`);
  for (const ref of present) if (!named.has(ref)) fail(`${ref} is not named in ${skill}`);
}

// Rule
const rule = 'rules/ssojet-security.mdc';
if (!existsSync(rule)) fail(`${rule} missing`);
else {
  const meta = frontmatter(rule);
  if (!meta.description) fail(`${rule}: description missing`);
  if (meta.alwaysApply !== 'false') fail(`${rule}: alwaysApply must be false`);
}

// Commands
for (const name of ['ssojet-add-sso', 'ssojet-debug']) {
  const path = `commands/${name}.md`;
  if (!existsSync(path)) { fail(`${path} missing`); continue; }
  const meta = frontmatter(path);
  if (meta.name !== name) fail(`${path}: name must be ${name}`);
  if (!meta.description) fail(`${path}: description missing`);
}

const docs = ['README.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'SECURITY.md'];
for (const path of [...docs, 'LICENSE']) if (!existsSync(path)) fail(`${path} missing`);

// Content that must never ship
const banned = [
  [/(?<![\w-])docs\.ssojet\.com/, 'dead docs host; use https://ssojet.com/docs'],
  [/cli_[a-z0-9]{12,}/, 'hardcoded client credential'],
  [/Math\.random/, 'insecure randomness'],
  [/\b(TODO|TBD)\b|stepX/, 'placeholder text'],
  [/\/\/auth\.ssojet\.com/, 'use https://your-project.auth.ssojet.com/'],
  [/\/oauth2\/(authorize|userinfo)/, 'wrong endpoint; use /authorize and /userinfo'],
  [/window\.localStorage/, 'tokens must not use localStorage'],
  [/Issuer\.discover/, 'openid-client v5 API'],
  [/\]\(https:\/\/api\.ssojet\.com/, 'docs link points at an API endpoint; use https://api-docs.ssojet.com'],
  [/end_session_endpoint/, 'SSOJet discovery has no end_session_endpoint'],
  [/antigravity/i, 'leftover from the Antigravity plugin'],
  [/signoutRedirect|post_logout_redirect_uri|postLogoutRedirectUri|\.logoff\(\)/, 'provider logout is not available; clear the local session'],
  [/(console\.log|print|println|Log\.d|error_log)\(.*(access.?token|authenticated)/i, 'logs a token or user claims'],
];
for (const path of ['.cursor-plugin', 'skills', 'rules', 'commands', ...docs].flatMap(walk)) {
  read(path).split('\n').forEach((line, i) => {
    for (const [pattern, why] of banned) if (pattern.test(line)) fail(`${path}:${i + 1}: ${why}`);
  });
}

// Relative markdown links in skills/ and the root documents must resolve (code blocks and inline code are ignored)
for (const path of [...walk('skills'), ...docs.flatMap(walk)].filter((p) => p.endsWith('.md'))) {
  const prose = read(path).replace(/^ *```[\s\S]*?^ *```/gm, (block) => block.replace(/[^\n]/g, '')).replace(/`[^`\n]*`/g, '');
  prose.split('\n').forEach((line, i) => {
    for (const [, target] of line.matchAll(/\]\(\s*<?([^)\s>]+)/g)) {
      if (/^([a-z][a-z0-9+.-]*:|#)/i.test(target)) continue;
      if (!existsSync(join(dirname(path), target.split('#')[0]))) fail(`${path}:${i + 1}: broken relative link ${target}`);
    }
  });
}

for (const message of failures) console.log(`FAIL: ${message}`);
console.log(failures.length ? `FAILED (${failures.length})` : 'ALL CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
JS
