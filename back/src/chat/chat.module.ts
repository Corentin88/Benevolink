import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { PrincipalTransferService } from './principal-transfer.service';
import { ChatAccessService } from './chat-access.service';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { ChatMessageService } from './chat-message.service';
import { ChatPresenceService } from './chat-presence.service';
import { ChatRealtimeService } from './chat-realtime.service';
import { ChatGateway } from './chat.gateway';
import { ChatLifecycleService } from './chat-lifecycle.service';
import { ChatAttachmentService } from './chat-attachment.service';
import { SessionService } from 'src/auth/session.service';

@Module({
  imports: [ResourceAccessModule],
  controllers: [ChatController],
  providers: [
    ChatAccessService,
    ChatService,
    PrincipalTransferService,
    ChatMessageService,
    ChatPresenceService,
    ChatRealtimeService,
    ChatGateway,
    ChatLifecycleService,
    ChatAttachmentService,
    SessionService,
  ],
  exports: [ChatAccessService],
})
export class ChatModule {}
