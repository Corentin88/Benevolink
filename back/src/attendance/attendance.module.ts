import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { KarmaModule } from 'src/karma/karma.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';

@Module({
  imports: [ResourceAccessModule, KarmaModule],
  controllers: [AttendanceController],
  providers: [AttendanceService],
})
export class AttendanceModule {}
