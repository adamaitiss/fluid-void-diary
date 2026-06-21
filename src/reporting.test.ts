import { describe, expect, it } from 'vitest';
import { buildReport, getDaySummary, isSymptomVoid } from './reporting';
import { DEFAULT_SETTINGS, FluidEvent, VoidEvent } from './types';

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
    expect(report.doctorSummaryMarkdown).not.toContain('причин');
  });
});
