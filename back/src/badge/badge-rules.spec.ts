import {
  catalogSeeds,
  criterionValue,
  organizationEventFacts,
  planAwards,
  toCounts,
  volunteerEventFacts,
  VolunteerFact,
} from './badge-rules';

const fact = (over: Partial<VolunteerFact>): VolunteerFact => ({
  id: 1,
  user_id: 7,
  kind: 'participation',
  status: 'confirmed',
  assignment_id: 1,
  decided_by_id: 2,
  task_id: 10,
  ...over,
});
const cls = {
  domains: ['Social'],
  taskCategories: { '10': ['Service'], '11': ['Service', 'Accueil'] },
};

describe('badge-rules', () => {
  it('catalogue : codes uniques, paliers 3/10/25 et 10/50/100', () => {
    const seeds = catalogSeeds(['Service'], ['Social']);
    expect(new Set(seeds.map((s) => s.code)).size).toBe(seeds.length);
    expect(
      seeds
        .filter((s) => s.family === 'volunteer_category')
        .map((s) => s.threshold),
    ).toEqual([3, 10, 25]);
    expect(
      seeds
        .filter((s) => s.family === 'organization_mobilization')
        .map((s) => s.threshold),
    ).toEqual([10, 50, 100]);
  });

  it('bénévole : une participation par événement, catégories des seules tâches effectuées', () => {
    const facts = volunteerEventFacts(
      5,
      3,
      [
        fact({ id: 1, task_id: 10 }),
        fact({ id: 2, task_id: 10, assignment_id: 2 }),
        fact({ id: 3, task_id: 11, assignment_id: 3 }),
        fact({ id: 4, task_id: 12, status: 'pending', assignment_id: 4 }),
      ],
      { ...cls, taskCategories: { ...cls.taskCategories, '12': ['Montage'] } },
    );
    expect(facts).toEqual(
      expect.arrayContaining([
        { kind: 'participation', ref: '' },
        { kind: 'organization', ref: '3' },
        { kind: 'domain', ref: 'Social' },
        { kind: 'category', ref: 'Service' },
        { kind: 'category', ref: 'Accueil' },
      ]),
    );
    expect(facts).toHaveLength(5);
  });

  it('bénévole : rien sans participation validée par un autre ; bonus seulement avec participation', () => {
    expect(
      volunteerEventFacts(5, 3, [fact({ decided_by_id: 7 })], cls),
    ).toEqual([]);
    expect(
      volunteerEventFacts(5, null, [fact({ kind: 'late_replacement' })], cls),
    ).toEqual([]);
    expect(
      volunteerEventFacts(
        5,
        null,
        [fact({}), fact({ id: 2, kind: 'late_replacement' })],
        cls,
      ),
    ).toContainEqual({ kind: 'late_replacement', ref: '' });
  });

  it('association : faits seulement pour un événement réalisé', () => {
    expect(organizationEventFacts(false, cls, [1])).toEqual([]);
    expect(organizationEventFacts(true, cls, [1, 1, 2])).toHaveLength(4);
  });

  it('compteurs et plan : seuil exact, retrait sous le seuil, badge archivé intouché', () => {
    const counts = toCounts([
      { kind: 'participation', ref: '', count: 3 },
      { kind: 'category', ref: 'Service', count: 3 },
      { kind: 'category', ref: 'Accueil', count: 1 },
    ]);
    expect(criterionValue('events', '', counts)).toBe(3);
    expect(criterionValue('distinct_categories', '', counts)).toBe(2);
    expect(criterionValue('category_events', 'Service', counts)).toBe(3);
    const defs = [
      {
        id: 1,
        criterion: 'category_events' as const,
        ref_key: 'Service',
        threshold: 3,
        status: 'active' as const,
      },
      {
        id: 2,
        criterion: 'category_events' as const,
        ref_key: 'Service',
        threshold: 10,
        status: 'active' as const,
      },
      {
        id: 3,
        criterion: 'events' as const,
        ref_key: '',
        threshold: 5,
        status: 'active' as const,
      },
      {
        id: 4,
        criterion: 'events' as const,
        ref_key: '',
        threshold: 1,
        status: 'archived' as const,
      },
    ];
    expect(
      planAwards(defs, [{ definition_id: 3, active: true }], counts),
    ).toEqual([
      { action: 'grant', definitionId: 1, count: 3, isNew: true },
      { action: 'revoke', definitionId: 3, count: 3 },
    ]);
    expect(
      planAwards(defs, [{ definition_id: 1, active: true }], counts),
    ).toEqual([]);
    // Badge archivé : acquis gardé s'il reste fondé, retiré si une correction l'invalide
    const archived = [{ ...defs[3], threshold: 5 }];
    expect(
      planAwards(archived, [{ definition_id: 4, active: true }], counts),
    ).toEqual([{ action: 'revoke', definitionId: 4, count: 3 }]);
    expect(
      planAwards(defs.slice(3), [{ definition_id: 4, active: true }], counts),
    ).toEqual([]);
  });
});
