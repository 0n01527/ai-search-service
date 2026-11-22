#!/usr/bin/env node
/**
 * 첫 소유자 계정 만들기 (Day 11). 비밀번호는 여기서 PBKDF2로 해시하고, D1에는 해시만 들어간다.
 * 사용법:
 *   node scripts/create-owner.mjs --email me@example.com --name 도윤 [--locale ko] [--local | --remote]
 *   비밀번호는 DMI_OWNER_PASSWORD 환경 변수나 입력 프롬프트로 받는다 (셸 기록에 남지 않게).
 * --remote는 노트북에서 `wrangler login` 뒤에만 쓴다.
 */
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { webcrypto as crypto } from 'node:crypto';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]);
  return acc;
}, []));
const email = String(args.email ?? '').trim().toLowerCase();
const name = String(args.name ?? email.split('@')[0]);
const locale = args.locale === 'en' ? 'en' : 'ko';
const iterations = Number(process.env.PBKDF2_ITERATIONS ?? 50_000);
if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(email)) { console.error('--email이 필요합니다'); process.exit(1); }

let password = process.env.DMI_OWNER_PASSWORD;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question('비밀번호(8자 이상): ');
  rl.close();
}
if (!password || password.length < 8) { console.error('비밀번호는 8자 이상이어야 합니다'); process.exit(1); }

const b64url = (b) => Buffer.from(b).toString('base64url');
export async function hashPassword(pw, iter) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
  return `pbkdf2-sha256$${iter}$${b64url(salt)}$${b64url(bits)}`;
}

const id = `${Date.now().toString(36).padStart(9, '0')}${b64url(crypto.getRandomValues(new Uint8Array(9)))}`;
const hash = await hashPassword(password, iterations);
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sql = `INSERT INTO users (id, email, display_name, password_hash, role, locale, status, created_at) SELECT ${q(id)}, ${q(email)}, ${q(name)}, ${q(hash)}, 'owner', ${q(locale)}, 'active', ${Date.now()} WHERE NOT EXISTS (SELECT 1 FROM users);`;

if (args.print) { console.log(sql); process.exit(0); }
const where = args.remote ? ['--remote'] : ['--local', '--env', 'local'];
const db = args.remote ? 'dropmyinfo' : 'dropmyinfo-local';
execFileSync('npx', ['wrangler', 'd1', 'execute', db, ...where, '--command', sql], { stdio: 'inherit', cwd: new URL('../apps/api/', import.meta.url) });
console.log(`소유자 ${email} 를 만들었습니다 (이미 사용자가 있으면 아무 일도 하지 않습니다).`);
