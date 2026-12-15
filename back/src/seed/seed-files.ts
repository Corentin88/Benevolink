/**
 * Fichiers de démonstration générés LOCALEMENT (aucun téléchargement) : PDF minimal valide et
 * visuels SVG rasterisés par Sharp (formes, dégradés doux, initiales).
 */
import sharp from 'sharp';
import type { Rng } from './seed-context';

/** PDF 1.4 d'une page, texte simple (police standard Helvetica), table xref exacte. */
export function makePdf(title: string, lines: string[]): Buffer {
  const ascii = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[’‘]/g, "'")
      .replace(/[^\x20-\x7e]/g, ' ')
      .replace(/([\\()])/g, '\\$1');
  const text = [title, '', ...lines]
    .map(
      (l, i) =>
        `BT /F1 ${i === 0 ? 16 : 11} Tf 60 ${770 - i * 18} Td (${ascii(l)}) Tj ET`,
    )
    .join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(text, 'latin1')} >>\nstream\n${text}\nendstream`,
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets
    .map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)
    .join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

const PALETTES = [
  ['#DCFCE7', '#166534', '#86EFAC'],
  ['#E0F2FE', '#0C4A6E', '#7DD3FC'],
  ['#FEF3C7', '#92400E', '#FCD34D'],
  ['#FCE7F3', '#9D174D', '#F9A8D4'],
  ['#EDE9FE', '#5B21B6', '#C4B5FD'],
  ['#FFEDD5', '#9A3412', '#FDBA74'],
];

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Visuel SVG : fond dégradé doux, formes, texte centré (initiales ou titre). */
function svg(
  rng: Rng,
  width: number,
  height: number,
  label: string,
  round: boolean,
) {
  const [light, dark, accent] = rng.pick(PALETTES);
  const shapes = Array.from({ length: 6 }, () => {
    const r = rng.int(Math.round(width / 12), Math.round(width / 4));
    return `<circle cx="${rng.int(0, width)}" cy="${rng.int(0, height)}" r="${r}" fill="${accent}" opacity="${(0.15 + rng.next() * 0.3).toFixed(2)}"/>`;
  }).join('');
  const size = Math.round(Math.min(width, height) / (label.length > 4 ? 9 : 3));
  const text = label
    ? `<text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="${size}" fill="${dark}">${escapeXml(label)}</text>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="#FFFFFF"/></linearGradient></defs>
<rect width="100%" height="100%" fill="url(#g)" ${round ? `rx="${width / 2}"` : ''}/>${shapes}
${text}
</svg>`;
}

export type ImageFormatOut = 'jpeg' | 'png' | 'webp';

/** Image rasterisée dans le format demandé (JPEG / PNG / WebP). */
export async function makeImage(
  rng: Rng,
  opts: {
    width: number;
    height: number;
    label: string;
    format: ImageFormatOut;
    round?: boolean;
  },
): Promise<Buffer> {
  const img = sharp(
    Buffer.from(svg(rng, opts.width, opts.height, opts.label, !!opts.round)),
  );
  if (opts.format === 'jpeg')
    return img
      .flatten({ background: '#FFFFFF' })
      .jpeg({ quality: 82 })
      .toBuffer();
  if (opts.format === 'png') return img.png().toBuffer();
  return img.webp({ quality: 80 }).toBuffer();
}

export function initials(text: string) {
  return text
    .split(/[\s’'-]+/)
    .filter((w) => w.length > 2 || /^[A-Z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}
