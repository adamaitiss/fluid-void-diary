import { describe, expect, it } from 'vitest';
import { buildDiaryCsv, buildReport, getDaySummary, isSymptomVoid } from './reporting';
import { DailyReview, DEFAULT_SETTINGS, FluidEvent, VoidEvent } from './types';

const settings = DEFAULT_SETTINGS;

function fluid(timestamp: string, overrides: Partial<FluidEvent> = {}): FluidEvent {
  return {
    id: `fluid-${timestamp}`,
    timestamp,
    volumeMl: 300,
    drinkType: 'water',
    hasCaffeine: false,
    hasAlcohol: false,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function voidEvent(timestamp: string, overrides: Partial<VoidEvent> = {}): VoidEvent {
  return {
    id: `void-${timestamp}`,
    timestamp,
    volumeKind: 'not_measured',
    urgency0to5: 0,
    incompleteEmptying: false,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function localIso(year: number, month: number, day: number, hour: number, minute = 0): string {
  return new Date(year, month - 1, day, hour, minute).toISOString();
}

describe('reporting calculations', () => {
  it('counts night voids using the configured default window', () => {
    const events = [
      voidEvent(localIso(2026, 6, 21, 23, 59)),
      voidEvent(localIso(2026, 6, 22, 2, 30)),
      voidEvent(localIso(2026, 6, 22, 6, 0)),
    ];

    const summary = getDaySummary('2026-06-22', [], events, undefined, settings);

    expect(summary.nightVoidCount).toBe(1);
  });

  it('handles night windows that cross midnight', () => {
    const customSettings = { ...settings, nightWindowStart: '22:00', nightWindowEnd: '07:00' };
    const events = [
      voidEvent(localIso(2026, 6, 21, 21, 59)),
      voidEvent(localIso(2026, 6, 21, 22, 0)),
      voidEvent(localIso(2026, 6, 22, 6, 59)),
      voidEvent(localIso(2026, 6, 22, 7, 0)),
    ];

    const report = buildReport('2026-06-21', '2026-06-22', [], events, [], customSettings);

    expect(report.totalNightVoids).toBe(2);
  });

  it('uses daily sleep timing for night voids when a review has a sleep window', () => {
    const review: DailyReview = {
      date: '2026-06-22',
      sleepStartTime: '23:00',
      sleepEndTime: '08:00',
      closedAt: '2026-06-22T20:00:00.000Z',
      updatedAt: '2026-06-22T20:00:00.000Z',
    };
    const events = [voidEvent(localIso(2026, 6, 22, 7, 30)), voidEvent(localIso(2026, 6, 22, 8, 30))];

    const summary = getDaySummary('2026-06-22', [], events, review, settings);

    expect(summary.nightVoidCount).toBe(1);
  });

  it('groups events by their stored local date when available', () => {
    const report = buildReport(
      '2026-06-22',
      '2026-06-22',
      [],
      [
        voidEvent('2026-06-21T22:30:00.000Z', {
          localDate: '2026-06-22',
          localTime: '01:30',
          timezoneOffsetMinutes: -180,
        }),
      ],
      [],
      settings,
    );

    expect(report.totalVoids).toBe(1);
    expect(report.days[0].voidCount).toBe(1);
  });

  it('flags urgency 3 but not urgency 2 as symptom events', () => {
    expect(isSymptomVoid(voidEvent(localIso(2026, 6, 21, 10), { urgency0to5: 2 }))).toBe(false);
    expect(isSymptomVoid(voidEvent(localIso(2026, 6, 21, 11), { urgency0to5: 3 }))).toBe(true);
  });

  it('keeps measured urine separate from estimated and unmeasured events', () => {
    const report = buildReport(
      '2026-06-21',
      '2026-06-21',
      [],
      [
        voidEvent(localIso(2026, 6, 21, 10), { volumeKind: 'measured', volumeMl: 220 }),
        voidEvent(localIso(2026, 6, 21, 12), { volumeKind: 'small' }),
      ],
      [],
      settings,
    );

    expect(report.measuredUrineCount).toBe(1);
    expect(report.measuredUrineAverageMl).toBe(220);
    expect(report.unmeasuredUrineCount).toBe(1);
    expect(report.doctorSummaryMarkdown).toContain('без точного объема: 1');
  });

  it('shows no-data days separately from days with quiet data', () => {
    const report = buildReport(
      '2026-06-20',
      '2026-06-21',
      [fluid(localIso(2026, 6, 21, 8))],
      [voidEvent(localIso(2026, 6, 21, 9))],
      [],
      settings,
    );

    expect(report.daysWithData).toBe(1);
    expect(report.daysWithoutData).toBe(1);
    expect(report.doctorSummaryMarkdown).toContain('20.06');
  });

  it('labels context as same-day coincidences instead of causes', () => {
    const report = buildReport(
      '2026-06-21',
      '2026-06-21',
      [fluid(localIso(2026, 6, 21, 8), { drinkType: 'coffee', hasCaffeine: true })],
      [],
      [
        {
          date: '2026-06-21',
          stress0to10: 7,
          sittingHours: 6,
          bowelStatus: 'constipation',
          exerciseLevel: 'heavy',
          closedAt: '2026-06-21T20:00:00.000Z',
          updatedAt: '2026-06-21T20:00:00.000Z',
        },
      ],
      settings,
    );

    expect(report.doctorSummaryMarkdown).toContain('Возможные совпадения по дням');
    expect(report.doctorSummaryMarkdown).toContain('Вечерние обзоры');
    expect(report.doctorSummaryMarkdown).not.toContain('причин');
  });

  it('shows review coverage and review context in the doctor summary', () => {
    const report = buildReport(
      '2026-06-21',
      '2026-06-22',
      [],
      [],
      [
        {
          date: '2026-06-21',
          sleepHours: 7,
          sleepStartTime: '23:30',
          sleepEndTime: '07:00',
          stress0to10: 4,
          medicationsNote: 'ибупрофен',
          dayNote: 'долгая поездка',
          closedAt: '2026-06-21T20:00:00.000Z',
          updatedAt: '2026-06-21T20:00:00.000Z',
        },
      ],
      settings,
    );

    expect(report.reviewCoverage.completedDays).toBe(1);
    expect(report.reviewCoverage.missingDates).toEqual(['2026-06-22']);
    expect(report.doctorSummaryMarkdown).toContain('Заполнено: 1 из 2');
    expect(report.doctorSummaryMarkdown).toContain('сон с 23:30 до 07:00');
    expect(report.doctorSummaryMarkdown).toContain('лекарства/БАДы/НПВС: ибупрофен');
    expect(report.doctorSummaryMarkdown).toContain('Без обзора: 22.06');
  });

  it('builds one combined csv with all record types and local time fields', () => {
    const csv = buildDiaryCsv(
      [fluid(localIso(2026, 6, 21, 8), { localDate: '2026-06-21', localTime: '08:00' })],
      [voidEvent(localIso(2026, 6, 21, 9), { localDate: '2026-06-21', localTime: '09:00' })],
      [
        {
          date: '2026-06-21',
          sleepStartTime: '23:00',
          sleepEndTime: '07:00',
          closedAt: '2026-06-21T20:00:00.000Z',
          updatedAt: '2026-06-21T20:00:00.000Z',
        },
      ],
    );

    expect(csv).toContain('recordType,id,date,time,timestamp,timezoneOffsetMinutes');
    expect(csv).toContain('fluid,');
    expect(csv).toContain('void,');
    expect(csv).toContain('dailyReview');
    expect(csv).toContain('23:00,07:00');
  });
});
