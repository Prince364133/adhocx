import { Module, forwardRef } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DispatchModule } from '../dispatch/dispatch.module';
import { LedgerModule } from '../ledger/ledger.module';
import { LocationsModule } from '../locations/locations.module';
import { PricingModule } from '../pricing/pricing.module';
import { ReferralsModule } from '../drivers/referrals/referrals.module';
import { RedisModule } from '../../redis/redis.module';
import { TripsService } from './trips.service';
import { TripsController } from './trips.controller';
import { TripGeofenceMonitorService } from './trip-geofence-monitor.service';

@Module({
  imports: [
    AuthModule,
    DispatchModule,
    LedgerModule,
    LocationsModule,
    ReferralsModule,
    RedisModule,
    forwardRef(() => PricingModule),
  ],
  controllers: [TripsController],
  providers: [TripsService, TripGeofenceMonitorService],
  exports: [TripsService, TripGeofenceMonitorService],
})
export class TripsModule {}
