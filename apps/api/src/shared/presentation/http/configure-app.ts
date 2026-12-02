import { type INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';

import { AppConfig } from '../../../config/app-config';
import { RealtimeIoAdapter } from '../../../modules/collaboration/presentation/realtime-io.adapter';

export const API_PREFIX = 'api';

/**
 * HTTP pipeline shared by `main.ts` and integration tests, so tests exercise the real configuration.
 * Routes: /api/v1/... (versioned), /api/health/* (version-neutral), /api/docs (Swagger UI).
 */
export function configureApp(app: INestApplication): void {
  const config = app.get(AppConfig);

  app.useLogger(app.get(Logger));
  // One proxy hop (Nginx): makes req.ip the real client address for rate limiting and session metadata.
  (app as NestExpressApplication).set('trust proxy', 1);
  app.use(
    helmet({
      // JSON API: CSP matters only for Swagger UI, which is disabled in production.
      contentSecurityPolicy: config.isProduction ? undefined : false,
    }),
  );
  // Operation batches with freehand strokes exceed Express's default 100 kB JSON limit (Nginx allows 25 MB).
  (app as NestExpressApplication).useBodyParser('json', { limit: '2mb' });
  app.use(cookieParser());
  app.setGlobalPrefix(API_PREFIX);
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.enableCors({ origin: config.webUrl, credentials: true });
  app.useWebSocketAdapter(new RealtimeIoAdapter(app, config.webUrl));
  app.enableShutdownHooks();

  if (!config.isProduction) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Board API')
        .setDescription('Collaborative whiteboard REST API')
        .setVersion('1')
        .addBearerAuth()
        .addCookieAuth('board_at')
        .build(),
    );
    SwaggerModule.setup(`${API_PREFIX}/docs`, app, document, {
      jsonDocumentUrl: `${API_PREFIX}/docs-json`,
    });
  }
}
