import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, catchError, tap, throwError } from 'rxjs';
import { randomUUID } from 'crypto';
import { NatsService } from '../../nats/nats.service';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  constructor(private readonly natsService: NatsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const now = Date.now();
    const type = context.getType();

    let data: any = {};
    let correlationId = randomUUID();

    if (type === 'http') {
      const request = context.switchToHttp().getRequest();

      correlationId = request.correlationId || correlationId;
      request.correlationId = correlationId;

      data = {
        method: request.method,
        path: request.url,
        userId: request.user?.userId || null,
      };
    }

    else if (type === 'rpc') {
      const rpcContext = context.switchToRpc();
      const payload = rpcContext.getData();

      correlationId = payload?.correlationId || correlationId;

      data = {
        // pattern : retourne la méthode du controller qui est en train d'etre executée
        pattern: context.getHandler().name,
        userId: payload?.userId || null,
      };
    }

    const controller = context.getClass().name;
    const action = context.getHandler().name;

    const basePayload = {
      ms: process.env.MS_NAME,
      module: controller,
      action,
      type: data.method,
      path:  data.path,
      userId: data.userId,
      correlationId,
    };

    return next.handle().pipe(
      tap(() => {
        this.log({
          ...basePayload,
          status: 'success',
          duration: Date.now() - now,
          ...data,
        });
      }),

      catchError((error) => {
        this.log({
          ...basePayload,
          status: 'error',
          error: {
            message: error.response?.message ?? error.message,
            code: error.status ?? error.code ?? 'UNKNOWN',
            stack: error.stack,
          },
          duration: Date.now() - now,
          ...data,
        });

        return throwError(() => error);
      }),
    );
  }

  private log(data: any) {
    // Émission vers ms-logs (NATS) uniquement si explicitement activée
    if (process.env.NATS_LOGS_ENABLED !== 'true') return;
    this.natsService.emit('log.created', {
      timestamp: new Date(),
      ...data,
    });
  }
}