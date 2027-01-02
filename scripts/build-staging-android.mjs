import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as viteBuild } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env.staging.local');
const distStagingDir = path.join(root, 'dist-staging');
const stagingWwwDir = path.join(root, 'android', 'app', 'src', 'staging', 'assets', 'www');

function parseEnv(filePath) {
  const out = {};
  for (const raw of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

if (!fs.existsSync(envPath)) {
  console.error('Missing .env.staging.local. Refusing to build staging APK without explicit staging config.');
  process.exit(1);
}

const stg = parseEnv(envPath);
const stgRef = (stg.STAGING_PROJECT_REF || '').trim().toLowerCase();
const url = (stg.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const pubKey = (stg.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();

let urlRef = null;
try {
  const m = new URL(url).hostname.match(/^([a-z0-9-]+)\.supabase\.co$/i);
  urlRef = m ? m[1].toLowerCase() : null;
} catch {
  urlRef = null;
}

if (!stgRef || !/^[a-z0-9-]+$/.test(stgRef)) {
  console.error('Invalid STAGING_PROJECT_REF in .env.staging.local (remove angle brackets/placeholders).');
  process.exit(1);
}
if (!urlRef || urlRef !== stgRef) {
  console.error('VITE_SUPABASE_URL does not match STAGING_PROJECT_REF in .env.staging.local.');
  process.exit(1);
}
if (!pubKey || pubKey.startsWith('sb_secret_') || !(pubKey.startsWith('sb_publishable_') || pubKey.startsWith('eyJ'))) {
  console.error('VITE_SUPABASE_PUBLISHABLE_KEY must be a client-safe sb_publishable_ (or legacy anon) key.');
  process.exit(1);
}

// Build using an empty temp envDir so Vite NEVER loads .env or .env.local (production config)!
const emptyEnvDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-staging-env-'));
const savedEnv = { ...process.env };
try {
  for (const k of Object.keys(process.env)) {
    if (k.startsWith('VITE_') || k.startsWith('SUPABASE_')) {
      delete process.env[k];
    }
  }
  process.env.VITE_SUPABASE_URL = url;
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = pubKey;
  process.env.VITE_API_BASE_URL = '';
  process.env.VITE_PUBLIC_APP_URL = 'https://staging.paisabachao.invalid';
  process.env.VITE_APP_ENV = 'staging';

  fs.rmSync(distStagingDir, { recursive: true, force: true });
  await viteBuild({
    root,
    configFile: path.join(root, 'vite.config.ts'),
    envDir: emptyEnvDir,
    mode: 'staging',
    build: {
      outDir: distStagingDir,
      emptyOutDir: true,
    },
  });
} finally {
  fs.rmSync(emptyEnvDir, { recursive: true, force: true });
  for (const k of Object.keys(process.env)) {
    if (!(k in savedEnv)) delete process.env[k];
  }
  Object.assign(process.env, savedEnv);
}

// Safety scan: confirm staging ref IS bundled and NO secrets/DB URLs leaked into assets
let foundStagingRef = false;
function scanDir(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) scanDir(full);
    else if (/\.(js|html|css|json)$/i.test(entry.name)) {
      const text = fs.readFileSync(full, 'utf8');
      if (text.includes(`${stgRef}.supabase.co`)) foundStagingRef = true;
      if (/sb_secret_[A-Za-z0-9_-]{10,}/.test(text)) {
        throw new Error(`SECURITY ABORT: real sb_secret_ key leaked into ${entry.name}`);
      }
      if (stg.SUPABASE_SECRET_KEY && text.includes(stg.SUPABASE_SECRET_KEY)) {
        throw new Error(`SECURITY ABORT: SUPABASE_SECRET_KEY leaked into ${entry.name}`);
      }
      if (stg.STAGING_DB_URL && text.includes(stg.STAGING_DB_URL)) {
        throw new Error(`SECURITY ABORT: STAGING_DB_URL leaked into ${entry.name}`);
      }
    }
  }
}
scanDir(distStagingDir);
if (!foundStagingRef) {
  throw new Error('Staging Supabase URL was not found inside dist-staging bundle.');
}

fs.rmSync(stagingWwwDir, { recursive: true, force: true });
fs.mkdirSync(stagingWwwDir, { recursive: true });
fs.cpSync(distStagingDir, stagingWwwDir, { recursive: true });
console.log(`Synced isolated staging bundle -> ${path.relative(root, stagingWwwDir)} (staging ref verified, zero secrets bundled).`);
