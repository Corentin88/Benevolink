import { Module, forwardRef } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { UserModule } from 'src/user/user.module';
import { JwtModule, type JwtSignOptions } from '@nestjs/jwt';
import { ConfigService, ConfigModule } from '@nestjs/config';
import { SessionService } from './session.service';
import { AccountSecurityModule } from './account-security/account-security.module';

@Module({
  /** Si tu utilises un service dans un constructor,
      le module doit :
      soit le déclarer dans providers
      soit importer un module qui l’exporte
   */
  imports: [
    forwardRef(() => UserModule),
    AccountSecurityModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      global: true,
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('SECRET_KEY'),
        signOptions: {
          expiresIn: process.env
            .TIME_ACCESS_TOKEN as JwtSignOptions['expiresIn'],
        },
      }),
    }),
  ],

  controllers: [AuthController],
  // AuthGuard et RolesGuard sont enregistrés une seule fois, comme guards globaux, dans AppModule
  // (un second enregistrement ici les faisait exécuter deux fois par requête).
  providers: [AuthService, SessionService],
  exports: [AuthService, SessionService],
})
export class AuthModule {}
