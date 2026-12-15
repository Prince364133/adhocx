import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { tenantIsolationExtension } from './tenant-prisma.extension';

function shouldRequireSsl(dbUrl: string): boolean {
  if (!dbUrl || dbUrl.includes('sslmode=')) return false;
  try {
    const host = new URL(dbUrl).hostname.toLowerCase();
    // Skip local loopback and internal Docker Compose service hostnames (e.g. "postgres").
    if (
      !host ||
      !host.includes('.') ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

@Injectable()
export class DatabaseService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  public readonly tenant: any;

  constructor() {
    let dbUrl = process.env.DATABASE_URL || '';
    if (dbUrl && !dbUrl.includes('connection_limit=')) {
      const sep = dbUrl.includes('?') ? '&' : '?';
      dbUrl = `${dbUrl}${sep}connection_limit=15`;
    }
    if (shouldRequireSsl(dbUrl)) {
      const sep = dbUrl.includes('?') ? '&' : '?';
      dbUrl = `${dbUrl}${sep}sslmode=require`;
    }
    super({
      datasources: {
        db: {
          url: dbUrl,
        },
      },
    });
    this.tenant = this.$extends(tenantIsolationExtension);
  }

  async onModuleInit() {
    try {
      await this.$connect();
      this.logger.log('Authoritative PostgreSQL database connected successfully.');
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`PostgreSQL connection not ready at initialization (${errorMsg}). App will serve cached/in-memory states.`);
    }
  }

  async onModuleDestroy() {
    try {
      await this.$disconnect();
      this.logger.log('PostgreSQL database disconnected cleanly.');
    } catch (_) {}
  }
}
