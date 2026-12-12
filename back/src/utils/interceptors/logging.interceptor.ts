import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, catchError, throwError } from 'rxjs';
import { randomUUID } from 'crypto';
import { Prisma } from 'prisma/generated/prisma/client';
import type { OptionalAuthRequest } from '../../auth/authenticated-request';

/** Au-delà de ce délai, une requête réussie est signalée comme lente. */
export const SLOW_REQUEST_MS = 2_000;

type LoggedRequest = OptionalAuthRequest & { correlationId?: string };

/** Modèle de la route Express résolue (`/event/:id`), jamais l'URL demandée. */
function routeTemplate(request: object): string {
  const path = (request as { route?: { path?: unknown } }).route?.path;
  return typeof path === 'string' ? path : '(non routée)';
}

/** Réponse Express : statut final et événement de fin d'envoi. */
interface LoggedResponse {
  statusCode?: number;
  once?: (event: 'finish', listener: () => void) => unknown;
}

/** Entrée de journal technique : aucune donnée de requête, de réponse ni de personne. */
export interface RequestLogEntry {
  method: string;
  /** Modèle de route (`/event/:id`), jamais l'URL réelle ni sa chaîne de requête */
  route: string;
  status: number;
  durationMs: number;
  correlationId: string;
  /** Erreurs seulement : classe de l'erreur et code technique Prisma éventuel */
  error?: string;
}

/** Nature technique d'une erreur : nom de classe (+ code Prisma), jamais son message ni sa pile. */
export function errorKind(error: unknown): string {
  const name =
    error instanceof Error ? error.constructor.name || 'Error' : typeof error;
  return error instanceof Prisma.PrismaClientKnownRequestError
    ? `${name} ${error.code}`
    : name;
}

/** Ligne de journal stable et lisible (clé=valeur), sans donnée sensible. */
export function formatEntry(entry: RequestLogEntry): string {
  return [
    `${entry.method} ${entry.route}`,
    `status=${entry.status}`,
    `durationMs=${entry.durationMs}`,
    `correlationId=${entry.correlationId}`,
    ...(entry.error ? [`error=${entry.error}`] : []),
  ].join(' ');
}

/**
 * Journalisation technique locale (Logger NestJS, sortie standard du conteneur). Seules les
 * anomalies sont écrites : erreurs 5xx et erreurs inattendues (niveau error), requêtes réussies
 * plus lentes que `SLOW_REQUEST_MS` (niveau warn). Les requêtes ordinaires et les erreurs 4xx
 * ne sont pas journalisées.
 *
 * Confidentialité : méthode, modèle de route, statut, durée, identifiant de corrélation et
 * nature de l'erreur seulement ; jamais l'URL réelle (paramètres, coordonnées GPS), corps,
 * en-têtes, cookies, jetons, message d'erreur ni pile d'appels.
 *
 * Le statut et la durée sont relevés à la fin de l'envoi (événement `finish`) : statut réel
 * après les filtres d'exception (409 / 503 du filtre transactionnel C2 compris), y compris
 * pour un fichier envoyé en flux. Aucun effet sur la réponse : l'erreur est relancée telle
 * quelle. Contextes non HTTP (WebSocket) : non traités.
 */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const started = Date.now();
    const http = context.switchToHttp();
    const request = http.getRequest<LoggedRequest>();
    const response = http.getResponse<LoggedResponse>();
    // Identifiant de corrélation : conservé s'il existe déjà, créé sinon
    request.correlationId ??= randomUUID();
    let failure: string | undefined;

    // Statut RÉELLEMENT envoyé (après les filtres d'exception) et durée complète
    response.once?.('finish', () => {
      const entry: RequestLogEntry = {
        method: request.method ?? 'UNKNOWN',
        route: routeTemplate(request),
        status: response.statusCode ?? 0,
        durationMs: Date.now() - started,
        correlationId: request.correlationId!,
      };
      if (entry.status >= 500)
        this.logger.error(
          `Erreur serveur : ${formatEntry({ ...entry, error: failure ?? 'HttpResponse' })}`,
        );
      else if (entry.durationMs >= SLOW_REQUEST_MS)
        this.logger.warn(`Requête lente : ${formatEntry(entry)}`);
    });

    return next.handle().pipe(
      catchError((error: unknown) => {
        // Nature seule (classe, code Prisma) ; l'erreur est relancée telle quelle
        failure = errorKind(error);
        return throwError(() => error);
      }),
    );
  }
}
