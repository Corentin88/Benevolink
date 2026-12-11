/// <reference types="cypress" />
// R3 : présences, évaluations et réputation, uniquement via les API et écrans réels.
// Les créneaux terminés sont sélectionnés par leur état métier. Les deux pointages initiaux
// utilisent des associations distinctes, sans réutiliser les données modifiées par une autre spec.
import type { Interception } from "cypress/types/net-stubbing";
import type { MyApplications } from "../../src/interfaces/Application";
import type { AttendanceRecord, EventAttendance, MyAttendance, TrackedAssignment, TrackedSlot } from "../../src/interfaces/Attendance";
import type { KarmaHistoryPage, MyBadges, MyKarma, MyReport, MyReviewsPage, OrganizationReputation } from "../../src/interfaces/Engagement";
import { formatSlot } from "../../src/utils/event-time";
import { API } from "../support/e2e-real";

const TEAM: Record<string, string> = {
  "Entraide Alimentaire Lyonnaise": "lea.lefebvre",
  "Les Jardins Partagés du Vieux-Lille": "julien.bernard",
  "Courir Ensemble Nantes": "lucas.david",
  "Festival des Arts de Rue de Montreuil": "louis.roux",
  "Littoral Propre Méditerranée": "claire.robert",
  "Maraude Solidaire Bordelaise": "sarah.vincent",
  "Soutien Scolaire Toulousain": "isabelle.petit",
  "Refuge des Quatre Pattes": "maxime.fournier",
  "Atelier Vélo Solidaire Rennais": "nathalie.leroy",
  "Lien Seniors Strasbourg": "pierre.moreau",
  "Montagne Pour Tous Annecy": "emilie.simon",
  "Concerts Solidaires de Grenoble": "hugo.michel",
};

const ENTRAIDE = "Entraide Alimentaire Lyonnaise";
const JARDINS = "Les Jardins Partagés du Vieux-Lille";
const NANTES = "Courir Ensemble Nantes";
const DAY = 86_400_000;

interface Organization { id: number; name: string }
interface ManagedEvent { id: number; name: string; end: string; organization: Organization }
interface ManagedEvents { organizations: Organization[]; events: ManagedEvent[] }

interface Fixture {
  event: EventAttendance["event"];
  slot: TrackedSlot;
  assignment: TrackedAssignment;
  alreadyParticipated: boolean;
}

const signIn = (key: string) => {
  cy.clearAllCookies();
  cy.clearAllLocalStorage();
  cy.clearAllSessionStorage();
  cy.loginUi(`${key}@recette.benevolink.test`);
  return cy.get<Interception["response"]>("@loginResponse").then((response) => {
    const token = response?.body?.accessToken as string | undefined;
    expect(token, `session de ${key}`).to.be.a("string");
    return token!;
  });
};

// Convention d’adresse de la seed, identique à la recette candidatures.
const volunteerKey = (name: string) => {
  const [first, ...last] = name.trim().split(/\s+/);
  const slug = (part: string) => part.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
  return `${slug(first)}.${slug(last.join(" "))}`;
};

const get = <T>(path: string, token?: string) =>
  cy.request<T>({ url: `${API}${path}`, headers: token ? { Authorization: `Bearer ${token}` } : {} }).its("body");

const attendance = (token: string, eventId: number) => get<EventAttendance>(`/event/${eventId}/attendance`, token);

const firstMatch = <T, R>(
  candidates: readonly T[],
  read: (candidate: T) => Cypress.Chainable<{ match: R | null }>,
  description: string,
  index = 0,
): Cypress.Chainable<R> => {
  const candidate = candidates[index];
  if (candidate === undefined) throw new Error(description);
  return read(candidate).then(({ match }) => match === null ? firstMatch(candidates, read, description, index + 1) : cy.wrap<R>(match, { log: false }));
};

const closedFixture = (token: string, organization: string, purpose: "pointage" | "évaluation") =>
  get<ManagedEvents>("/event/managed?status=end", token).then(({ events }) => {
    const candidates = events.filter((event) => event.organization.name === organization && Date.parse(event.end) > Date.now() - 15 * DAY)
      .sort((a, b) => Date.parse(b.end) - Date.parse(a.end) || a.id - b.id);
    return firstMatch(candidates, ({ id }) =>
      attendance(token, id).then(({ event, slots }): { match: Fixture | null } => {
        const assignments = slots.filter((slot) => slot.status !== "cancelled").flatMap((slot) => slot.assignments);
        for (const slot of slots) {
          if (slot.phase !== "finished" || slot.status === "cancelled") continue;
          for (const assignment of slot.assignments) {
            const alreadyParticipated = assignments.some((other) =>
              other.volunteer.id === assignment.volunteer.id && ["present", "partial"].includes(other.current?.outcome ?? ""),
            );
            if (purpose === "pointage" && (assignment.status !== "active" || assignment.current)) continue;
            if (purpose === "évaluation" && (alreadyParticipated || assignment.openClaim ||
              (assignment.current ? assignment.current.outcome !== "absent" : assignment.status !== "active"))) continue;
            return { match: { event, slot, assignment, alreadyParticipated } };
          }
        }
        return { match: null };
      }), `Aucune affectation admissible au ${purpose} sur les événements clôturés récents de « ${organization} ».`);
  });

const dialog = () => cy.get("[role=dialog]");
const activate = (tab: RegExp) => cy.contains("[role=group] button", tab).click();
const slotText = (f: Pick<Fixture, "event" | "slot">) => formatSlot(f.slot.start, f.slot.end, f.event.timezone);
const teamRow = (f: Fixture) =>
  cy.get("section > div").filter((_, el) => [...el.children].some((c) => c.textContent === f.slot.task.name)
    && [...el.children].some((c) => c.textContent === slotText(f)))
    .parent("section").find("ul > li")
    .filter((_, el) => el.querySelector("span.font-medium")?.textContent === f.assignment.volunteer.name)
    .should("have.length", 1);

const history = () => {
  cy.navigateInApp("/mes-candidatures");
  activate(/^Historique/);
};

const historyMission = (eventId: number, task: string, time: string) =>
  cy.get("li").filter((_, el) => !!el.querySelector(`a[href="/event/${eventId}"]`) &&
    (el.textContent ?? "").includes(`${task} · ${time}`) && (el.textContent ?? "").includes("Mission ·"))
    .should("have.length", 1);

const reviewItem = (eventId: number) => cy.get(`section[aria-label="Évaluations par participation"] a[href="/event/${eventId}"]`).closest("li");

const participationLevel = (badges: MyBadges) => {
  const track = badges.progress.find((p) => p.family === "volunteer_general" && p.criterion === "events");
  expect(track, "progression des badges de participation").to.exist;
  return track!.current;
};

describe("Présences, évaluations et réputation", () => {
  it("l’équipe valide une présence terminée ; le bénévole retrouve la mission, le mouvement de karma et la progression des badges", () => {
    signIn(TEAM[ENTRAIDE]).then((teamToken) => closedFixture(teamToken, ENTRAIDE, "pointage")).then((f) => {
      const key = volunteerKey(f.assignment.volunteer.name);
      signIn(key).then((beforeToken) => get<MyBadges>("/badges/me", beforeToken)).then((beforeBadges) => {
        signIn(TEAM[ENTRAIDE]);
        cy.navigateInApp(`/event/${f.event.id}/presences`);
        cy.intercept("POST", `**/assignments/${f.assignment.id}/attendance`).as("confirmPresence");
        teamRow(f).should("contain", "Présence non vérifiée").contains("button", /^Présent$/).click();
        dialog().should("contain", f.assignment.volunteer.name).contains("button", /^Confirmer$/).click();
        cy.wait("@confirmPresence").then(({ response }) => {
          expect(response?.statusCode).to.eq(200);
          expect(response?.body.outcome).to.eq("present");
        });
        activate(/^Terminés/);
        teamRow(f).should("contain", "Participation effectuée");

        signIn(key).then((token) => {
          history();
          historyMission(f.event.id, f.slot.task.name, slotText(f)).should("contain", "Participation effectuée");
          get<KarmaHistoryPage>("/karma/me/history?limit=50", token).then(({ items }) => {
            const grants = items.filter((m) => m.event?.id === f.event.id && m.origin === "participation" && m.operation === "grant");
            expect(grants, "un seul gain pour cet événement").to.have.length(1);
            expect(grants[0].amount).to.eq(10);
          });
          get<MyBadges>("/badges/me", token).then((badges) => {
            expect(participationLevel(badges), "progression par événement validé")
              .to.eq(participationLevel(beforeBadges) + (f.alreadyParticipated ? 0 : 1));
          });
        });
      });
    });
  });

  it("Arthur demande une correction ; l’équipe accepte la demande puis corrige le pointage avec un motif tracé", () => {
    const message = "Le responsable de poste peut confirmer ma présence.";
    const note = "Le responsable de poste confirme la participation.";
    const reason = "Présence vérifiée auprès du responsable de poste.";
    signIn("arthur.chevalier").then((token) =>
      get<MyAttendance[]>("/attendance/mine", token).then((results) =>
        get<MyApplications>("/applications/mine", token).then(({ assignments }) => {
          const candidates = assignments.filter((a) => a.slot.event.status === "end" && a.slot.status !== "cancelled" &&
            results.some((r) => r.assignmentId === a.id && r.current.outcome === "absent" &&
              r.current.absenceStatus !== "pending" && !r.claims.some((c) => c.status === "open")),
          ).sort((a, b) => Date.parse(b.slot.end) - Date.parse(a.slot.end) || a.id - b.id);
          return firstMatch(candidates, (mission) =>
            cy.request<{ organization?: Organization }>({ url: `${API}/event/${mission.slot.event.id}`, failOnStatusCode: false })
              .then(({ status, body }) => {
                if (status === 404) return { match: null };
                expect(status).to.eq(200);
                const team = TEAM[body.organization?.name ?? ""];
                return { match: team ? { mission, team } : null };
              }), "Arthur n’a pas d’absence corrigible et sans demande ouverte sur un événement d’une équipe de recette.");
        }),
      ),
    ).then(({ mission, team }) => {
      const { event, task, start, end } = mission.slot;
      const time = formatSlot(start, end, event.timezone);
      history();
      historyMission(event.id, task.name, time).contains("button", "Signaler une erreur").click();
      dialog().find("textarea").type(message);
      cy.intercept("POST", `**/assignments/${mission.id}/attendance-claims`).as("claim");
      dialog().contains("button", /^Envoyer$/).click();
      cy.wait("@claim").its("response.statusCode").should("eq", 201);
      historyMission(event.id, task.name, time).should("contain", "Votre demande de correction : en cours d'examen");

      signIn(team).then((token) => attendance(token, event.id).then((tracking) => {
        const slot = tracking.slots.find((s) => s.id === mission.slot.id)!;
        const assignment = slot.assignments.find((a) => a.id === mission.id)!;
        expect(assignment.openClaim?.message).to.eq(message);
        const f = { event: tracking.event, slot, assignment, alreadyParticipated: false };
        cy.navigateInApp(`/event/${event.id}/presences`);
        activate(/^Demandes/);
        teamRow(f).should("contain", message).contains("button", /^Accepter$/).click();
        dialog().find("textarea").type(note);
        cy.intercept("POST", `**/attendance-claims/${assignment.openClaim!.id}/resolve`).as("resolveClaim");
        dialog().contains("button", /^Accepter$/).click();
        cy.wait("@resolveClaim").its("response.body.status").should("eq", "accepted");

        activate(/^Terminés/);
        teamRow(f).contains("button", /^Corriger$/).click();
        dialog().contains("label", /^Présent/).click();
        dialog().contains("label", /^Motif de la correction/).find("input").type(reason);
        cy.intercept("POST", `**/assignments/${mission.id}/attendance`).as("correctRecord");
        dialog().contains("button", /^Enregistrer$/).click();
        cy.wait("@correctRecord").then(({ response }) => {
          expect(response?.statusCode).to.eq(200);
          expect(response?.body.correctionOfId).to.eq(assignment.current?.id);
          expect(response?.body.outcome).to.eq("present");
        });
        teamRow(f).contains("summary", "Historique").click();
        teamRow(f).find("details").should("contain", reason).and("contain", note).and("contain", "acceptée");
      }));

      signIn("arthur.chevalier");
      history();
      historyMission(event.id, task.name, time).should("contain", "Participation effectuée").and("contain", reason);
    });
  });

  it("l’équipe évalue un bénévole après le pointage ; l’avis est révélé après le dépôt réciproque", () => {
    const teamComment = "Merci pour votre implication lors de la mission.";
    const volunteerComment = "Les consignes étaient claires dès mon arrivée.";
    signIn(TEAM[JARDINS]).then((token) => closedFixture(token, JARDINS, "évaluation").then((f) => {
      return cy.request<AttendanceRecord>({
        method: "POST", url: `${API}/assignments/${f.assignment.id}/attendance`,
        headers: { Authorization: `Bearer ${token}` },
        body: { outcome: "present", expectedRecordId: f.assignment.current?.id ?? null,
          ...(f.assignment.current ? { correctionReason: "Présence vérifiée pour préparer l’évaluation de recette." } : {}) },
      }).then(({ status }) => {
        expect(status).to.eq(200);
        return f;
      });
    })).then((f) => {
      const { id } = f.event;
      cy.navigateInApp(`/feedback/${id}`);
      cy.contains("[data-cy=review-card] h2", f.assignment.volunteer.name).closest("[data-cy=review-card]").within(() => {
        cy.get("input[type=radio][value=4]").should("have.length", 3).check({ force: true });
        cy.get("textarea").type(teamComment);
      });
      cy.intercept("POST", `**/event/${id}/reviews/volunteers/${f.assignment.volunteer.id}`).as("teamReview");
      cy.contains("[data-cy=review-card] h2", f.assignment.volunteer.name).closest("[data-cy=review-card]")
        .contains("button", "Enregistrer l’évaluation").click();
      cy.wait("@teamReview").its("response.statusCode").should("be.oneOf", [200, 201]);

      signIn(volunteerKey(f.assignment.volunteer.name)).then((token) =>
        get<MyReviewsPage>("/reviews/mine", token).then(({ items }) => {
          const window = items.find((item) => item.event.id === id);
          expect(window?.canSubmit, "fenêtre de dépôt ouverte").to.eq(true);
          expect(Date.parse(window!.deadlineAt), "échéance réelle").to.be.greaterThan(Date.now());
          expect(window?.received, "avis organisateur confidentiel avant dépôt réciproque").to.eq(null);
        }),
      );
      cy.navigateInApp("/mon-engagement/evaluations");
      reviewItem(id).should("not.contain", teamComment).contains("button", "Évaluer l'association").click();
      dialog().find("input[type=radio][value=5]").should("have.length", 3).check({ force: true });
      dialog().find("textarea").type(volunteerComment);
      cy.intercept("POST", `**/event/${id}/reviews/organization`).as("volunteerReview");
      dialog().contains("button", "Envoyer mon avis").click();
      cy.wait("@volunteerReview").its("response.statusCode").should("be.oneOf", [200, 201]);
      reviewItem(id).should("contain", "Publiée le").and("contain", teamComment).and("contain", volunteerComment);
    });
  });

  it("Zoé répond à une évaluation publiée puis la conteste ; l’avis reste visible et ses récompenses restent stables", () => {
    const answer = "Merci pour le retour sur cette mission.";
    const explanation = "Je souhaite une vérification des éléments de cette évaluation.";
    signIn("zoe.guerin").then((token) => get<MyReviewsPage>("/reviews/mine", token).then(({ items }) =>
      get<MyReport[]>("/reviews/reports/mine", token).then((reports) => {
        const item = items.find((i) => i.received?.status === "published" && !i.received.response &&
          !reports.some((r) => r.reviewId === i.received?.id && r.responseId === null && r.status === "open"),
        );
        expect(item, "avis reçu publié, sans réponse ni contestation ouverte").to.exist;
        const id = item!.event.id;
        const reviewId = item!.received!.id;
        get<MyKarma>("/karma/me", token).then(({ balance }) => get<MyBadges>("/badges/me", token).then(({ earned }) => {
          cy.navigateInApp("/mon-engagement/evaluations");
          reviewItem(id).contains("button", /^Répondre$/).click();
          dialog().find("textarea").type(answer);
          cy.intercept("PUT", `**/reviews/${reviewId}/response`).as("answer");
          dialog().contains("button", "Publier la réponse").click();
          cy.wait("@answer").its("response.statusCode").should("be.oneOf", [200, 201]);
          reviewItem(id).should("contain", answer).contains("button", /^Contester$/).click();
          dialog().find('input[value="inaccurate"]').check();
          dialog().find("textarea").type(explanation);
          cy.intercept("POST", `**/reviews/${reviewId}/reports`).as("report");
          dialog().contains("button", /^Envoyer$/).click();
          cy.wait("@report").its("response.statusCode").should("eq", 201);
          cy.reload();
          reviewItem(id).should("contain", "Contestation en cours d'examen.").and("contain", answer).and("contain", "Publiée le");
          get<MyKarma>("/karma/me", token).its("balance").should("eq", balance);
          get<MyBadges>("/badges/me", token).then((after) =>
            expect(after.earned.map((b) => b.code).sort()).to.deep.eq(earned.map((b) => b.code).sort()),
          );
        }));
      }),
    ));
  });

  it("la fiche publique de l’association de Lucas présente ses événements réalisés, son karma, ses badges et ses avis", () => {
    signIn(TEAM[NANTES]).then((token) => get<ManagedEvents>("/event/managed?status=end", token)).then(({ organizations }) => {
      const club = organizations.find((org) => org.name === NANTES);
      expect(club, "association gérée par Lucas").to.exist;
      cy.clearAllCookies();
      cy.clearAllLocalStorage();
      cy.clearAllSessionStorage();
      get<OrganizationReputation>(`/club/${club!.id}/reputation`).then(({ stats, karma, badges, reviews }) => {
        expect(stats.realizedEvents).to.be.greaterThan(0);
        const firstBadge = badges.find((badge) => badge.criterion === "realized_events" && badge.threshold === 1);
        expect(firstBadge, "badge du premier événement réalisé").to.exist;
        expect(reviews.count).to.be.greaterThan(0);
        cy.visit(`/club/${club!.id}`);
        cy.get('section[aria-label="Réputation"]').within(() => {
          cy.get('[role="meter"][aria-label="Karma"]').should("have.attr", "aria-valuenow", String(karma.balance));
          cy.contains(/^Événements réalisés$/).parent().should("contain", String(stats.realizedEvents));
          cy.contains("#club-badges-title", "Badges obtenus").parent().should("contain", firstBadge!.name);
          cy.contains("#club-reviews-title", "Avis des bénévoles").should("be.visible");
          cy.contains(`${reviews.count} avis publié`).should("be.visible");
        });
      });
    });
  });
});
