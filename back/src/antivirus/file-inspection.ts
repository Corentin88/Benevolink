import { inflateRawSync } from 'node:zlib';

/**
 * Contrôle du contenu RÉEL d'un fichier téléversé (lot 7g) : signature binaire, structure,
 * cohérence avec l'extension, puis nettoyage des métadonnées d'image. L'extension et le type MIME
 * déclarés ne sont jamais crus. Aucune dépendance externe ; fonctions pures, testées unitairement.
 *
 * Refus : vidéos, audio, archives génériques, exécutables, scripts, documents à macros, PDF actifs
 * (JavaScript, lancement, fichiers incorporés), archives bureautiques malformées ou démesurées après
 * décompression, images aux dimensions excessives. L'antivirus (ClamAV) intervient ENSUITE.
 */

export type FileFormat =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'odt'
  | 'ods'
  | 'odp'
  | 'txt'
  | 'csv';

export type FileKind =
  | 'image'
  | 'pdf'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'text';

export const FORMAT_INFO: Record<
  FileFormat,
  { mime: string; kind: FileKind; extensions: string[] }
> = {
  jpeg: { mime: 'image/jpeg', kind: 'image', extensions: ['jpg', 'jpeg'] },
  png: { mime: 'image/png', kind: 'image', extensions: ['png'] },
  webp: { mime: 'image/webp', kind: 'image', extensions: ['webp'] },
  pdf: { mime: 'application/pdf', kind: 'pdf', extensions: ['pdf'] },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    kind: 'document',
    extensions: ['docx'],
  },
  xlsx: {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    kind: 'spreadsheet',
    extensions: ['xlsx'],
  },
  pptx: {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    kind: 'presentation',
    extensions: ['pptx'],
  },
  odt: {
    mime: 'application/vnd.oasis.opendocument.text',
    kind: 'document',
    extensions: ['odt'],
  },
  ods: {
    mime: 'application/vnd.oasis.opendocument.spreadsheet',
    kind: 'spreadsheet',
    extensions: ['ods'],
  },
  odp: {
    mime: 'application/vnd.oasis.opendocument.presentation',
    kind: 'presentation',
    extensions: ['odp'],
  },
  txt: { mime: 'text/plain; charset=utf-8', kind: 'text', extensions: ['txt'] },
  csv: { mime: 'text/csv; charset=utf-8', kind: 'text', extensions: ['csv'] },
};

export const LIMITS = {
  /** Dimensions maximales d'une image (bombes de décompression) */
  maxImageSide: 10_000,
  maxImagePixels: 40_000_000,
  /** Archives bureautiques */
  maxZipEntries: 2_000,
  maxZipUncompressed: 60 * 1024 * 1024,
  maxZipRatio: 200,
};

export class FileRejectedError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const reject = (code: string, message: string): never => {
  throw new FileRejectedError(code, message);
};

export interface InspectedFile {
  format: FileFormat;
  mime: string;
  kind: FileKind;
  extension: string;
  /** Contenu à stocker (métadonnées d'image retirées) */
  buffer: Buffer;
  width: number | null;
  height: number | null;
}

/** Extension en minuscules du nom fourni (jamais un chemin). */
export function extensionOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** Nom affiché : sans chemin, caractères de contrôle ni séparateurs, extension conservée, borné. */
export function safeDisplayName(name: string, extension: string): string {
  const base = (name.split(/[\\/]/).pop() ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const dot = base.lastIndexOf('.');
  let stem = (dot > 0 ? base.slice(0, dot) : base).replace(/^\.+/, '');
  if (!stem) stem = 'fichier';
  stem = [...stem].slice(0, 120).join('');
  return `${stem}.${extension}`;
}

/** Inspection complète : type réel, extension cohérente, format autorisé, structure, nettoyage. */
export function inspectFile(
  input: Buffer,
  originalName: string,
  allowed: readonly FileFormat[],
): InspectedFile {
  if (!input.length) reject('FILE_EMPTY', 'Fichier vide.');
  const extension = extensionOf(originalName);
  const format = detectFormat(input, extension);
  if (!FORMAT_INFO[format].extensions.includes(extension))
    reject(
      'TYPE_MISMATCH',
      'Le contenu du fichier ne correspond pas à son extension.',
    );
  if (!allowed.includes(format))
    reject('FORMAT_NOT_ALLOWED', 'Ce format de fichier n’est pas autorisé.');
  let buffer = input;
  let width: number | null = null;
  let height: number | null = null;
  if (format === 'jpeg' || format === 'png' || format === 'webp') {
    const image =
      format === 'jpeg'
        ? sanitizeJpeg(input)
        : format === 'png'
          ? sanitizePng(input)
          : sanitizeWebp(input);
    if (
      image.width < 1 ||
      image.height < 1 ||
      image.width > LIMITS.maxImageSide ||
      image.height > LIMITS.maxImageSide ||
      image.width * image.height > LIMITS.maxImagePixels
    )
      reject('IMAGE_TOO_LARGE', 'Image trop grande (dimensions).');
    buffer = image.buffer;
    width = image.width;
    height = image.height;
  } else if (format === 'pdf') inspectPdf(input);
  return {
    format,
    mime: FORMAT_INFO[format].mime,
    kind: FORMAT_INFO[format].kind,
    extension,
    buffer,
    width,
    height,
  };
}

const startsWith = (b: Buffer, bytes: number[], at = 0) =>
  b.length >= at + bytes.length && bytes.every((v, i) => b[at + i] === v);

/** Format réel d'après le contenu ; texte seulement en UTF-8 valide sans octet nul. */
export function detectFormat(b: Buffer, extension: string): FileFormat {
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return 'png';
  if (
    b.toString('latin1', 0, 4) === 'RIFF' &&
    b.toString('latin1', 8, 12) === 'WEBP'
  )
    return 'webp';
  if (b.toString('latin1', 0, 5) === '%PDF-') return 'pdf';
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04])) return inspectOfficeZip(b);
  if (looksBinary(b))
    return reject(
      'UNSUPPORTED_TYPE',
      'Type de fichier non pris en charge (vidéo, audio, archive, exécutable…).',
    );
  // Texte : le type exact (TXT ou CSV) suit l'extension ; tout autre texte est refusé
  if (extension === 'csv') return 'csv';
  if (extension === 'txt') return 'txt';
  return reject('UNSUPPORTED_TYPE', 'Type de fichier non pris en charge.');
}

function looksBinary(b: Buffer): boolean {
  if (b.includes(0)) return true;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b);
    return false;
  } catch {
    return true;
  }
}

// ── PDF ──

/** PDF passif seulement : aucun JavaScript, lancement, fichier incorporé, multimédia ni XFA. */
export function inspectPdf(b: Buffer) {
  const tail = b.toString('latin1', Math.max(0, b.length - 2048));
  if (!tail.includes('%%EOF'))
    reject('PDF_INVALID', 'PDF incomplet ou invalide.');
  // Noms PDF : séquences #xx décodées avant contrôle (/J#61vaScript)
  const text = b
    .toString('latin1')
    .replace(/#([0-9a-fA-F]{2})/g, (_m, h: string) =>
      String.fromCharCode(parseInt(h, 16)),
    );
  if (
    /\/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|XFA|SubmitForm|ImportData|GoToE)(?![A-Za-z])/.test(
      text,
    )
  )
    reject(
      'PDF_ACTIVE_CONTENT',
      'PDF refusé : contenu actif ou fichier incorporé.',
    );
}

// ── Archives bureautiques (OOXML, OpenDocument) ──

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

/** Répertoire central d'une archive ZIP (sans ZIP64, sans chiffrement, sans multi-volume). */
export function readZipDirectory(b: Buffer): ZipEntry[] {
  const minEocd = 22;
  let eocd = -1;
  for (let i = b.length - minEocd; i >= Math.max(0, b.length - 65_557); i--)
    if (b.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0)
    reject('ARCHIVE_INVALID', 'Document illisible (archive invalide).');
  const disk = b.readUInt16LE(eocd + 4);
  const cdDisk = b.readUInt16LE(eocd + 6);
  const total = b.readUInt16LE(eocd + 10);
  const cdSize = b.readUInt32LE(eocd + 12);
  const cdOffset = b.readUInt32LE(eocd + 16);
  if (disk !== 0 || cdDisk !== 0 || total === 0xffff || cdOffset === 0xffffffff)
    reject(
      'ARCHIVE_INVALID',
      'Document illisible (archive non prise en charge).',
    );
  if (cdOffset + cdSize > eocd)
    reject('ARCHIVE_INVALID', 'Document illisible (archive invalide).');
  if (total > LIMITS.maxZipEntries)
    reject('ARCHIVE_TOO_LARGE', 'Document refusé : trop de parties internes.');
  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  let p = cdOffset;
  let uncompressed = 0;
  for (let i = 0; i < total; i++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50)
      reject('ARCHIVE_INVALID', 'Document illisible (archive invalide).');
    const flags = b.readUInt16LE(p + 8);
    const method = b.readUInt16LE(p + 10);
    const compressedSize = b.readUInt32LE(p + 20);
    const size = b.readUInt32LE(p + 24);
    const nameLen = b.readUInt16LE(p + 28);
    const extraLen = b.readUInt16LE(p + 30);
    const commentLen = b.readUInt16LE(p + 32);
    const localOffset = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (flags & 0x1) reject('ARCHIVE_ENCRYPTED', 'Document chiffré refusé.');
    if (method !== 0 && method !== 8)
      reject(
        'ARCHIVE_INVALID',
        'Document illisible (compression non prise en charge).',
      );
    if (
      compressedSize === 0xffffffff ||
      size === 0xffffffff ||
      localOffset === 0xffffffff ||
      localOffset >= cdOffset
    )
      reject(
        'ARCHIVE_INVALID',
        'Document illisible (archive non prise en charge).',
      );
    if (
      !name ||
      name.includes('\\') ||
      name.includes('\0') ||
      name.startsWith('/') ||
      name.split('/').includes('..')
    )
      reject('ARCHIVE_INVALID', 'Document refusé : chemin interne invalide.');
    if (names.has(name))
      reject('ARCHIVE_INVALID', 'Document refusé : partie interne dupliquée.');
    names.add(name);
    uncompressed += size;
    if (
      uncompressed > LIMITS.maxZipUncompressed ||
      (size > 1024 * 1024 &&
        size > LIMITS.maxZipRatio * Math.max(compressedSize, 1))
    )
      reject(
        'ARCHIVE_TOO_LARGE',
        'Document refusé : contenu démesuré après décompression.',
      );
    entries.push({ name, method, compressedSize, size, localOffset });
  }
  return entries;
}

/** Contenu d'une partie (taille bornée par le répertoire central, déjà contrôlé). */
export function readZipEntry(b: Buffer, e: ZipEntry): Buffer {
  const p = e.localOffset;
  if (p + 30 > b.length || b.readUInt32LE(p) !== 0x04034b50)
    reject('ARCHIVE_INVALID', 'Document illisible (archive invalide).');
  const start = p + 30 + b.readUInt16LE(p + 26) + b.readUInt16LE(p + 28);
  const raw = b.subarray(start, start + e.compressedSize);
  if (raw.length !== e.compressedSize)
    reject('ARCHIVE_INVALID', 'Document illisible (archive tronquée).');
  if (e.method === 0) return raw;
  try {
    const out = inflateRawSync(raw, { maxOutputLength: Math.max(e.size, 1) });
    if (out.length !== e.size) throw new Error();
    return out;
  } catch {
    return reject('ARCHIVE_INVALID', 'Document illisible (partie corrompue).');
  }
}

const NESTED_ARCHIVE =
  /\.(zip|jar|7z|rar|gz|tgz|bz2|xz|cab|exe|dll|msi|bat|cmd|ps1|vbs|js|sh|scr|com)$/i;
const ODF_MIME: Record<string, FileFormat> = {
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods',
  'application/vnd.oasis.opendocument.presentation': 'odp',
};

/**
 * Document bureautique : OOXML (docx, xlsx, pptx) sans macro, ActiveX ni objet incorporé, ou
 * OpenDocument (odt, ods, odp) sans macro (Basic, Scripts). Toute autre archive est refusée.
 */
export function inspectOfficeZip(b: Buffer): FileFormat {
  const entries = readZipDirectory(b);
  const names = entries.map((e) => e.name);
  if (names.some((n) => NESTED_ARCHIVE.test(n)))
    reject(
      'ARCHIVE_NESTED',
      'Document refusé : archive ou programme incorporé.',
    );
  const lower = names.map((n) => n.toLowerCase());
  // OpenDocument : « mimetype » en première partie, non compressée
  const first = entries.find((e) => e.localOffset === 0);
  if (first?.name === 'mimetype') {
    const mime = readZipEntry(b, first).toString('latin1').trim();
    const format = ODF_MIME[mime];
    if (!format)
      return reject('UNSUPPORTED_TYPE', 'Type de document non pris en charge.');
    if (lower.some((n) => n.startsWith('basic/') || n.startsWith('scripts/')))
      reject('MACRO_FORBIDDEN', 'Document refusé : macros interdites.');
    return format;
  }
  const types = entries.find((e) => e.name === '[Content_Types].xml');
  if (!types)
    return reject(
      'UNSUPPORTED_TYPE',
      'Archive refusée : seuls les documents bureautiques sont acceptés.',
    );
  const declared = readZipEntry(b, types).toString('utf8');
  if (
    /macroEnabled|vbaProject|activeX|oleObject/i.test(declared) ||
    lower.some(
      (n) =>
        n.endsWith('.bin') ||
        n.includes('/activex/') ||
        n.includes('/embeddings/') ||
        n.endsWith('vbaproject.bin'),
    )
  )
    reject(
      'MACRO_FORBIDDEN',
      'Document refusé : macros ou objets incorporés interdits.',
    );
  if (names.includes('word/document.xml')) return 'docx';
  if (names.includes('xl/workbook.xml')) return 'xlsx';
  if (names.includes('ppt/presentation.xml')) return 'pptx';
  return reject('UNSUPPORTED_TYPE', 'Type de document non pris en charge.');
}

// ── Images : métadonnées retirées, dimensions lues dans l'en-tête ──

interface CleanImage {
  buffer: Buffer;
  width: number;
  height: number;
}

/** Exif minimal conservant la seule orientation (aucune autre métadonnée, ni GPS ni appareil). */
function orientationExif(orientation: number): Buffer {
  const tiff = Buffer.alloc(26);
  tiff.write('MM', 0, 'latin1');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8); // une entrée
  tiff.writeUInt16BE(0x0112, 10); // Orientation
  tiff.writeUInt16BE(3, 12); // SHORT
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt16BE(orientation, 18);
  tiff.writeUInt32BE(0, 22); // pas d'IFD suivant
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

function exifOrientation(segment: Buffer): number | null {
  if (segment.toString('latin1', 0, 6) !== 'Exif\0\0') return null;
  const t = segment.subarray(6);
  if (t.length < 8) return null;
  const le = t.toString('latin1', 0, 2) === 'II';
  const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const ifd = u32(4);
  if (ifd + 2 > t.length) return null;
  const n = u16(ifd);
  for (let i = 0; i < n; i++) {
    const at = ifd + 2 + i * 12;
    if (at + 12 > t.length) return null;
    if (u16(at) === 0x0112) {
      const v = u16(at + 8);
      return v >= 1 && v <= 8 ? v : null;
    }
  }
  return null;
}

/**
 * JPEG : segments APPn et commentaires retirés (Exif, XMP, IPTC, GPS…), sauf JFIF, profil ICC et
 * Adobe (nécessaires à l'affichage) ; orientation réinjectée seule. Dimensions lues dans SOFn.
 */
export function sanitizeJpeg(b: Buffer): CleanImage {
  const out: Buffer[] = [b.subarray(0, 2)];
  let p = 2;
  let width = 0;
  let height = 0;
  let orientation: number | null = null;
  const kept: Buffer[] = [];
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) reject('IMAGE_INVALID', 'Image illisible.');
    const marker = b[p + 1];
    if (marker === 0xff) {
      p++;
      continue;
    }
    if (marker === 0xda) {
      // Début des données compressées : copiées telles quelles
      out.push(...kept, b.subarray(p));
      if (orientation && orientation !== 1)
        out.splice(1, 0, orientationExif(orientation));
      if (!width || !height) reject('IMAGE_INVALID', 'Image illisible.');
      return { buffer: Buffer.concat(out), width, height };
    }
    if (
      marker === 0xd8 ||
      (marker >= 0xd0 && marker <= 0xd7) ||
      marker === 0x01
    ) {
      kept.push(b.subarray(p, p + 2));
      p += 2;
      continue;
    }
    const len = b.readUInt16BE(p + 2);
    if (len < 2 || p + 2 + len > b.length)
      reject('IMAGE_INVALID', 'Image illisible.');
    const segment = b.subarray(p, p + 2 + len);
    const data = b.subarray(p + 4, p + 2 + len);
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc &&
      len >= 7
    ) {
      height = data.readUInt16BE(1);
      width = data.readUInt16BE(3);
    }
    const isApp = marker >= 0xe0 && marker <= 0xef;
    if (marker === 0xe1 && orientation === null)
      orientation = exifOrientation(data);
    const keep =
      !isApp && marker !== 0xfe
        ? true
        : (marker === 0xe0 && data.toString('latin1', 0, 5) === 'JFIF\0') ||
          (marker === 0xe2 &&
            data.toString('latin1', 0, 12) === 'ICC_PROFILE\0') ||
          (marker === 0xee && data.toString('latin1', 0, 5) === 'Adobe');
    if (keep) kept.push(segment);
    p += 2 + len;
  }
  return reject('IMAGE_INVALID', 'Image illisible.');
}

/** PNG : blocs texte, Exif et horodatage retirés ; dimensions lues dans IHDR. */
export function sanitizePng(b: Buffer): CleanImage {
  const DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
  const out: Buffer[] = [b.subarray(0, 8)];
  let p = 8;
  let width = 0;
  let height = 0;
  let ended = false;
  while (p + 12 <= b.length) {
    const len = b.readUInt32BE(p);
    const type = b.toString('latin1', p + 4, p + 8);
    if (p + 12 + len > b.length) reject('IMAGE_INVALID', 'Image illisible.');
    if (type === 'IHDR') {
      width = b.readUInt32BE(p + 8);
      height = b.readUInt32BE(p + 12);
    }
    if (!DROP.has(type)) out.push(b.subarray(p, p + 12 + len));
    p += 12 + len;
    if (type === 'IEND') {
      ended = true;
      break;
    }
  }
  if (!ended || !width || !height) reject('IMAGE_INVALID', 'Image illisible.');
  return { buffer: Buffer.concat(out), width, height };
}

/** WebP : blocs EXIF et XMP retirés (indicateurs VP8X mis à jour) ; dimensions de l'en-tête. */
export function sanitizeWebp(b: Buffer): CleanImage {
  const chunks: Buffer[] = [];
  let p = 12;
  let width = 0;
  let height = 0;
  let vp8x: Buffer | null = null;
  const end = Math.min(b.length, 8 + b.readUInt32LE(4));
  while (p + 8 <= end) {
    const type = b.toString('latin1', p, p + 4);
    const len = b.readUInt32LE(p + 4);
    const padded = len + (len & 1);
    if (p + 8 + len > end) reject('IMAGE_INVALID', 'Image illisible.');
    const data = b.subarray(p + 8, p + 8 + len);
    if (type === 'VP8X' && len >= 10) {
      width = 1 + data.readUIntLE(4, 3);
      height = 1 + data.readUIntLE(7, 3);
    } else if (type === 'VP8 ' && len >= 10 && !width) {
      width = data.readUInt16LE(6) & 0x3fff;
      height = data.readUInt16LE(8) & 0x3fff;
    } else if (type === 'VP8L' && len >= 5 && !width) {
      const bits = data.readUInt32LE(1);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    }
    if (type !== 'EXIF' && type !== 'XMP ') {
      const chunk = Buffer.from(b.subarray(p, Math.min(p + 8 + padded, end)));
      if (type === 'VP8X') vp8x = chunk;
      chunks.push(chunk);
    }
    p += 8 + padded;
  }
  if (!width || !height) reject('IMAGE_INVALID', 'Image illisible.');
  // Indicateurs Exif (0x08) et XMP (0x04) retirés
  if (vp8x) vp8x[8] &= ~0x0c;
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'latin1');
  return { buffer: Buffer.concat([header, body]), width, height };
}
