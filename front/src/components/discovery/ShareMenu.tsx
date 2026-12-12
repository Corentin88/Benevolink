import { useId, useState } from "react";
import { Copy, Mail, QrCode as QrIcon, Share2 } from "lucide-react";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import { ModalBody, ModalHeader } from "../ui/ModalSections";
import QrCode from "./QrCode";

/** Liens de partage : simples URL, aucun script tiers ni pixel de suivi. */
function shareLinks(url: string, title: string) {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  return [
    { key: "mail", label: "E-mail", href: `mailto:?subject=${t}&body=${t}%0A${u}` },
    { key: "whatsapp", label: "WhatsApp", href: `https://wa.me/?text=${t}%20${u}` },
    { key: "facebook", label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { key: "x", label: "X", href: `https://twitter.com/intent/tweet?url=${u}&text=${t}` },
    { key: "linkedin", label: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
  ];
}

/** Partage d'un événement : copier le lien, partage natif, réseaux, QR code. */
const ShareMenu = ({ url, title }: { url: string; title: string }) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<"" | "ok" | "error">("");
  const titleId = useId();
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("ok");
    } catch {
      setCopied("error");
    }
  };

  return (
    <>
      <Button variant="secondary" size="sm" icon={<Share2 className="h-4 w-4" />} onClick={() => setOpen(true)} data-cy="share-open">
        Partager
      </Button>
      {open && (
        <Modal isOpen onClose={() => setOpen(false)} labelledBy={titleId} size="md" flush>
          <ModalHeader titleId={titleId} title="Partager l'événement" subtitle={title} onClose={() => setOpen(false)} />
          <ModalBody className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <label htmlFor={`${titleId}-url`} className="text-sm font-medium text-ink">
                Lien
              </label>
              <div className="flex gap-2">
                <input id={`${titleId}-url`} readOnly value={url} onFocus={(e) => e.target.select()} className="h-10 min-w-0 flex-1 rounded-xl border border-line-strong bg-gray-50 px-3 text-sm text-ink" />
                <Button variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={copy} data-cy="share-copy">
                  Copier
                </Button>
              </div>
              <p role="status" className="min-h-4 text-xs text-ink-muted">
                {copied === "ok" && "Lien copié."}
                {copied === "error" && "Copie impossible : sélectionnez le lien et copiez-le manuellement."}
              </p>
            </div>
            {canShare && (
              <Button variant="primary" icon={<Share2 className="h-4 w-4" />} onClick={() => navigator.share({ title, url }).catch(() => undefined)}>
                Partager depuis cet appareil
              </Button>
            )}
            <ul className="flex flex-wrap gap-2" aria-label="Partager sur">
              {shareLinks(url, title).map((l) => (
                <li key={l.key}>
                  <a
                    href={l.href}
                    target={l.key === "mail" ? undefined : "_blank"}
                    rel="noopener noreferrer"
                    className="ds-motion inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    {l.key === "mail" && <Mail className="h-3.5 w-3.5" aria-hidden="true" />}
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <p className="flex items-center gap-2 text-sm font-medium text-ink">
                <QrIcon className="h-4 w-4" aria-hidden="true" />
                QR code
              </p>
              <QrCode value={url} label={`QR code du lien de l'événement ${title}`} fileName="evenement-qr" />
            </div>
          </ModalBody>
        </Modal>
      )}
    </>
  );
};

export default ShareMenu;
