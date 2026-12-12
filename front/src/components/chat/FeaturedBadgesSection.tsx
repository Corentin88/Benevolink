import { useId, useState } from "react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import Card from "../ui/Card";
import LoadingState from "../ui/LoadingState";
import BadgeMedal from "../engagement/BadgeMedal";
import { FeaturedBadgeChip } from "./ChatIdentity";
import { useFeaturedBadges, useSetFeaturedBadges } from "../../services/hooks/use-chat.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import type { FeaturedBadgesResponse } from "../../interfaces/Chat";
import type { EarnedBadge } from "../../interfaces/Engagement";

const Editor = ({ data, earned }: { data: FeaturedBadgesResponse; earned: EarnedBadge[] }) => {
  const save = useSetFeaturedBadges();
  const [mode, setMode] = useState<"auto" | "custom">(data.mode);
  const [chosen, setChosen] = useState<string[]>(data.chosen);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const groupId = useId();

  const dirty = mode !== data.mode || (mode === "custom" && chosen.join("|") !== data.chosen.join("|"));

  const toggle = (code: string) =>
    setChosen((current) =>
      current.includes(code) ? current.filter((c) => c !== code) : current.length >= data.max ? current : [...current, code],
    );

  const submit = async (codes: string[] | null) => {
    setError("");
    setNotice("");
    try {
      const next = await save.mutateAsync(codes);
      setNotice(next.mode === "auto" ? "Sélection automatique rétablie." : "Sélection enregistrée.");
    } catch (cause) {
      setError(
        getApiErrorCode(cause) === "CHAT_FEATURED_NOT_EARNED"
          ? "Vous ne pouvez mettre en avant que des badges que vous avez obtenus."
          : getApiErrorMessage(cause, "La sélection n'a pas pu être enregistrée."),
      );
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm font-medium text-ink">Actuellement affichés</p>
        {data.displayed.length > 0 ? (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {data.displayed.map((badge) => (
              <FeaturedBadgeChip key={badge.code} badge={badge} />
            ))}
          </div>
        ) : (
          <p className="mt-1 text-sm text-ink-muted">Aucun badge affiché dans les conversations.</p>
        )}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium text-ink">Mode de sélection</legend>
        <label className="flex items-start gap-2 text-sm text-ink">
          <input type="radio" name={groupId} checked={mode === "auto"} onChange={() => setMode("auto")} className="mt-0.5 accent-brand-600" />
          <span>
            Automatique
            <span className="block text-xs text-ink-subtle">Vos {data.max} badges les plus marquants sont choisis pour vous.</span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm text-ink">
          <input type="radio" name={groupId} checked={mode === "custom"} onChange={() => setMode("custom")} className="mt-0.5 accent-brand-600" />
          <span>
            Choix manuel
            <span className="block text-xs text-ink-subtle">De 0 à {data.max} badges parmi ceux que vous avez obtenus.</span>
          </span>
        </label>
      </fieldset>

      {mode === "custom" && (
        <fieldset>
          <legend className="text-sm font-medium text-ink">
            Badges à afficher ({chosen.length} / {data.max})
          </legend>
          {earned.length === 0 ? (
            <p className="mt-1 text-sm text-ink-muted">Vous n'avez pas encore de badge : aucun ne peut être affiché.</p>
          ) : (
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {earned.map((badge) => {
                const checked = chosen.includes(badge.code);
                const blocked = !checked && chosen.length >= data.max;
                return (
                  <li key={badge.code}>
                    <label
                      className={`flex items-center gap-3 rounded-xl border p-2 text-sm ${
                        checked ? "border-brand-600 bg-brand-50" : "border-line"
                      } ${blocked ? "opacity-60" : "cursor-pointer hover:bg-gray-50"}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={blocked}
                        onChange={() => toggle(badge.code)}
                        className="h-4 w-4 accent-brand-600"
                      />
                      <BadgeMedal badge={badge} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-ink">{badge.name}</span>
                        {badge.refKey && <span className="block truncate text-xs text-ink-subtle">{badge.refLabel ?? badge.refKey}</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </fieldset>
      )}

      {notice && <Alert tone="success">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}

      <div className="flex flex-wrap gap-2">
        <Button loading={save.isPending} disabled={!dirty} onClick={() => submit(mode === "auto" ? null : chosen)}>
          Enregistrer
        </Button>
        {data.mode === "custom" && (
          <Button
            variant="secondary"
            disabled={save.isPending}
            onClick={() => {
              setMode("auto");
              void submit(null);
            }}
          >
            Revenir à la sélection automatique
          </Button>
        )}
      </div>
    </div>
  );
};

/** Badges mis en avant dans les conversations (nom, médaille, palier) : automatique ou choix manuel. */
const FeaturedBadgesSection = ({ earned }: { earned: EarnedBadge[] }) => {
  const query = useFeaturedBadges();
  return (
    <Card as="section" aria-label="Badges affichés dans les conversations" className="flex flex-col gap-3">
      <div>
        <h2 className="text-base font-semibold text-ink">Badges affichés dans les conversations</h2>
        <p className="text-sm text-ink-muted">
          Les participants voient jusqu'à 3 de vos badges sur votre fiche, dans la liste des participants d'un événement.
        </p>
      </div>
      {query.isLoading ? (
        <LoadingState label="Chargement…" className="py-6" />
      ) : query.isError || !query.data ? (
        <Alert>
          <span>{getApiErrorMessage(query.error, "Impossible de charger cette sélection.")} </span>
          <button type="button" className="font-medium underline" onClick={() => void query.refetch()}>
            Réessayer
          </button>
        </Alert>
      ) : (
        <Editor key={`${query.data.mode}:${query.data.chosen.join("|")}`} data={query.data} earned={earned} />
      )}
    </Card>
  );
};

export default FeaturedBadgesSection;
