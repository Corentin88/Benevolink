/**
 * URL de l'API (lot 4e). En local, l'application est ouverte indifféremment sur `localhost` ou
 * `127.0.0.1` : l'API configurée sur l'un des deux hôtes est appelée sur l'hôte de la page.
 * Page et API restent ainsi sur le même site (cookie de refresh `SameSite=Strict` envoyé) et
 * chaque hôte garde sa propre session (cookie jamais partagé entre les deux).
 * Toute autre configuration (domaine réel, URL relative) est utilisée telle quelle.
 */
const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

export function resolveApiUrl(configured: string, pageHost: string): string {
  const trimmed = configured.replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return trimmed; // URL relative (proxy) : rien à aligner
  }
  if (LOCAL_HOSTS.includes(url.hostname) && LOCAL_HOSTS.includes(pageHost) && url.hostname !== pageHost) {
    url.hostname = pageHost;
    return url.toString().replace(/\/+$/, "");
  }
  return trimmed;
}

export const API_URL = resolveApiUrl(
  import.meta.env?.VITE_API_URL ?? "",
  typeof window === "undefined" ? "" : window.location.hostname,
);
