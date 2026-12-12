import {
  FileFormat,
  FileRejectedError,
  inspectFile,
  safeDisplayName,
} from './file-inspection';
import { DOCX_TYPES, PDF_OK, docx, jpeg, png, zip } from './testing/fixtures';

const ALL: FileFormat[] = [
  'jpeg',
  'png',
  'webp',
  'pdf',
  'docx',
  'xlsx',
  'pptx',
  'odt',
  'ods',
  'odp',
  'txt',
  'csv',
];
const VOLUNTEER: FileFormat[] = ['jpeg', 'png', 'webp', 'pdf'];

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as FileRejectedError).code;
  }
  return null;
};

describe('Contrôle du contenu réel des fichiers (7g)', () => {
  it('JPEG : Exif, GPS et commentaire retirés, orientation conservée, dimensions lues', () => {
    const r = inspectFile(jpeg(), 'photo.JPG', VOLUNTEER);
    expect(r).toMatchObject({
      format: 'jpeg',
      extension: 'jpg',
      width: 640,
      height: 480,
    });
    const text = r.buffer.toString('latin1');
    expect(text).not.toContain('GPS-SECRET');
    expect(text).not.toContain('commentaire');
    expect(text).toContain('Exif');
    expect(text).toContain('JFIF');
    expect(r.buffer.subarray(-4)).toEqual(
      Buffer.from([0x12, 0x34, 0xff, 0xd9]),
    );
  });

  it('PNG : blocs texte retirés ; image démesurée refusée', () => {
    const r = inspectFile(png(), 'a.png', VOLUNTEER);
    expect(r.buffer.toString('latin1')).not.toContain('Secret');
    expect(r.width).toBe(10);
    expect(
      code(() => inspectFile(png(20_000, 20_000), 'a.png', VOLUNTEER)),
    ).toBe('IMAGE_TOO_LARGE');
    expect(code(() => inspectFile(png(9_000, 9_000), 'a.png', VOLUNTEER))).toBe(
      'IMAGE_TOO_LARGE',
    );
  });

  it('WebP : blocs EXIF et XMP retirés, indicateurs mis à jour', () => {
    const chunk = (type: string, data: Buffer) => {
      const h = Buffer.alloc(8);
      h.write(type, 0, 'latin1');
      h.writeUInt32LE(data.length, 4);
      return Buffer.concat([
        h,
        data,
        data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0),
      ]);
    };
    const vp8x = Buffer.alloc(10);
    vp8x[0] = 0x0c;
    vp8x.writeUIntLE(99, 4, 3);
    vp8x.writeUIntLE(49, 7, 3);
    const body = Buffer.concat([
      chunk('VP8X', vp8x),
      chunk('VP8L', Buffer.from([0x2f, 0, 0, 0, 0])),
      chunk('EXIF', Buffer.from('GPS-SECRET')),
      chunk('XMP ', Buffer.from('<x:xmp/>')),
    ]);
    const head = Buffer.alloc(12);
    head.write('RIFF', 0, 'latin1');
    head.writeUInt32LE(body.length + 4, 4);
    head.write('WEBP', 8, 'latin1');
    const r = inspectFile(Buffer.concat([head, body]), 'a.webp', VOLUNTEER);
    expect(r).toMatchObject({ width: 100, height: 50 });
    expect(r.buffer.toString('latin1')).not.toContain('GPS-SECRET');
    expect(r.buffer.toString('latin1')).not.toContain('xmp');
    expect(r.buffer[20] & 0x0c).toBe(0);
  });

  it('PDF : passif accepté ; JavaScript, lancement et fichiers incorporés refusés', () => {
    expect(inspectFile(PDF_OK, 'doc.pdf', VOLUNTEER).kind).toBe('pdf');
    const active = (s: string) =>
      Buffer.from(`%PDF-1.7\n1 0 obj << ${s} >> endobj\n%%EOF`);
    for (const s of [
      '/OpenAction << /S /JavaScript /JS (x) >>',
      '/J#61vaScript',
      '/Launch',
      '/EmbeddedFiles',
      '/XFA',
    ])
      expect(code(() => inspectFile(active(s), 'a.pdf', VOLUNTEER))).toBe(
        'PDF_ACTIVE_CONTENT',
      );
    expect(
      code(() =>
        inspectFile(Buffer.from('%PDF-1.4 tronqué'), 'a.pdf', VOLUNTEER),
      ),
    ).toBe('PDF_INVALID');
  });

  it('bureautique : formats reconnus au contenu, macros et archives piégées refusées', () => {
    expect(inspectFile(docx(), 'cr.docx', ALL).format).toBe('docx');
    expect(code(() => inspectFile(docx(), 'cr.docx', VOLUNTEER))).toBe(
      'FORMAT_NOT_ALLOWED',
    );
    expect(
      code(() =>
        inspectFile(
          docx([{ name: 'word/vbaProject.bin', data: 'x' }]),
          'm.docx',
          ALL,
        ),
      ),
    ).toBe('MACRO_FORBIDDEN');
    expect(
      code(() =>
        inspectFile(
          docx([{ name: 'word/embeddings/oleObject1.bin', data: 'x' }]),
          'm.docx',
          ALL,
        ),
      ),
    ).toBe('MACRO_FORBIDDEN');
    expect(
      code(() =>
        inspectFile(
          docx([{ name: 'word/media/x.zip', data: 'x' }]),
          'm.docx',
          ALL,
        ),
      ),
    ).toBe('ARCHIVE_NESTED');
    expect(
      code(() =>
        inspectFile(
          zip([{ name: '../../etc/passwd', data: 'x' }]),
          'a.docx',
          ALL,
        ),
      ),
    ).toBe('ARCHIVE_INVALID');
    expect(
      code(() =>
        inspectFile(zip([{ name: 'a.txt', data: 'x' }]), 'a.docx', ALL),
      ),
    ).toBe('UNSUPPORTED_TYPE');
    expect(
      code(() =>
        inspectFile(
          zip([{ name: '[Content_Types].xml', data: DOCX_TYPES }], {
            encrypted: true,
          }),
          'a.docx',
          ALL,
        ),
      ),
    ).toBe('ARCHIVE_ENCRYPTED');
    // Bombe : taille décompressée annoncée démesurée
    expect(
      code(() =>
        inspectFile(
          zip(
            [
              { name: '[Content_Types].xml', data: DOCX_TYPES },
              { name: 'word/document.xml', data: 'x'.repeat(100) },
            ],
            { fakeSize: 500 * 1024 * 1024 },
          ),
          'a.docx',
          ALL,
        ),
      ),
    ).toBe('ARCHIVE_TOO_LARGE');
    // Archive générique sous extension .zip : refusée
    expect(
      code(() =>
        inspectFile(zip([{ name: 'a.txt', data: 'x' }]), 'a.zip', ALL),
      ),
    ).toBe('UNSUPPORTED_TYPE');
  });

  it('OpenDocument : type lu dans « mimetype », macros Basic refusées', () => {
    const odt = (extra: { name: string; data: string }[] = []) =>
      zip([
        { name: 'mimetype', data: 'application/vnd.oasis.opendocument.text' },
        { name: 'content.xml', data: '<office:document-content/>' },
        ...extra,
      ]);
    expect(inspectFile(odt(), 'a.odt', ALL).format).toBe('odt');
    expect(code(() => inspectFile(odt(), 'a.ods', ALL))).toBe('TYPE_MISMATCH');
    expect(
      code(() =>
        inspectFile(
          odt([{ name: 'Basic/Standard/Module1.xml', data: 'x' }]),
          'a.odt',
          ALL,
        ),
      ),
    ).toBe('MACRO_FORBIDDEN');
  });

  it('texte : UTF-8 seulement ; vidéo, audio, exécutable et extension trompeuse refusés', () => {
    expect(
      inspectFile(Buffer.from('nom;rôle\nA;B\n'), 'liste.csv', ALL).format,
    ).toBe('csv');
    expect(inspectFile(Buffer.from('bonjour'), 'note.txt', ALL).mime).toContain(
      'text/plain',
    );
    expect(
      code(() =>
        inspectFile(Buffer.from('MZ\x90\x00\x03\x00'), 'note.txt', ALL),
      ),
    ).toBe('UNSUPPORTED_TYPE');
    const mp4 = Buffer.concat([
      Buffer.from([0, 0, 0, 0x18]),
      Buffer.from('ftypmp42'),
    ]);
    expect(code(() => inspectFile(mp4, 'video.mp4', ALL))).toBe(
      'UNSUPPORTED_TYPE',
    );
    expect(
      code(() => inspectFile(Buffer.from('ID3\x03\x00'), 'son.mp3', ALL)),
    ).toBe('UNSUPPORTED_TYPE');
    expect(
      code(() =>
        inspectFile(Buffer.from('#!/bin/sh\nrm -rf /'), 'script.sh', ALL),
      ),
    ).toBe('UNSUPPORTED_TYPE');
    expect(code(() => inspectFile(png(), 'facture.pdf', ALL))).toBe(
      'TYPE_MISMATCH',
    );
    expect(code(() => inspectFile(PDF_OK, 'doc.exe', ALL))).toBe(
      'TYPE_MISMATCH',
    );
    expect(
      code(() => inspectFile(Buffer.from('x'), 'note.txt', VOLUNTEER)),
    ).toBe('FORMAT_NOT_ALLOWED');
  });

  it('nom affiché sans chemin ni caractère dangereux', () => {
    expect(safeDisplayName('../../etc/pass<wd>.pdf', 'pdf')).toBe('passwd.pdf');
    expect(safeDisplayName('C:\\x\\.pdf', 'pdf')).toBe('pdf.pdf');
    expect(safeDisplayName('', 'png')).toBe('fichier.png');
  });
});
