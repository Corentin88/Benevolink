import { fakeClamd } from './testing/fake-clamd';
import {
  AntivirusUnavailableError,
  clamdPing,
  clamdScan,
  parseReply,
} from './clamd';

const target = (port: number) => ({
  host: '127.0.0.1',
  port,
  timeoutMs: 2_000,
});

describe('Client clamd (7g)', () => {
  it('protocole INSTREAM : commande, blocs dimensionnés, fin de flux', async () => {
    const clamd = await fakeClamd(() => 'stream: OK');
    const content = Buffer.alloc(150_000, 7);
    expect(await clamdScan(target(clamd.port), content)).toEqual({
      status: 'clean',
    });
    const raw = clamd.received[0];
    expect(raw.toString('latin1', 0, 10)).toBe('zINSTREAM\0');
    expect(raw.readUInt32BE(10)).toBe(65_536);
    expect(raw.subarray(-4)).toEqual(Buffer.alloc(4));
    await clamd.close();
  });

  it('détection : signature rapportée', async () => {
    const clamd = await fakeClamd(() => 'stream: Eicar-Test-Signature FOUND');
    expect(await clamdScan(target(clamd.port), Buffer.from('x'))).toEqual({
      status: 'infected',
      signature: 'Eicar-Test-Signature',
    });
    await clamd.close();
  });

  it('jamais « sain » sans certitude : erreur, coupure, moteur absent, réponse inattendue', async () => {
    const error = await fakeClamd(() => 'INSTREAM size limit exceeded. ERROR');
    await expect(
      clamdScan(target(error.port), Buffer.from('x')),
    ).rejects.toBeInstanceOf(AntivirusUnavailableError);
    await error.close();
    const cut = await fakeClamd(() => null);
    await expect(
      clamdScan(target(cut.port), Buffer.from('x')),
    ).rejects.toBeInstanceOf(AntivirusUnavailableError);
    await cut.close();
    await expect(
      clamdScan(target(cut.port), Buffer.from('x')),
    ).rejects.toMatchObject({
      code: 'SCAN_UNREACHABLE',
    });
    for (const r of [
      '',
      'stream: ok',
      'OK',
      'stream: OK extra',
      'lstat() failed ERROR',
    ])
      expect(() => parseReply(r)).toThrow(AntivirusUnavailableError);
  });

  it('PING / PONG', async () => {
    const clamd = await fakeClamd((raw) =>
      raw.toString().startsWith('zPING') ? 'PONG' : 'x',
    );
    expect(await clamdPing(target(clamd.port))).toBe(true);
    await clamd.close();
    expect(await clamdPing(target(clamd.port))).toBe(false);
  });
});
