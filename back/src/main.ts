import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { NatsService } from './nats/nats.service';
import { LoggingInterceptor } from './utils/interceptors/logging.interceptor';
import { ConfigService } from '@nestjs/config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors({
    origin: process.env.FRONTEND_URL,
    credentials: true,
  });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors) => {
      const messages = errors.flatMap((error) => {
        if (error.children && error.children.length > 0) {
          return error.children.flatMap((child) =>
            Object.values(child.constraints ?? {}).map(
              (msg) => `${error.property}.${child.property}: ${msg}`
            )
          );
        }
        return Object.values(error.constraints ?? {});
      });
      return new BadRequestException(messages);
    },
  }));
  // const natsService = app.get(NatsService);
  // const configService = app.get(ConfigService);
  // app.useGlobalInterceptors(new LoggingInterceptor(natsService, configService));

  await app.listen(3000);
}
bootstrap();
