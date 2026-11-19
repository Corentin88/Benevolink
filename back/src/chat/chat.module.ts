import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { PrincipalTransferService } from './principal-transfer.service';
import { ChatAccessService } from './chat-access.service';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

@Module({
  imports: [ResourceAccessModule],
  controllers: [ChatController],
  providers: [ChatAccessService, ChatService, PrincipalTransferService],
  exports: [ChatAccessService],
})
export class ChatModule {}
