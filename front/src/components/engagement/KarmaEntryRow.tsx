import { Minus, Plus, RotateCcw } from "lucide-react";
import type { KarmaEntry } from "../../interfaces/Engagement";
import { karmaKind, karmaOriginLabel, signed, type KarmaKind } from "../../utils/engagement";
import Badge, { type BadgeTone } from "../ui/Badge";
import Card from "../ui/Card";

const KINDS: Record<KarmaKind, { label: string; tone: BadgeTone; icon: typeof Plus; chip: string }> = {
  gain: { label: "Gain", tone: "brand", icon: Plus, chip: "bg-brand-100 text-brand-700" },
  penalty: { label: "Pénalité", tone: "danger", icon: Minus, chip: "bg-red-50 text-red-700" },
  correction: { label: "Correction", tone: "info", icon: RotateCcw, chip: "bg-sky-50 text-sky-800" },
};

const dateFr = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

/** Une ligne du registre : effet réellement appliqué (`applied`) et solde après, sans recalcul. */
export default function KarmaEntryRow({ entry }: { entry: KarmaEntry }) {
  const kind = KINDS[karmaKind(entry)];
  const capped = entry.applied !== entry.amount;
  return (
    <Card as="li" className="flex items-start gap-3">
      <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${kind.chip}`} aria-hidden="true">
        <kind.icon className="w-4 h-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="font-medium text-ink break-words">{karmaOriginLabel(entry)}</p>
          <Badge tone={kind.tone}>{kind.label}</Badge>
        </div>
        <p className="text-xs text-ink-subtle mt-0.5 break-words">
          {dateFr(entry.createdAt)}
          {entry.event && <> · {entry.event.name}</>}
        </p>
        {capped && (
          <p className="text-xs text-ink-subtle mt-1">
            Montant prévu {signed(entry.amount)}, ajusté par les bornes du score.
          </p>
        )}
      </div>
      <div className="text-right shrink-0">
        <p className="font-semibold text-ink tabular-nums">{signed(entry.applied)}</p>
        <p className="text-xs text-ink-subtle tabular-nums">solde {entry.balanceAfter}</p>
      </div>
    </Card>
  );
}
