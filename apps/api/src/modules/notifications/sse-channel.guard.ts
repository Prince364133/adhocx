import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { AuthUserDto } from '@adhocx/contracts';
import { NotificationsService } from './notifications.service';

/**
 * Guards `GET /notifications/events` (SSE). Runs after JwtAuthGuard and
 * authorizes the requested `?channel=` against the caller's identity via
 * {@link NotificationsService.authorizeRealtimeChannel}. The resolved channel
 * is stashed on `request.sseChannel` for the handler.
 */
@Injectable()
export class SseChannelGuard implements CanActivate {
  constructor(private readonly notificationsService: NotificationsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user as AuthUserDto | undefined;
    if (!user?.id) {
      return false;
    }
    const channel = request.query?.channel as string | undefined;
    const authorized = await this.notificationsService.authorizeRealtimeChannel(
      user,
      channel,
    );
    request.sseChannel = authorized;
    request.sseExtraChannels =
      await this.notificationsService.resolveAliasChannels(user.id, authorized);
    return true;
  }
}
