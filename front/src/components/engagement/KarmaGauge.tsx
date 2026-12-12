import type { KarmaScale } from "../../interfaces/Engagement";

interface KarmaGaugeProps {
  balance: number;
  scale: Pick<KarmaScale, "min" | "max" | "initial">;
}

/** Jauge du karma entre les bornes de l'API, repère du capital initial. */
const KarmaGauge = ({ balance, scale }: KarmaGaugeProps) => {
  const span = Math.max(scale.max - scale.min, 1);
  const pct = (v: number) => `${(Math.min(Math.max(v - scale.min, 0), span) / span) * 100}%`;
  return (
    <div>
      <p className="flex items-baseline gap-1">
        <span className="text-4xl font-bold text-ink tabular-nums">{balance.toLocaleString("fr-FR")}</span>
        <span className="text-sm text-ink-subtle">/ {scale.max.toLocaleString("fr-FR")}</span>
      </p>
      <div
        role="meter"
        aria-label="Karma"
        aria-valuemin={scale.min}
        aria-valuemax={scale.max}
        aria-valuenow={balance}
        className="relative mt-3 h-2.5 rounded-full bg-gray-100"
      >
        <div className="h-full rounded-full bg-brand-500 ds-motion transition-all" style={{ width: pct(balance) }} />
        <span
          className="absolute -top-1 h-4.5 w-0.5 rounded bg-ink-subtle/60"
          style={{ left: pct(scale.initial) }}
          aria-hidden="true"
        />
      </div>
      <div className="relative mt-1 h-4 text-[11px] text-ink-subtle tabular-nums" aria-hidden="true">
        <span className="absolute left-0">{scale.min}</span>
        <span className="absolute -translate-x-1/2" style={{ left: pct(scale.initial) }}>
          {scale.initial}
        </span>
        <span className="absolute right-0">{scale.max}</span>
      </div>
    </div>
  );
};

export default KarmaGauge;
