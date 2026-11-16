import { event_status, task_type } from 'prisma/generated/prisma/enums';
import {
  closeIssue,
  collectPublishIssues,
  taskTimingIssue,
  timeBasedStatus,
  type PublishableEventInfo,
} from './event-rules';

const NOW = new Date('2030-01-01T00:00:00Z');
const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);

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
  task: [
    {
      name: 'Accueil',
      type: task_type.during,
      start: at(48),
      end: at(50),
      number_of_volunteer: 2,
    },
  ],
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
      event.task[0].number_of_volunteer = 0;
      expect(collectPublishIssues(event, NOW).join(' ')).toContain('capacité');
    });

    it('sans exigence de futur (modification d’un événement publié), un début passé est toléré', () => {
      const event = { ...complete(), start: at(-1) };
      event.task[0].start = at(-1);
      expect(
        collectPublishIssues(event, NOW, { requireFuture: false }),
      ).toEqual([]);
    });
  });

  describe('taskTimingIssue', () => {
    const start = at(10);
    const end = at(20);
    const task = (type: task_type, s: number, e: number) => ({
      name: 'T',
      type,
      start: at(s),
      end: at(e),
      number_of_volunteer: 1,
    });

    it('une tâche « pendant » peut ne couvrir qu’une partie de l’événement', () => {
      expect(
        taskTimingIssue(task(task_type.during, 12, 14), start, end),
      ).toBeNull();
    });
    it('une tâche « pendant » hors période est refusée', () => {
      expect(
        taskTimingIssue(task(task_type.during, 9, 14), start, end),
      ).not.toBeNull();
    });
    it('une tâche « avant » (installation) se déroule avant le début', () => {
      expect(
        taskTimingIssue(task(task_type.before, 6, 10), start, end),
      ).toBeNull();
      expect(
        taskTimingIssue(task(task_type.before, 11, 12), start, end),
      ).not.toBeNull();
    });
    it('une tâche « après » (rangement) se termine après la fin', () => {
      expect(
        taskTimingIssue(task(task_type.after, 19, 22), start, end),
      ).toBeNull();
      expect(
        taskTimingIssue(task(task_type.after, 12, 14), start, end),
      ).not.toBeNull();
    });
    it('fin avant début refusée', () => {
      expect(
        taskTimingIssue(task(task_type.during, 14, 12), start, end),
      ).not.toBeNull();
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
