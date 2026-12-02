import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { corsOrigins } from './utils/cors-origins';
import { PrismaTransactionFilter } from './utils/filters/prisma-transaction.filter';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureHttpServer } from './utils/trust-proxy';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Adresse réelle du client derrière nginx (limitation de fréquence par IP), sans X-Powered-By
  await configureHttpServer(app);
  app.enableCors({
    // FRONTEND_URL et, en local, son alias localhost / 127.0.0.1 (une session par hôte)
    origin: corsOrigins(process.env.FRONTEND_URL),
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) => {
        const messages = errors.flatMap((error) => {
          if (error.children && error.children.length > 0) {
            return error.children.flatMap((child) =>
              Object.values(child.constraints ?? {}).map(
                (msg) => `${error.property}.${child.property}: ${msg}`,
              ),
            );
          }
          return Object.values(error.constraints ?? {});
        });
        return new BadRequestException(messages);
      },
    }),
  );
  // C2 : conflits transactionnels → 409, délais de transaction → 503 (HTTP seulement)
  app.useGlobalFilters(
    new PrismaTransactionFilter(app.get(HttpAdapterHost).httpAdapter),
  );
  // PORT : seulement pour un backend lancé hors Docker (recette E2E isolée) ; Docker = 3000
  await app.listen(Number(process.env.PORT) || 3000);
}
void bootstrap();
