import { Controller } from '@nestjs/common';
import { LogsService, type LogPayload } from './logs.service';
import { EventPattern, Payload } from '@nestjs/microservices';

@Controller()
export class LogsController {
  constructor(private readonly logsService: LogsService) {}

  @EventPattern('log.created')
  async handleLog(@Payload() payload: LogPayload) {
    await this.logsService.logAction(payload);
  }

  /* @MessagePattern('Get_logs')
  async getLogs(
    @Payload() payload: any
  ) {
    try {
      await this.logsService.logAction(payload);
      return { status: 'ok' }; // renvoie quelque chose au sender
    } catch (e) {
      console.error('Erreur lors du log', e);
      return { status: 'error', message: e.message };
    }
  }*/
}
