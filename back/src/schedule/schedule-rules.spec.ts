import { task_type } from 'prisma/generated/prisma/enums';
import {
  classifyChange,
  overlaps,
  samePeriod,
  shiftSlotForReschedule,
} from './schedule-rules';

const h = (hour: number) => new Date(Date.UTC(2030, 5, 1, hour));

describe('schedule-rules', () => {
  it('chevauchement : bornes exclusives', () => {
    expect(
      overlaps({ start: h(10), end: h(12) }, { start: h(11), end: h(13) }),
    ).toBe(true);
    expect(
      overlaps({ start: h(10), end: h(12) }, { start: h(12), end: h(14) }),
    ).toBe(false);
    expect(
      overlaps({ start: h(10), end: h(14) }, { start: h(11), end: h(12) }),
    ).toBe(true);
  });

  it('report : avant / pendant suivent le début, après suit la fin ; durée conservée', () => {
    const oldEvent = { start: h(8), end: h(18) };
    const newEvent = { start: h(10), end: h(22) };
    const slot = { start: h(9), end: h(11) };
    expect(
      shiftSlotForReschedule(task_type.during, slot, oldEvent, newEvent),
    ).toEqual({
      start: h(11),
      end: h(13),
    });
    expect(
      shiftSlotForReschedule(task_type.before, slot, oldEvent, newEvent).start,
    ).toEqual(h(11));
    expect(
      shiftSlotForReschedule(
        task_type.after,
        { start: h(18), end: h(20) },
        oldEvent,
        newEvent,
      ),
    ).toEqual({ start: h(22), end: h(24) });
  });

  it('classification : important dès qu’un engagement est concerné', () => {
    expect(classifyChange(0)).toBe('minor');
    expect(classifyChange(2)).toBe('important');
    expect(
      samePeriod({ start: h(1), end: h(2) }, { start: h(1), end: h(2) }),
    ).toBe(true);
  });
});
