import { Module, forwardRef } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { UserModule } from 'src/user/user.module';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService, ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './guards/auth.guard';
import { RolesGuard } from './guards/roles.guard';


@Module({
  /** Si tu utilises un service dans un constructor,
      le module doit :
      soit le déclarer dans providers
      soit importer un module qui l’exporte
   */
  imports: [forwardRef(() => UserModule),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      global: true,
      useFactory: (config: ConfigService) => ({ secret: config.get<string>('SECRET_KEY'), signOptions: { expiresIn: process.env.TIME_ACCESS_TOKEN as any } }),
    }),],

  controllers: [AuthController],
  providers: [AuthService,{
    provide: APP_GUARD,
    useClass: AuthGuard,
  },{
    provide: APP_GUARD,
    useClass: RolesGuard,
  }],
  exports: [AuthService],
})

export class AuthModule {

}
