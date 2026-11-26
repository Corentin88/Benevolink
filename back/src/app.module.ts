import { DiscoveryModule } from './discovery/discovery.module';
import { ImageAssetModule } from './image-asset/image-asset.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UserModule } from './user/user.module';
import { AccountModule } from './account/account.module';
import { ClubModule } from './club/club.module';
import { AddressModule } from './address/address.module';
import { DomainModule } from './domain/domain.module';
import { MediaAssociationModule } from './media_association/media_association.module';
import { ProfilModule } from './profil/profil.module';
import { EventModule } from './event/event.module';
import { TaskModule } from './task/task.module';
import { ScheduleModule } from './schedule/schedule.module';
import { ApplicationModule } from './application/application.module';
import { AttendanceModule } from './attendance/attendance.module';
import { KarmaModule } from './karma/karma.module';
import { BadgeModule } from './badge/badge.module';
import { NotificationModule } from './notification/notification.module';
import { SkillModule } from './skill/skill.module';
import { SkillCategoryModule } from './skill_category/skill_category.module';
import { TaskPresetModule } from './task_preset/task_preset.module';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthGuard } from './auth/guards/auth.guard';
import { RolesGuard } from './auth/guards/roles.guard';
import { LogsModule } from './logsMs/logs.module';
import { LoggingInterceptor } from './utils/interceptors/logging.interceptor';
import { NatsModule } from './nats/nats.module';
import { ReviewModule } from './review/review.module';
import { ChatModule } from './chat/chat.module';
import { AntivirusModule } from './antivirus/antivirus.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    UserModule,
    AccountModule,
    ClubModule,
    AddressModule,
    DomainModule,
    MediaAssociationModule,
    ProfilModule,
    EventModule,
    TaskModule,
    ScheduleModule,
    ApplicationModule,
    AttendanceModule,
    KarmaModule,
    BadgeModule,
    NotificationModule,
    SkillModule,
    SkillCategoryModule,
    TaskPresetModule,
    LogsModule,
    NatsModule,
    ReviewModule,
    AntivirusModule,
    ChatModule,
    DiscoveryModule,
    ImageAssetModule,
    ThrottlerModule.forRoot({
      throttlers: [
        {
          ttl: 60000,
          limit: 150, // a modifier à 10
        },
      ],
    }),
  ],

  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor, // ✅ NestJS injecte NatsService et ConfigService automatiquement
    },
  ],
})
export class AppModule {}
