import http from 'http';
import { createApp } from './app';
import { assertSecureProductionConfig, env } from './config/env';
import { connectMongoDB, disconnectMongoDB } from './db/connection';
import { initSocketServer } from './realtime/socketServer';
import { outboxDispatcher } from './realtime/outbox';

async function bootstrap() {
  assertSecureProductionConfig();
  await connectMongoDB();

  const app = createApp();
  const server = http.createServer(app);
  server.requestTimeout = 30000;
  server.headersTimeout = 35000;
  server.keepAliveTimeout = 65000;
  const railwayProvider = null;
  initSocketServer(server);
  await outboxDispatcher.start();

  server.listen(env.port, '0.0.0.0', () => {
    console.log(`[MAHSR Backend] Listening on http://0.0.0.0:${env.port}`);
    console.log(`[MAHSR Backend] API docs available at http://localhost:${env.port}/api/docs`);
  });

  const shutdown = async () => {
    console.log('[MAHSR Backend] Shutting down gracefully...');
    void railwayProvider;
    await outboxDispatcher.stop();
    server.close(async () => {
      await disconnectMongoDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[MAHSR Backend] Fatal startup error:', err);
  process.exit(1);
});
