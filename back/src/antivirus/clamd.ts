import { Socket } from 'node:net';

/**
 * Client clamd minimal (protocole INSTREAM sur TCP, lot 7g) sans dépendance. Seule la réponse
 * exacte « stream: OK » vaut fichier sain ; toute autre issue (délai, coupure, réponse inattendue,
 * erreur du moteur, taille dépassée) lève `AntivirusUnavailableError` : une analyse incomplète
 * n'est JAMAIS considérée comme réussie.
 */

export class AntivirusUnavailableError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export type ScanVerdict =
  | { status: 'clean' }
  | { status: 'infected'; signature: string };

export interface ClamdTarget {
  host: string;
  port: number;
  timeoutMs: number;
}

const CHUNK = 64 * 1024;

function exchange(
  target: ClamdTarget,
  write: (socket: Socket) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    const parts: Buffer[] = [];
    let settled = false;
    const done = (error: AntivirusUnavailableError | null, reply?: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
      else resolve(reply ?? '');
    };
    socket.setTimeout(target.timeoutMs, () =>
      done(new AntivirusUnavailableError('SCAN_TIMEOUT')),
    );
    socket.on('error', () =>
      done(new AntivirusUnavailableError('SCAN_UNREACHABLE')),
    );
    socket.on('data', (d: Buffer) => {
      parts.push(d);
      if (Buffer.concat(parts).length > 4096)
        done(new AntivirusUnavailableError('SCAN_BAD_REPLY'));
    });
    socket.on('end', () => {
      const reply = Buffer.concat(parts)
        .toString('utf8')
        .replace(/\0/g, '')
        .trim();
      done(null, reply);
    });
    socket.connect(target.port, target.host, () => write(socket));
  });
}

/** Disponibilité du moteur (PING → PONG). */
export async function clamdPing(target: ClamdTarget): Promise<boolean> {
  try {
    const reply = await exchange(target, (s) => s.end('zPING\0'));
    return reply === 'PONG';
  } catch {
    return false;
  }
}

/** Analyse d'un contenu en mémoire (fichiers ≤ 10 Mo). */
export async function clamdScan(
  target: ClamdTarget,
  content: Buffer,
): Promise<ScanVerdict> {
  const reply = await exchange(target, (socket) => {
    socket.write('zINSTREAM\0');
    for (let i = 0; i < content.length; i += CHUNK) {
      const chunk = content.subarray(i, i + CHUNK);
      const size = Buffer.alloc(4);
      size.writeUInt32BE(chunk.length, 0);
      socket.write(size);
      socket.write(chunk);
    }
    socket.end(Buffer.alloc(4)); // fin du flux
  });
  return parseReply(reply);
}

/** Interprétation stricte de la réponse clamd. */
export function parseReply(reply: string): ScanVerdict {
  if (reply === 'stream: OK') return { status: 'clean' };
  const found = /^stream: (.+) FOUND$/.exec(reply);
  if (found) return { status: 'infected', signature: found[1].slice(0, 120) };
  if (/size limit exceeded/i.test(reply))
    throw new AntivirusUnavailableError('SCAN_SIZE_LIMIT');
  throw new AntivirusUnavailableError(reply ? 'SCAN_ERROR' : 'SCAN_NO_REPLY');
}
