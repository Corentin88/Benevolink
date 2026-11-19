// Administration de la réputation (lot 6d.4). Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { badgeConditionText, criterionLabel, FAMILY_LABELS } from "../src/utils/admin-reputation.ts";

describe("catalogue des badges", () => {
  it("conditions lisibles, libellé corrigé de la catégorie prioritaire sur l'identifiant", () => {
    assert.equal(
      badgeConditionText({ family: "volunteer_category", criterion: "category_events", threshold: 3, refKey: "Securité", refLabel: "Sécurité" }),
      "Bénévole · catégorie de mission · Événements dans la catégorie ≥ 3 · Sécurité",
    );
    assert.equal(
      badgeConditionText({ family: "organization_general", criterion: "realized_events", threshold: 1, refKey: null }),
      "Association · général · Événements réalisés ≥ 1",
    );
  });

  it("critère inconnu affiché tel quel (jamais masqué)", () => {
    assert.equal(criterionLabel("nouveau_critere"), "nouveau_critere");
  });

  it("toutes les familles du schéma ont un libellé", () => {
    for (const f of ["volunteer_general", "volunteer_category", "volunteer_domain", "organization_general", "organization_domain", "organization_mobilization"])
      assert.ok(FAMILY_LABELS[f as keyof typeof FAMILY_LABELS]);
  });
});
