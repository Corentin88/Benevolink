import { Injectable } from '@nestjs/common';
import {
  AntivirusUnavailableError,
  ClamdTarget,
  ScanVerdict,
  clamdPing,
  clamdScan,
} from './clamd';

/** Délais avant nouvel essai d'analyse (moteur indisponible), puis refus à 24 h. */
export const SCAN_RETRY_MS = [
  60_000,
  2 * 60_000,
  5 * 60_000,
  10 * 60_000,
  30 * 60_000,
];
export const SCAN_GIVE_UP_MS = 24 * 3_600_000;

export function nextScanDelay(attempts: number): number {
  return SCAN_RETRY_MS[
    Math.min(Math.max(attempts - 1, 0), SCAN_RETRY_MS.length - 1)
  ];
}

/**
 * Service antivirus réutilisable (chat, justificatifs, contestations) : ClamAV auto-hébergé
 * (`CLAMAV_HOST`, `CLAMAV_PORT`), concurrence bornée (`CLAMAV_CONCURRENCY`, 2 par défaut).
 * Non configuré = indisponible : les fichiers restent en quarantaine (jamais mis à disposition).
 */
@Injectable()
export class AntivirusService {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  get target(): ClamdTarget | null {
    const host = process.env.CLAMAV_HOST;
    if (!host) return null;
    return {
      host,
      port: Number(process.env.CLAMAV_PORT ?? 3310),
      timeoutMs: Number(process.env.CLAMAV_TIMEOUT_MS ?? 60_000),
    };
  }

  get concurrency() {
    return Math.max(1, Number(process.env.CLAMAV_CONCURRENCY ?? 2));
  }

  async available(): Promise<boolean> {
    const t = this.target;
    return t ? clamdPing(t) : false;
  }

  /** Analyse ; lève `AntivirusUnavailableError` si le verdict n'est pas certain. */
  async scan(content: Buffer): Promise<ScanVerdict> {
    const t = this.target;
    if (!t) throw new AntivirusUnavailableError('SCAN_NOT_CONFIGURED');
    await this.acquire();
    try {
      return await clamdScan(t, content);
    } finally {
      this.release();
    }
  }

  private acquire() {
    if (this.active < this.concurrency) {
      this.active++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private release() {
    const next = this.waiting.shift();
    if (next) next();
    else this.active--;
  }
}
