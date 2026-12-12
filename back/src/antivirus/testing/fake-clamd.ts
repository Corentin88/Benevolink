import { AddressInfo, Server, createServer } from 'node:net';

/** Faux clamd : enregistre le flux reçu et renvoie la réponse demandée. */
export function fakeClamd(reply: (received: Buffer) => string | null) {
  const received: Buffer[] = [];
  const server: Server = createServer((socket) => {
    const parts: Buffer[] = [];
    socket.on('data', (d) => {
      parts.push(d);
      const all = Buffer.concat(parts);
      const ended =
        all.toString('latin1').startsWith('zPING') ||
        (all.length >= 14 && all.subarray(-4).equals(Buffer.alloc(4)));
      if (!ended) return;
      received.push(all);
      const r = reply(all);
      if (r === null) socket.destroy();
      else socket.end(`${r}\0`);
    });
  });
  return new Promise<{
    port: number;
    received: Buffer[];
    close: () => Promise<void>;
  }>((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve({
        port: (server.address() as AddressInfo).port,
        received,
        close: () => new Promise((r) => server.close(() => r())),
      }),
    ),
  );
}
