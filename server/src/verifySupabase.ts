import { verifySupabaseConnection } from './lib/supabaseHealth.js';

async function main() {
  const report = await verifySupabaseConnection();
  console.log(JSON.stringify(report, null, 2));

  if (!report.configured || report.secretKeyExposedInFrontend || !report.authReachable || !report.restReachable) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
