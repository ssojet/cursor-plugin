#!/usr/bin/env node
// Builds the sample app from the code blocks in a framework reference and runs
// a full login against a local mock OIDC server.
// Usage: node scripts/test-samples.mjs node|nextjs|go
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = 3123;
const base = `http://localhost:${port}`;

const targets = {
  node: {
    files: ['lib/oidc.js', 'routes/auth.js', 'app.js'],
    deps: ['openid-client@6', 'express@5', 'express-session@1', 'dotenv', 'ejs'],
    callbackPath: '/auth/callback',
    start: ['node', ['app.js']],
    login: (jar) => request(jar, '/auth/login', { method: 'POST', body: new URLSearchParams({ isSSO: 'true', email: 'jane@example.com' }) }),
  },
  nextjs: {
    files: ['lib/oidc.ts', 'lib/session.ts', 'app/api/auth/login/route.ts', 'app/api/auth/callback/route.ts', 'app/api/auth/logout/route.ts', 'app/dashboard/page.tsx'],
    deps: ['openid-client@6', 'jose', 'next', 'react', 'react-dom', 'typescript', '@types/react', '@types/node'],
    callbackPath: '/api/auth/callback',
    scaffold: {
      'app/layout.tsx': 'export default function Layout({ children }: { children: React.ReactNode }) {\n  return <html><body>{children}</body></html>;\n}\n',
      'tsconfig.json': JSON.stringify({ compilerOptions: { target: 'ES2022', lib: ['dom', 'esnext'], strict: true, noEmit: true, module: 'esnext', moduleResolution: 'bundler', jsx: 'preserve', esModuleInterop: true, skipLibCheck: true, isolatedModules: true, paths: { '@/*': ['./*'] } }, include: ['**/*.ts', '**/*.tsx'], exclude: ['node_modules'] }),
    },
    build: ['npx', ['next', 'build']],
    start: ['npx', ['next', 'start', '-p', String(port)]],
    login: (jar) => request(jar, '/api/auth/login?login_hint=jane%40example.com'),
  },
};

const name = process.argv[2];
targets.go = {
  files: ['internal/auth/oidc.go', 'internal/auth/session.go', 'internal/auth/handlers.go', 'main.go'],
  callbackPath: '/auth/callback',
  // go-oidc accepts an http issuer; Go on macOS ignores custom CA files.
  httpIdp: true,
  install: [['go', ['mod', 'init', 'yourmodule']], ['go', ['mod', 'tidy']]],
  build: ['go', ['build', '-o', 'sample', '.']],
  start: ['./sample', []],
  login: (jar) => request(jar, '/auth/login', { method: 'POST', body: new URLSearchParams({ is_sso: 'true', email: 'jane@example.com' }) }),
};

const target = targets[name];
if (!target) {
  console.error('Usage: node scripts/test-samples.mjs node|nextjs|go');
  process.exit(2);
}

const dir = mkdtempSync(join(tmpdir(), `ssojet-${name}-`));
const write = (path, text) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};

const markdown = readFileSync(join(root, `skills/ssojet/references/framework-${name}.md`), 'utf8');
const blocks = new Map(
  [...markdown.matchAll(/^```\w*\n\/\/ (\S+)\n([\s\S]*?)^```/gm)].map((m) => [m[1], m[2]]),
);
for (const file of target.files) {
  assert.ok(blocks.has(file), `framework-${name}.md has no code block starting "// ${file}"`);
  write(file, blocks.get(file));
}
for (const [file, text] of Object.entries(target.scaffold ?? {})) write(file, text);
write('package.json', JSON.stringify({ name: 'sample', private: true, type: name === 'node' ? 'module' : undefined }));
write('views/login.ejs', '<h1>Sign In</h1>');

console.log(`sample app: ${dir}`);
const npmInstall = (cwd, deps) => execFileSync('npm', ['install', '--silent', '--no-audit', '--no-fund', ...deps], { cwd, stdio: 'inherit' });
// The mock IdP lives in its own folder so it works for non-Node samples too.
const idpDir = mkdtempSync(join(tmpdir(), 'ssojet-idp-'));
writeFileSync(join(idpDir, 'package.json'), '{"private":true}');
npmInstall(idpDir, ['oauth2-mock-server']);
if (target.deps) npmInstall(dir, target.deps);
for (const step of target.install ?? []) execFileSync(...step, { cwd: dir, stdio: 'inherit' });

execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
const ca = readFileSync(join(dir, 'cert.pem'));

const entry = createRequire(join(idpDir, 'package.json')).resolve('oauth2-mock-server');
const { OAuth2Server } = await import(pathToFileURL(entry));
const idp = target.httpIdp ? new OAuth2Server() : new OAuth2Server(join(dir, 'key.pem'), join(dir, 'cert.pem'));
await idp.issuer.keys.generate('RS256');
await idp.start(0, 'localhost');

const env = {
  ...process.env,
  NODE_EXTRA_CA_CERTS: join(dir, 'cert.pem'),
  SSOJET_ISSUER_URL: idp.issuer.url,
  SSOJET_CLIENT_ID: 'test-client',
  SSOJET_CLIENT_SECRET: 'test-secret',
  SSOJET_REDIRECT_URI: `${base}${target.callbackPath}`,
  SESSION_SECRET: 'test-session-secret-at-least-32-characters',
  PORT: String(port),
};
if (target.build) execFileSync(...target.build, { cwd: dir, env, stdio: 'inherit' });

const app = spawn(...target.start, { cwd: dir, env, stdio: 'inherit', detached: true });

async function request(jar, path, options = {}) {
  const response = await fetch(new URL(path, base), {
    ...options,
    redirect: 'manual',
    headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
  });
  for (const header of response.headers.getSetCookie()) {
    const [pair] = header.split(';');
    const at = pair.indexOf('=');
    const [key, value] = [pair.slice(0, at), pair.slice(at + 1)];
    if (value) jar.set(key, value);
    else jar.delete(key);
  }
  return response;
}

// Visits the mock IdP, which immediately redirects back with a code.
const authorize = (url) => new Promise((done, fail) => {
  (url.protocol === 'http:' ? http : https).get(url, { ca }, (res) => {
    res.resume();
    done(new URL(res.headers.location));
  }).on('error', fail);
});

const location = (response) => new URL(response.headers.get('location'), base);

async function waitForApp() {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(base, { redirect: 'manual' });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error('sample app did not start');
}

async function startFlow() {
  const jar = new Map();
  const response = await target.login(jar);
  const authUrl = location(response);
  return { jar, authUrl };
}

try {
  await waitForApp();

  // 1. Successful login
  const { jar, authUrl } = await startFlow();
  assert.equal(authUrl.origin, new URL(idp.issuer.url).origin);
  for (const param of ['state', 'nonce', 'code_challenge']) assert.ok(authUrl.searchParams.get(param), `missing ${param}`);
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authUrl.searchParams.get('login_hint'), 'jane@example.com');
  const callback = await authorize(authUrl);
  const done = await request(jar, callback.pathname + callback.search);
  assert.equal(location(done).pathname, '/dashboard');
  const dashboard = await request(jar, '/dashboard');
  assert.equal(dashboard.status, 200);
  assert.match(await dashboard.text(), /johndoe/);
  console.log('ok: login');

  // 2. Dashboard needs a session
  const anonymous = await request(new Map(), '/dashboard');
  assert.equal(location(anonymous).pathname, '/login');
  console.log('ok: protected route');

  // 3. Tampered state is rejected
  const second = await startFlow();
  const tampered = await authorize(second.authUrl);
  tampered.searchParams.set('state', 'attacker');
  const rejected = await request(second.jar, tampered.pathname + tampered.search);
  assert.equal(location(rejected).search, '?error=oidc_failed');
  assert.equal(location(await request(second.jar, '/dashboard')).pathname, '/login');
  console.log('ok: state mismatch rejected');

  // 4. Callback without the login cookie is rejected
  const orphan = await request(new Map(), callback.pathname + callback.search);
  assert.equal(location(orphan).search, '?error=session_expired');
  console.log('ok: missing session rejected');

  console.log(`PASS ${name}`);
} finally {
  try {
    process.kill(-app.pid);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error; // ESRCH: the app already exited
  }
  await idp.stop();
}
