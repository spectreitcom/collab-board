import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module';
import { AppConfig } from './config/app-config';
import { configureApp } from './shared/presentation/http/configure-app';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  configureApp(app);
  // Listen on all interfaces (IPv4 + IPv6) so the container is reachable from Nginx.
  await app.listen(app.get(AppConfig).port, '::');
}

void bootstrap();
