try {
  process.loadEnvFile?.();
} catch {}

import { PrismaClient } from '@prisma/client';
import { runSyncCycle } from '../server/syncWorker.js';

const prisma = new PrismaClient();

async function main() {
  console.log('--- GOOGLE SHEETS BACKGROUND SYNC RUN ---');
  const summary = await runSyncCycle(prisma);
  console.log('Sync Summary:', JSON.stringify(summary, null, 2));
}

main()
  .catch((err) => {
    console.error('Sync failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
