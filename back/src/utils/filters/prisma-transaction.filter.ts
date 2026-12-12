import {
  ArgumentsHost,
  Catch,
  ConflictException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from 'prisma/generated/prisma/client';

/**
 * Erreurs transactionnelles converties (chantier C2). Codes vérifiés sur Prisma 7.10 et
 * `@prisma/adapter-mariadb` :
 * - 1213 (interblocage) : P2034 sur une requête de modèle, P2010 sur une requête brute ;
 * - 1020 (« Record has changed since last read », détection d'instantané) : erreur MariaDB non
 *   typée par l'adaptateur → P2039 (modèle) ou P2010 (brute), code d'origine dans
 *   `meta.driverAdapterError.cause.originalCode` ;
 * - 1205 (attente de verrou dépassée) : idem, code d'origine 1205 ;
 * - P2028 : erreurs du gestionnaire de transactions. Seules l'EXPIRATION (meta `timeout`) et
 *   l'ouverture impossible dans `maxWait` sont des délais ; « Transaction already closed » ou
 *   « not found » sont des erreurs de programmation, laissées en 500.
 * Toute autre erreur suit le traitement par défaut. Aucun réessai : la transaction a été
 * annulée en entier, le client peut renvoyer sa demande.
 */
export type TransactionFailure = 'conflict' | 'timeout';

const CONFLICT_CODES = new Set(['1020', '1213']);
const TIMEOUT_CODES = new Set(['1205']);
const DRIVER_ERROR_CODES = new Set(['P2010', 'P2039']);
const START_TIMEOUT = 'Unable to start a transaction in the given time';

function originalCode(meta: unknown): string | undefined {
  const cause = (
    meta as
      | { driverAdapterError?: { cause?: { originalCode?: unknown } } }
      | undefined
  )?.driverAdapterError?.cause;
  const code = cause?.originalCode;
  return typeof code === 'string' || typeof code === 'number'
    ? String(code)
    : undefined;
}

export function classifyTransactionError(
  error: unknown,
): TransactionFailure | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  if (error.code === 'P2034') return 'conflict';
  if (DRIVER_ERROR_CODES.has(error.code)) {
    const code = originalCode(error.meta);
    if (code && CONFLICT_CODES.has(code)) return 'conflict';
    if (code && TIMEOUT_CODES.has(code)) return 'timeout';
    return null;
  }
  if (error.code === 'P2028') {
    const meta = error.meta as { timeout?: unknown } | undefined;
    if (typeof meta?.timeout === 'number') return 'timeout';
    if (error.message.includes(START_TIMEOUT)) return 'timeout';
  }
  return null;
}

@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaTransactionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger('Transactions');

  catch(exception: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const failure =
      host.getType() === 'http' ? classifyTransactionError(exception) : null;
    if (!failure) return super.catch(exception, host);
    // Code technique seul : jamais de requête, de paramètre ni de donnée personnelle
    this.logger.warn(
      `Transaction annulée (${failure}, ${exception.code}${
        originalCode(exception.meta) ? `/${originalCode(exception.meta)}` : ''
      })`,
    );
    return super.catch(
      failure === 'conflict'
        ? new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            message:
              'Une modification simultanée a eu lieu : rechargez puis réessayez.',
            code: 'CONCURRENT_UPDATE',
          })
        : new ServiceUnavailableException({
            statusCode: 503,
            error: 'Service Unavailable',
            message:
              'Le service est momentanément surchargé : réessayez dans un instant.',
            code: 'TRANSACTION_TIMEOUT',
          }),
      host,
    );
  }
}
