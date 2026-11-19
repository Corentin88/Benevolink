import Badge from "../ui/Badge";
import { scanStatusMeta, type ScanStatus } from "../../utils/chat-files";

/** Badge doux de l'analyse antivirus d'un justificatif (rien si analysé, ancien ou inconnu). */
const ScanStatusBadge = ({ status }: { status: ScanStatus | null | undefined }) => {
  const meta = scanStatusMeta(status);
  return meta ? <Badge tone={meta.tone}>{meta.label}</Badge> : null;
};

export default ScanStatusBadge;
