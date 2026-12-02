import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';

import { AppConfig } from '../../../config/app-config';
import { CleanupAbandonedUploadsCommand } from '../application';

/** Runs CleanupAbandonedUploadsCommand periodically (ASSET_CLEANUP_INTERVAL_MS; 0 disables it). */
@Injectable()
export class AssetCleanupScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(AssetCleanupScheduler.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly commands: CommandBus,
    private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    const interval = this.config.assetCleanupIntervalMs;
    if (interval <= 0) return;
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.commands.execute(new CleanupAbandonedUploadsCommand());
    } catch (error) {
      this.logger.error({ err: error }, 'Asset cleanup failed');
    } finally {
      this.running = false;
    }
  }
}
