
import { Module } from '@nestjs/common';
import { LogsController } from './logs.controller';
import { LogsService } from './logs.service';
import { DatabaseModule } from '../database/database.module';
import { LogsModel } from './logs.model';

@Module({
  imports: [DatabaseModule],
  controllers: [LogsController],
  providers: [
    LogsService,
    { provide: 'LOGS_MODEL', useValue: LogsModel },
  ],
  exports: [LogsService],
})
export class LogsModule {}
