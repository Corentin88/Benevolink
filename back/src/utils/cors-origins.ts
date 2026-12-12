/**
 * Origines autorisées par CORS (lot 4e) : `FRONTEND_URL`, plus son alias local lorsqu'il désigne
 * `localhost` ou `127.0.0.1` (même protocole, même port). Jamais d'origine générique.
 */
const LOCAL_ALIASES: Record<string, string> = {
  localhost: '127.0.0.1',
  '127.0.0.1': 'localhost',
};

export function corsOrigins(frontendUrl: string | undefined): string[] {
  if (!frontendUrl) return [];
  let url: URL;
  try {
    url = new URL(frontendUrl);
  } catch {
    return [];
  }
  const origins = [url.origin];
  const alias = LOCAL_ALIASES[url.hostname];
  if (alias) {
    url.hostname = alias;
    origins.push(url.origin);
  }
  return origins;
}
