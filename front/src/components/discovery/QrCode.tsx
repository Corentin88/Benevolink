import { useMemo } from "react";
import { Download } from "lucide-react";
import Button from "../ui/Button";
import { qrMatrix } from "../../utils/qrcode";

const QUIET = 4;

/** Chemin SVG d'une matrice : une ligne par série de modules sombres (zone de silence incluse). */
function toPath(matrix: boolean[][]): string {
  const parts: string[] = [];
  matrix.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < row.length && row[x]) x++;
      parts.push(`M${start + QUIET} ${y + QUIET}h${x - start}v1h-${x - start}z`);
    }
  });
  return parts.join("");
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** QR code (SVG) d'une adresse, avec téléchargement SVG ou PNG. Généré localement, sans service tiers. */
const QrCode = ({ value, label, fileName = "qr-code", size = 176 }: { value: string; label: string; fileName?: string; size?: number }) => {
  const matrix = useMemo(() => {
    try {
      return qrMatrix(value);
    } catch {
      return null;
    }
  }, [value]);
  if (!matrix) return <p className="text-sm text-ink-muted">Adresse trop longue pour un QR code.</p>;

  const total = matrix.length + QUIET * 2;
  const path = toPath(matrix);
  const svgText = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;

  const downloadPng = () => {
    const scale = 10;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = total * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000";
    matrix.forEach((row, y) => row.forEach((dark, x) => dark && ctx.fillRect((x + QUIET) * scale, (y + QUIET) * scale, scale, scale)));
    canvas.toBlob((blob) => blob && download(blob, `${fileName}.png`), "image/png");
  };

  return (
    <div className="flex flex-col items-start gap-3" data-cy="qr-code">
      <svg role="img" aria-label={label} viewBox={`0 0 ${total} ${total}`} width={size} height={size} shapeRendering="crispEdges" className="rounded-lg border border-line bg-white">
        <rect width={total} height={total} fill="#fff" />
        <path d={path} fill="#000" />
      </svg>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={<Download className="h-3.5 w-3.5" />} onClick={() => download(new Blob([svgText], { type: "image/svg+xml" }), `${fileName}.svg`)}>
          SVG
        </Button>
        <Button size="sm" variant="secondary" icon={<Download className="h-3.5 w-3.5" />} onClick={downloadPng}>
          PNG
        </Button>
      </div>
    </div>
  );
};

export default QrCode;
