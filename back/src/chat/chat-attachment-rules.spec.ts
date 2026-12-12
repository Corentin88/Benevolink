import { chatQuotas, quotaRefusal } from './chat-attachment-rules';

const MB = 1024 * 1024;
const usage = (
  o: Partial<
    Record<'userDay' | 'userEvent' | 'eventTotal' | 'eventVolunteers', number>
  > = {},
) => ({
  userDay: 0,
  userEvent: 0,
  eventTotal: 0,
  eventVolunteers: 0,
  ...o,
});

describe('Quotas des pièces jointes (7g)', () => {
  const q = chatQuotas();

  it('valeurs validées par défaut', () => {
    expect(q.team).toEqual({
      fileMax: 10 * MB,
      filesPerMessage: 5,
      perDay: 50 * MB,
      perEvent: 100 * MB,
    });
    expect(q.volunteer).toEqual({
      fileMax: 2 * MB,
      filesPerMessage: 2,
      perDay: 5 * MB,
      perEvent: 10 * MB,
    });
    expect(q.eventTotal).toBe(250 * MB);
    expect(q.teamReserved).toBe(100 * MB);
  });

  it('par fichier, par jour, par utilisateur et événement', () => {
    expect(quotaRefusal(q, false, 2 * MB + 1, usage())).toBe('FILE_TOO_LARGE');
    expect(quotaRefusal(q, true, 2 * MB + 1, usage())).toBeNull();
    expect(quotaRefusal(q, false, MB, usage({ userDay: 4.5 * MB }))).toBe(
      'QUOTA_DAY',
    );
    expect(quotaRefusal(q, false, MB, usage({ userEvent: 9.5 * MB }))).toBe(
      'QUOTA_USER_EVENT',
    );
    expect(quotaRefusal(q, true, MB, usage({ userEvent: 99.5 * MB }))).toBe(
      'QUOTA_USER_EVENT',
    );
  });

  it('volume global : 100 Mo réservés à l’équipe', () => {
    // Bénévoles : 150 Mo au plus
    expect(
      quotaRefusal(
        q,
        false,
        MB,
        usage({ eventTotal: 149.5 * MB, eventVolunteers: 149.5 * MB }),
      ),
    ).toBe('QUOTA_EVENT');
    expect(
      quotaRefusal(
        q,
        true,
        MB,
        usage({ eventTotal: 149.5 * MB, eventVolunteers: 149.5 * MB }),
      ),
    ).toBeNull();
    expect(quotaRefusal(q, true, MB, usage({ eventTotal: 249.5 * MB }))).toBe(
      'QUOTA_EVENT',
    );
  });

  it('configurable côté serveur', () => {
    process.env.CHAT_QUOTA_VOLUNTEER_FILE = '1000';
    try {
      expect(chatQuotas().volunteer.fileMax).toBe(1000);
    } finally {
      delete process.env.CHAT_QUOTA_VOLUNTEER_FILE;
    }
  });
});
