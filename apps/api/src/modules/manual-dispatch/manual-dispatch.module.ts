import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DispatchModule } from '../dispatch/dispatch.module';
import { LocationsModule } from '../locations/locations.module';
import { PricingModule } from '../pricing/pricing.module';
import { TelemetryStreamHub } from '../../domains/corporate/tracking/telemetry-stream-hub';
import { ManualDispatchController } from './manual-dispatch.controller';
import { ManualDispatchService } from './manual-dispatch.service';

@Module({
  imports: [AuthModule, DispatchModule, LocationsModule, PricingModule],
  controllers: [ManualDispatchController],
  providers: [ManualDispatchService, TelemetryStreamHub],
  exports: [ManualDispatchService],
})
export class ManualDispatchModule {}
