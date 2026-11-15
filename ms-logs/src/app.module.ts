import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { LogsModule } from './logsMs/logs.module';

@Module({
  imports: [DatabaseModule, LogsModule],
  controllers: [],
  providers: [],
})
export class AppModule {}
