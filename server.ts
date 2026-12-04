import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAllowedOrigins } from './server/config.js';
import { createApiRouter } from './server/routes.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = getAllowedOrigins();
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Methods',
        'GET,POST,PATCH,DELETE,OPTIONS'
      );
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type,Authorization'
      );
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  // Mount Backend API routes BEFORE Vite / static middlewares
  app.use('/api', createApiRouter());

  // API error handler (e.g. Multer file size / JSON parse errors)
  app.use(
    '/api',
    (err: Error, _req: Request, res: Response, _next: NextFunction) => {
      return res.status(400).json({ error: err.message || 'Bad request.' });
    }
  );

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');

    const landingVite = await createViteServer({
      root: path.resolve(__dirname, '1_landing_page'),
      configFile: path.resolve(__dirname, '1_landing_page/vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
    });

    const authVite = await createViteServer({
      root: path.resolve(__dirname, '2_sign_in'),
      configFile: path.resolve(__dirname, '2_sign_in/vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
    });

    const chatVite = await createViteServer({
      root: path.resolve(__dirname, '3_chat_page'),
      configFile: path.resolve(__dirname, '3_chat_page/vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
    });

    // Serve 3_chat_page unbundled assets when requested at root /src/assets
    app.use(
      '/src/assets',
      express.static(path.resolve(__dirname, '3_chat_page/src/assets'))
    );

    app.use((req, res, next) => {
      const urlPath = req.path;
      if (urlPath === '/auth') {
        const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        return res.redirect(302, `/auth/${qs}`);
      }
      if (urlPath === '/chat') {
        const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        return res.redirect(302, `/chat/${qs}`);
      }
      if (urlPath.startsWith('/auth/')) {
        return authVite.middlewares(req, res, next);
      }
      if (urlPath.startsWith('/chat/')) {
        return chatVite.middlewares(req, res, next);
      }
      return landingVite.middlewares(req, res, next);
    });
  } else {
    const landingDist = path.resolve(__dirname, '1_landing_page/dist');
    const authDist = path.resolve(__dirname, '2_sign_in/dist');
    const chatDist = path.resolve(__dirname, '3_chat_page/dist');

    app.use('/src/assets', express.static(path.resolve(chatDist, 'src/assets')));
    app.use('/auth', express.static(authDist));
    app.use('/chat', express.static(chatDist));
    app.use('/', express.static(landingDist));

    app.get('/auth/*', (_req, res) => {
      res.sendFile(path.resolve(authDist, 'index.html'));
    });
    app.get('/chat/*', (_req, res) => {
      res.sendFile(path.resolve(chatDist, 'index.html'));
    });
    app.get('*', (_req, res) => {
      const indexPath = path.resolve(landingDist, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Not built');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Research AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
