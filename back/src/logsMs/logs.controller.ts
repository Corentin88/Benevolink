import { Controller, Get, Post } from '@nestjs/common';
import { LogsService } from './logs.service';
import { NatsService } from '../nats/nats.service';



@Controller()
export class LogsController {
  constructor(
    private readonly LogService: LogsService,
    private readonly natsService: NatsService
  ) {}

  @Get()
  getHello(): string {
    return this.LogService.getHello();
  }


}
