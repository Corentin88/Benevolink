import {
  DELEGATE_CAPABILITIES,
  effectivePrincipalId,
  eventCapabilities,
} from './event-roles';

describe('effectivePrincipalId', () => {
  it('principal membre : effectif tant qu’il est membre, sinon propriétaire', () => {
    expect(effectivePrincipalId(5, false, 1, [5])).toBe(5);
    expect(effectivePrincipalId(1, false, 1, [])).toBe(1);
    expect(effectivePrincipalId(5, false, 1, [])).toBe(1);
  });

  it('principal délégué (transfert à un co-organisateur) : sans condition d’appartenance', () => {
    expect(effectivePrincipalId(7, true, 1, [])).toBe(7);
  });

  it('principal effacé (compte supprimé) : propriétaire ; sans association : aucun', () => {
    expect(effectivePrincipalId(null, false, 1, [])).toBe(1);
    expect(effectivePrincipalId(5, true, null, [5])).toBeNull();
  });
});

describe('eventCapabilities', () => {
  const base = {
    userId: 10,
    isMember: false,
    isCoOrganizer: false,
    principalId: 1,
  };

  it('tiers : aucune capacité', () => {
    expect([...eventCapabilities(base)]).toEqual([]);
  });

  it('co-organisateur : coordination de l’événement, jamais de fonction réservée', () => {
    const caps = eventCapabilities({ ...base, isCoOrganizer: true });
    expect([...caps].sort()).toEqual([...DELEGATE_CAPABILITIES].sort());
    for (const c of [
      'edit',
      'co_organizers',
      'principal_transfer',
      'exclusion',
    ] as const)
      expect(caps.has(c)).toBe(false);
  });

  it('membre : capacités existantes + animation du salon, sans fonction réservée', () => {
    const caps = eventCapabilities({ ...base, isMember: true });
    expect(caps.has('edit')).toBe(true);
    expect(caps.has('chat_lead')).toBe(true);
    expect(caps.has('co_organizers')).toBe(false);
    expect(caps.has('principal_transfer')).toBe(false);
  });

  it('principal membre : tout ; principal délégué : coordination + fonctions réservées, sans édition', () => {
    const member = eventCapabilities({ ...base, userId: 1, isMember: true });
    expect(member.has('edit')).toBe(true);
    expect(member.has('exclusion')).toBe(true);
    const delegated = eventCapabilities({ ...base, userId: 1 });
    expect(delegated.has('edit')).toBe(false);
    expect(delegated.has('attendance')).toBe(true);
    expect(delegated.has('principal_transfer')).toBe(true);
  });
});
