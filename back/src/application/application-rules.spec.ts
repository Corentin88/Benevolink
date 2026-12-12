import {
  freeSeats,
  hoursBefore,
  isLateWithdrawal,
  offerExpiry,
  safeFileName,
  sniffAttachmentType,
} from './application-rules';
import { H } from 'src/testing/helpers';

const now = new Date(Date.UTC(2030, 0, 1, 12));
const inH = (h: number) => new Date(now.getTime() + h * H);

describe('application-rules', () => {
  it('désistement tardif : 48 h ou moins avant le début', () => {
    expect(isLateWithdrawal(inH(49), now)).toBe(false);
    expect(isLateWithdrawal(inH(48), now)).toBe(true);
    expect(isLateWithdrawal(inH(2), now)).toBe(true);
    expect(hoursBefore(inH(47.5), now)).toBe(47);
  });

  it('proposition : 24 h, au plus tard au début du créneau', () => {
    expect(offerExpiry(inH(100), now)).toEqual(inH(24));
    expect(offerExpiry(inH(3), now)).toEqual(inH(3));
  });

  it('places libres : capacité − affectations − propositions ouvertes', () => {
    expect(freeSeats(3, 1, 1)).toBe(1);
    expect(freeSeats(2, 2, 1)).toBe(0);
  });

  it('justificatif : type déterminé par le contenu, jamais par le nom', () => {
    expect(sniffAttachmentType(Buffer.from('%PDF-1.7 ...'))).toBe(
      'application/pdf',
    );
    expect(
      sniffAttachmentType(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
      ),
    ).toBe('image/png');
    expect(sniffAttachmentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(
      'image/jpeg',
    );
    expect(sniffAttachmentType(Buffer.from('<html><script>'))).toBeNull();
  });

  it('nom de fichier : sans chemin ni caractère dangereux', () => {
    expect(safeFileName('../../etc/passwd', 'application/pdf')).toBe('passwd');
    expect(safeFileName('C:\\x\\cert"<1>.pdf', 'application/pdf')).toBe(
      'cert1.pdf',
    );
    expect(safeFileName(undefined, 'image/png')).toBe('justificatif.png');
  });
});
