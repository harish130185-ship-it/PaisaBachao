#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * Generates a valid Android App Links assetlinks.json file WITHOUT committing a fake release SHA-256.
 *
 * Usage:
 *   node scripts/generate-assetlinks.mjs \
 *     --pkg in.paisabachao.app \
 *     --sha256 "AA:BB:CC:..." \
 *     --out public/.well-known/assetlinks.json
 *
 * For Google Play, pass ONLY the App signing key certificate SHA-256 (NOT the upload key).
 * For a direct release APK, pass the certificate SHA-256 that actually signed that APK.
 * Never put a fake or debug fingerprint on paisabachao.railplus.in; use a separate staging domain for debug testing.
 * Retrieve the real SHA-256 from Google Play Console (App Integrity) or `keytool -list -v`.
 */

const SHA256_RE = /^([0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2}$/;
const PKG_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

function parseArgs(argv) {
  let pkg = 'in.paisabachao.app';
  let out = 'public/.well-known/assetlinks.json';
  const fingerprints = [];

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--pkg' && argv[i + 1]) {
      pkg = argv[++i].trim();
    } else if (arg === '--out' && argv[i + 1]) {
      out = argv[++i].trim();
    } else if (arg === '--sha256' && argv[i + 1]) {
      const parts = argv[++i]
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      fingerprints.push(...parts);
    }
  }
  return { pkg, out, fingerprints };
}

const { pkg, out, fingerprints } = parseArgs(process.argv);

if (!PKG_RE.test(pkg)) {
  console.error(`Invalid Android package name: ${pkg}`);
  process.exit(1);
}

if (fingerprints.length === 0) {
  console.error(
    'Missing --sha256 fingerprint(s). Pass the actual signing certificate SHA-256 from Play Console or keytool.',
  );
  process.exit(1);
}

const unique = Array.from(new Set(fingerprints));
for (const fp of unique) {
  if (!SHA256_RE.test(fp)) {
    console.error(`Invalid SHA-256 certificate fingerprint format: ${fp}`);
    process.exit(1);
  }
}

const payload = [
  {
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: pkg,
      sha256_cert_fingerprints: unique,
    },
  },
];

const targetPath = resolve(process.cwd(), out);
mkdirSync(dirname(targetPath), { recursive: true });
writeFileSync(targetPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
console.log(`Wrote valid assetlinks.json for ${pkg} (${unique.length} fingerprint(s)) -> ${targetPath}`);
