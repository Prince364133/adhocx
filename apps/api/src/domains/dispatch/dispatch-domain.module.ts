import { Module } from '@nestjs/common';
import { DispatchModule } from '../../modules/dispatch/dispatch.module';
import { OffersModule } from '../../modules/offers/offers.module';
import { ManualDispatchModule } from '../../modules/manual-dispatch/manual-dispatch.module';

/**
 * Dispatch Domain (Bounded Context: Spatial Allocation & Offer Engine)
 * Encapsulates H3 spatial candidate matching, 60s atomic driver offers, and allocation waves.
 */
@Module({
  imports: [DispatchModule, OffersModule, ManualDispatchModule],
  exports: [DispatchModule, OffersModule, ManualDispatchModule],
})
export class DispatchDomainModule {}

