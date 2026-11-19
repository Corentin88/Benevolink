import {
  CHAT_LIMITS,
  ChatRuleError,
  SlidingWindowLimiter,
  canDelete,
  canEdit,
  digestDue,
  excerpt,
  isReaction,
  mentionRecipients,
  normalizeText,
  presenceStatus,
  sanitizeMentions,
} from './chat-message-rules';
import { pickFeatured, parseFeatured } from './chat-profile';
import type { ChatRole } from './chat-rules';

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as ChatRuleError).code;
  }
  return null;
};

describe('Règles des messages (7b-7f)', () => {
  it('normalise le texte sans interpréter le HTML, borne à 4 000 caractères', () => {
    expect(normalizeText('  a\r\nb\u0000<script>  ', 20)).toBe('a\nb<script>');
    expect(code(() => normalizeText('   ', 10))).toBe('CHAT_BODY_REQUIRED');
    expect(code(() => normalizeText(42, 10))).toBe('CHAT_BODY_REQUIRED');
    // Points de code : 4 000 émojis admis, 4 001 refusés
    expect(normalizeText('😀'.repeat(4000), CHAT_LIMITS.bodyMax)).toHaveLength(
      8000,
    );
    expect(
      code(() => normalizeText('😀'.repeat(4001), CHAT_LIMITS.bodyMax)),
    ).toBe('CHAT_BODY_TOO_LONG');
  });

  it('édition 30 min par l’auteur ; suppression par l’auteur tant que le salon est ouvert', () => {
    const now = new Date('2026-11-19T12:00:00Z');
    const m = {
      authorId: 1,
      createdAt: new Date('2026-11-19T11:31:00Z'),
      deletedAt: null,
      removedAt: null,
    };
    expect(canEdit(m, 1, true, now)).toBe(true);
    expect(canEdit(m, 2, true, now)).toBe(false);
    expect(canEdit(m, 1, false, now)).toBe(false);
    expect(
      canEdit(
        { ...m, createdAt: new Date('2026-11-19T11:30:00Z') },
        1,
        true,
        now,
      ),
    ).toBe(false);
    expect(canDelete(m, 1, true)).toBe(true);
    expect(canDelete(m, 1, false)).toBe(false);
    expect(canDelete({ ...m, deletedAt: now }, 1, true)).toBe(false);
  });

  it('réactions limitées à la liste validée', () => {
    expect(['👍', '❤️', '😂', '🎉', '✅', '👀'].every(isReaction)).toBe(true);
    expect(isReaction('💩')).toBe(false);
  });

  it('mentions : identifiants structurés, droits, affectés actifs, dédoublonnage', () => {
    const members = new Map<number, ChatRole>([
      [1, 'principal'],
      [2, 'volunteer'],
      [3, 'volunteer'],
      [4, 'co_organizer'],
    ]);
    const taskAssignees = new Map([
      [10, [2, 3]],
      [11, [] as number[]],
    ]);
    const targets = sanitizeMentions({
      users: [2, 2, -1, 'x'],
      tasks: [10],
      all: true,
    });
    expect(targets).toEqual({ users: [2], tasks: [10], all: true });
    const r = mentionRecipients({
      authorId: 1,
      members,
      targets,
      taskAssignees,
      canMentionGroups: true,
    });
    expect([...r]).toEqual([
      [2, 'user'],
      [3, 'task'],
      [4, 'all'],
    ]);
    expect(
      code(() =>
        mentionRecipients({
          authorId: 2,
          members,
          targets: { users: [], tasks: [10], all: false },
          taskAssignees,
          canMentionGroups: false,
        }),
      ),
    ).toBe('CHAT_MENTION_FORBIDDEN');
    expect(
      code(() =>
        mentionRecipients({
          authorId: 2,
          members,
          targets: { users: [99], tasks: [], all: false },
          taskAssignees,
          canMentionGroups: false,
        }),
      ),
    ).toBe('CHAT_MENTION_INVALID');
    expect(
      code(() =>
        mentionRecipients({
          authorId: 1,
          members,
          targets: { users: [], tasks: [77], all: false },
          taskAssignees,
          canMentionGroups: true,
        }),
      ),
    ).toBe('CHAT_MENTION_INVALID');
    expect(
      code(() =>
        sanitizeMentions({
          users: Array.from({ length: 51 }, (_v, i) => i + 1),
        }),
      ),
    ).toBe('CHAT_TOO_MANY_MENTIONS');
  });

  it('présence : absent après 5 min, masquée par l’option de confidentialité', () => {
    const now = 10 * 60_000;
    expect(presenceStatus(true, now - 60_000, false, now)).toBe('online');
    expect(presenceStatus(true, now - 5 * 60_000, false, now)).toBe('away');
    expect(presenceStatus(false, now, false, now)).toBe('offline');
    expect(presenceStatus(true, now, true, now)).toBe('offline');
  });

  it('récapitulatif dû selon la fréquence (jamais / horaire / quotidien / hebdomadaire)', () => {
    const now = new Date('2026-11-19T12:00:00Z');
    const h = (n: number) => new Date(now.getTime() - n * 3_600_000);
    expect(digestDue('never', null, now)).toBe(false);
    expect(digestDue('daily', null, now)).toBe(true);
    expect(digestDue('daily', h(12), now)).toBe(false);
    expect(digestDue('daily', h(24), now)).toBe(true);
    expect(digestDue('hourly', h(1), now)).toBe(true);
    expect(digestDue('weekly', h(100), now)).toBe(false);
  });

  it('anti-spam : fenêtres glissantes par clé', () => {
    const limiter = new SlidingWindowLimiter([{ max: 2, ms: 1_000 }]);
    expect(limiter.take('a', 0)).toBe(true);
    expect(limiter.take('a', 10)).toBe(true);
    expect(limiter.take('a', 20)).toBe(false);
    expect(limiter.take('b', 20)).toBe(true);
    expect(limiter.take('a', 1_011)).toBe(true);
  });

  it('extrait court sans retour à la ligne', () => {
    expect(excerpt('a\n\nb')).toBe('a b');
    expect(excerpt('x'.repeat(200), 10)).toBe(`${'x'.repeat(9)}…`);
    expect(excerpt(null)).toBeNull();
  });

  it('badges mis en avant : choisis encore acquis, sinon trois plus hauts paliers', () => {
    const earned = [
      { code: 'a', threshold: 1 },
      { code: 'b', threshold: 25 },
      { code: 'c', threshold: 5 },
      { code: 'd', threshold: 10 },
    ];
    expect(pickFeatured(earned, null).map((b) => b.code)).toEqual([
      'b',
      'd',
      'c',
    ]);
    // Badge retiré (absent des acquis) : jamais affiché
    expect(pickFeatured(earned, ['retire', 'a']).map((b) => b.code)).toEqual([
      'a',
    ]);
    expect(pickFeatured(earned, [])).toEqual([]);
    expect(parseFeatured(['a', 'a', 3, 'b', 'c', 'd'])).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(parseFeatured(null)).toBeNull();
  });
});
