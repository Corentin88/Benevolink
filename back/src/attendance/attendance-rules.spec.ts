import {
  attendanceTimingError,
  karmaPlan,
  slotPhase,
} from './attendance-rules';

const slot = {
  start: new Date('2026-12-01T10:00:00Z'),
  end: new Date('2026-12-01T14:00:00Z'),
};
const at = (h: number, m = 0) =>
  new Date(
    `2026-12-01T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`,
  );

describe('attendance-rules', () => {
  it('phase du créneau', () => {
    expect(slotPhase(slot, at(9))).toBe('upcoming');
    expect(slotPhase(slot, at(10))).toBe('in_progress');
    expect(slotPhase(slot, at(14))).toBe('finished');
  });

  it('présence après la fin seulement, absence après le début', () => {
    expect(attendanceTimingError('present', slot, at(13))?.code).toBe(
      'MISSION_NOT_FINISHED',
    );
    expect(attendanceTimingError('present', slot, at(14))).toBeNull();
    expect(attendanceTimingError('absent', slot, at(9, 59))?.code).toBe(
      'MISSION_NOT_STARTED',
    );
    expect(attendanceTimingError('absent', slot, at(10, 30))).toBeNull();
  });

  it('départ anticipé : durée entre 1 min et la durée du créneau, déjà écoulée', () => {
    expect(attendanceTimingError('partial', slot, at(15), 120)).toBeNull();
    expect(attendanceTimingError('partial', slot, at(15), 240)?.code).toBe(
      'INVALID_DURATION',
    );
    expect(attendanceTimingError('partial', slot, at(15), 0)?.code).toBe(
      'INVALID_DURATION',
    );
    expect(attendanceTimingError('partial', slot, at(11), 90)?.code).toBe(
      'INVALID_DURATION',
    );
    expect(attendanceTimingError('partial', slot, at(11), 60)).toBeNull();
  });

  it('karma : participation, absence selon justification, bonus de remplacement', () => {
    expect(karmaPlan('present', null)).toEqual({
      participation: 'confirmed',
      no_show: null,
      late_replacement: 'confirmed',
    });
    expect(karmaPlan('partial', null).participation).toBe('confirmed');
    expect(karmaPlan('absent', 'pending')).toEqual({
      participation: null,
      no_show: 'pending',
      late_replacement: 'dismissed',
    });
    expect(karmaPlan('absent', 'unjustified').no_show).toBe('confirmed');
    expect(karmaPlan('absent', 'justified').no_show).toBe('dismissed');
  });

  it('bonus de remplacement : départ anticipé = décision explicite, absence = aucun', () => {
    expect(karmaPlan('partial', null, true).late_replacement).toBe('confirmed');
    expect(karmaPlan('partial', null, false).late_replacement).toBe(
      'dismissed',
    );
    expect(karmaPlan('partial', null).late_replacement).toBe('dismissed');
    expect(karmaPlan('absent', 'justified', true).late_replacement).toBe(
      'dismissed',
    );
  });
});
