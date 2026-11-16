import {
  event_status,
  task_slot_status,
  task_type,
} from 'prisma/generated/prisma/enums';
import {
  closeIssue,
  collectPublishIssues,
  MAX_SLOT_DURATION_HOURS,
  slotTimingIssue,
  timeBasedStatus,
  type PublishableEventInfo,
} from './event-rules';

const NOW = new Date('2030-01-01T00:00:00Z');
const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);

const slot = (s: number, e: number, capacity = 2) => ({
  start: at(s),
  end: at(e),
  capacity,
  status: task_slot_status.open,
});

const complete = (): PublishableEventInfo => ({
  name: 'Tournoi',
  description: 'Tournoi annuel',
  start: at(48),
  end: at(56),
  address: {
    street: '1 rue du Stade',
    city: 'Nancy',
    postal_code: '54000',
    country: 'France',
  },
  task: [{ name: 'Accueil', type: task_type.during, slots: [slot(48, 50)] }],
});

describe('Règles du cycle de vie des événements', () => {
  describe('collectPublishIssues (BL-EVT-02, BL-EVT-07)', () => {
    it('événement complet et à venir : publiable', () => {
      expect(collectPublishIssues(complete(), NOW)).toEqual([]);
    });

    it.each([
      ['titre', { name: ' ' }],
      ['description', { description: null }],
      [
        'lieu',
        {
          address: {
            street: '',
            city: 'Nancy',
            postal_code: '54000',
            country: 'France',
          },
        },
      ],
      ['dates', { start: null }],
      ['fin avant début', { end: at(47) }],
      ['début passé', { start: at(-1) }],
      ['tâches', { task: [] }],
    ])('manque signalé : %s', (_label, override) => {
      const issues = collectPublishIssues({ ...complete(), ...override }, NOW);
      expect(issues.length).toBeGreaterThan(0);
    });

    it('capacité nulle refusée', () => {
      const event = complete();
      event.task[0].slots[0].capacity = 0;
      expect(collectPublishIssues(event, NOW).join(' ')).toContain('capacité');
    });

    it('une tâche sans créneau actif (aucun, ou tous annulés) bloque la publication', () => {
      const event = complete();
      event.task[0].slots = [];
      expect(collectPublishIssues(event, NOW).join(' ')).toContain('créneau');
      event.task[0].slots = [
        { ...slot(48, 50), status: task_slot_status.cancelled },
      ];
      expect(collectPublishIssues(event, NOW).join(' ')).toContain('créneau');
    });

    it('plusieurs créneaux, sur plusieurs jours : chacun contrôlé', () => {
      const event = { ...complete(), end: at(80) };
      event.task[0].slots = [slot(48, 52), slot(72, 76, 5)];
      expect(collectPublishIssues(event, NOW)).toEqual([]);
      event.task[0].slots.push(slot(79, 82));
      expect(collectPublishIssues(event, NOW).join(' ')).toContain('créneau 3');
    });

    it('sans exigence de futur (modification d’un événement publié), un début passé est toléré', () => {
      const event = { ...complete(), start: at(-1) };
      event.task[0].slots = [slot(-1, 2)];
      expect(
        collectPublishIssues(event, NOW, { requireFuture: false }),
      ).toEqual([]);
    });

    it('un créneau fermé déjà passé ne bloque pas la publication', () => {
      const event = { ...complete(), start: at(1) };
      event.task[0].type = task_type.before;
      event.task[0].slots = [
        { ...slot(-3, -1), status: task_slot_status.closed },
        slot(0.5, 1),
      ];
      expect(collectPublishIssues(event, NOW)).toEqual([]);
    });
  });

  describe('slotTimingIssue (BL-TASK-01)', () => {
    const start = at(10);
    const end = at(40);
    const check = (type: task_type, s: number, e: number) =>
      slotTimingIssue(type, { start: at(s), end: at(e) }, start, end);

    it('un créneau « pendant » peut ne couvrir qu’une partie de l’événement', () => {
      expect(check(task_type.during, 12, 14)).toBeNull();
    });
    it('un créneau « pendant » hors période est refusé', () => {
      expect(check(task_type.during, 9, 14)).not.toBeNull();
    });
    it('un créneau « avant » (installation) se déroule avant le début', () => {
      expect(check(task_type.before, 6, 10)).toBeNull();
      expect(check(task_type.before, 11, 12)).not.toBeNull();
    });
    it('un créneau « après » (rangement) se termine après la fin', () => {
      expect(check(task_type.after, 39, 42)).toBeNull();
      expect(check(task_type.after, 12, 14)).not.toBeNull();
    });
    it('fin avant début ou durée nulle refusées', () => {
      expect(check(task_type.during, 14, 12)).not.toBeNull();
      expect(check(task_type.during, 14, 14)).not.toBeNull();
    });
    it('un créneau peut traverser minuit, dans la limite de 24 h', () => {
      // 22 h → 4 h le lendemain
      expect(check(task_type.during, 22, 28)).toBeNull();
      expect(
        check(task_type.during, 11, 11 + MAX_SLOT_DURATION_HOURS),
      ).toBeNull();
      expect(
        check(task_type.during, 11, 11.5 + MAX_SLOT_DURATION_HOURS),
      ).toContain('24');
    });
    it('brouillon sans dates d’événement : seuls ordre et durée sont contrôlés', () => {
      expect(
        slotTimingIssue(
          task_type.during,
          { start: at(1), end: at(2) },
          null,
          null,
        ),
      ).toBeNull();
    });
  });

  describe('closeIssue (BL-EVT-05)', () => {
    it('clôture possible après la fin prévue', () => {
      expect(closeIssue(event_status.in_progress, at(-1), NOW)).toBeNull();
      expect(closeIssue(event_status.published, at(-1), NOW)).toBeNull();
    });
    it('pas de clôture prématurée', () => {
      expect(closeIssue(event_status.in_progress, at(1), NOW)).not.toBeNull();
    });
    it('pas de double clôture ni de clôture d’un brouillon ou d’un événement annulé', () => {
      expect(closeIssue(event_status.end, at(-1), NOW)).toContain('déjà');
      expect(closeIssue(event_status.draft, at(-1), NOW)).not.toBeNull();
      expect(closeIssue(event_status.cancelled, at(-1), NOW)).not.toBeNull();
    });
  });

  describe('timeBasedStatus', () => {
    it('publié → en cours au début, puis terminé à la fin', () => {
      expect(timeBasedStatus(event_status.published, at(1), at(2), NOW)).toBe(
        event_status.published,
      );
      expect(timeBasedStatus(event_status.published, at(-1), at(2), NOW)).toBe(
        event_status.in_progress,
      );
      expect(
        timeBasedStatus(event_status.in_progress, at(-2), at(-1), NOW),
      ).toBe(event_status.end);
    });
    it('brouillon et annulé ne changent jamais automatiquement', () => {
      expect(timeBasedStatus(event_status.draft, at(-2), at(-1), NOW)).toBe(
        event_status.draft,
      );
      expect(timeBasedStatus(event_status.cancelled, at(-2), at(-1), NOW)).toBe(
        event_status.cancelled,
      );
    });
  });
});
