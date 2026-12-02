import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * Proxy de confiance (limitation de fréquence par adresse IP du visiteur).
 *
 * Chemin réel en Docker : navigateur → nginx du frontend → backend:3000. nginx REMPLACE
 * X-Forwarded-For par l'adresse qu'il voit (`$remote_addr`) : l'en-tête envoyé par un visiteur
 * n'atteint jamais le backend. Le backend ne croit X-Forwarded-For que si le pair TCP direct est
 * ce nginx-là (`TRUSTED_PROXIES` : noms de conteneur ou adresses IP, résolus régulièrement car
 * l'adresse d'un conteneur recréé change). Tout autre pair — un conteneur du réseau partagé
 * `sgbd_default` (phpMyAdmin, MariaDB…), un accès direct depuis l'hôte — est compté sous sa propre
 * adresse, X-Forwarded-For ignoré : impossible de se faire passer pour un autre visiteur.
 * Sans `TRUSTED_PROXIES` (tests, backend E2E lancé sur l'hôte) : aucun proxy de confiance.
 */
export const TRUSTED_PROXIES_REFRESH_MS = 10_000;

type Resolver = (host: string) => Promise<string[]>;

const dnsResolve: Resolver = async (host) =>
  (await lookup(host, { all: true })).map((a) => a.address);

/** Adresse IPv4 vue en IPv6 (`::ffff:172.29.0.5`) ramenée à sa forme IPv4. */
const normalize = (address: string) =>
  address.startsWith('::ffff:') ? address.slice(7) : address;

export function parseTrustedProxies(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export class TrustedProxies {
  private addresses = new Set<string>();

  constructor(
    private readonly entries: string[],
    private readonly resolve: Resolver = dnsResolve,
  ) {}

  /** Résout les noms ; un nom introuvable (conteneur arrêté) n'accorde aucune confiance. */
  async refresh(): Promise<void> {
    const next = new Set<string>();
    for (const entry of this.entries) {
      if (isIP(entry)) {
        next.add(normalize(entry));
        continue;
      }
      try {
        for (const address of await this.resolve(entry))
          next.add(normalize(address));
      } catch {
        // Nom non résolu : ses requêtes sont comptées sous l'adresse du proxy (sans contournement)
      }
    }
    this.addresses = next;
  }

  /**
   * Fonction `trust proxy` d'Express : seul le pair TCP direct (rang 0) peut être de confiance.
   * `req.ip` vaut alors la DERNIÈRE adresse de X-Forwarded-For, celle écrite par nginx.
   */
  readonly trust = (address: string, hop: number): boolean =>
    hop === 0 && this.addresses.has(normalize(address));
}

/** Application Nest sur Express (`NestExpressApplication`, quel que soit le type du serveur). */
interface ExpressSettings {
  set(setting: string, value: unknown): unknown;
  disable(setting: string): unknown;
}

/**
 * Réglages HTTP communs (main.ts et tests) : proxy de confiance, sans X-Powered-By.
 * Renvoie l'arrêt du rafraîchissement périodique des adresses.
 */
export async function configureHttpServer(
  app: ExpressSettings,
  entries = parseTrustedProxies(process.env.TRUSTED_PROXIES),
  resolve?: Resolver,
): Promise<() => void> {
  const proxies = new TrustedProxies(entries, resolve);
  app.set('trust proxy', proxies.trust);
  // Aucune indication de la technologie du serveur
  app.disable('x-powered-by');
  await proxies.refresh();
  if (!entries.some((entry) => !isIP(entry))) return () => undefined;
  const timer = setInterval(
    () => void proxies.refresh(),
    TRUSTED_PROXIES_REFRESH_MS,
  );
  timer.unref();
  return () => clearInterval(timer);
}
