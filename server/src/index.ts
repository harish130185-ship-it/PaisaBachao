import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { env } from './env.js';
import { accountRouter } from './routes/account.js';
import { backupRouter } from './routes/backup.js';
import { basketRouter } from './routes/basket.js';
import { contactRouter } from './routes/contact.js';
import { healthRouter } from './routes/health.js';
import { offersRouter } from './routes/offers.js';
import { providersRouter } from './routes/providers.js';
import { rechargeRouter } from './routes/recharge.js';

const app = express();

app.use(
  cors({
    origin:
      env.corsOrigin === '*'
        ? true
        : env.corsOrigin
            .split(',')
            .map((o) => o.trim().replace(/\/+$/, ''))
            .filter(Boolean),
    credentials: true,
  }),
);
app.use(express.json({ limit: '2mb' }));

app.use('/api/health', healthRouter);
app.use('/api/providers', providersRouter);
app.use('/api/basket', basketRouter);
app.use('/api/recharge', rechargeRouter);
app.use('/api/offers', offersRouter);
app.use('/api/contact', contactRouter);
app.use('/api/account', accountRouter);
app.use('/api/backup', backupRouter);

const currentDir = path.dirname(fileURLToPath(import.meta.url));
// In compiled output: dist-server/server/src -> project root is ../../../
const distDir = path.resolve(currentDir, '../../../dist');
const indexHtml = path.join(distDir, 'index.html');

if (fs.existsSync(indexHtml)) {
  app.use(express.static(distDir));
  app.use((req, res) => {
    if (
      req.path === '/api' ||
      req.path.startsWith('/api/') ||
      req.path.startsWith('/assets/') ||
      /\.[a-zA-Z0-9]+$/.test(req.path)
    ) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.sendFile(indexHtml);
  });
}

app.listen(env.port, '127.0.0.1', () => {
  console.log(`PaisaBachao API server listening on http://127.0.0.1:${env.port}`);
});
