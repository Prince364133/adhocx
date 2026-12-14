import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { DigioModule } from '../digio/digio.module';
import { GoogleRoutesV2Adapter } from '../../domains/corporate/routing/google-routes-v2.adapter';

@Module({
  imports: [DigioModule],
  controllers: [AdminController],
  providers: [AdminService, GoogleRoutesV2Adapter],
  exports: [AdminService],
})
export class AdminModule {}
