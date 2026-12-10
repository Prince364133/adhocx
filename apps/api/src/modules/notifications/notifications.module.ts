import { Module, Global } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { SseChannelGuard } from './sse-channel.guard';
import { NotificationQueueService } from './notification-queue.service';
import { Msg91Service } from './msg91.service';
import { DatabaseModule } from '../../database/database.module';

@Global()
@Module({
  imports: [DatabaseModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationQueueService, Msg91Service, SseChannelGuard],
  exports: [NotificationsService, NotificationQueueService, Msg91Service],
})
export class NotificationsModule {}
