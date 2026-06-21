import {
  BOWEL_LABELS,
  DailyReview,
  DISCOMFORT_LABELS,
  DRINK_LABELS,
  EXERCISE_LABELS,
  FluidEvent,
  MEDICAL_DISCLAIMER,
  Settings,
  VOLUME_KIND_LABELS,
  VoidEvent,
} from './types';
import {
  enumerateDates,
  formatDateLong,
  formatDateShort,
  getEventLocalDate,
  getEventLocalTime,
  isMinuteInWindow,
  isValidTimeString,
  minutesBetween,
  minutesFromEvent,
} from './dateUtils';

export interface DaySummary {
  date: string;
  fluidMl: number;
  fluidCount: number;
  voidCount: number;
  nightVoidCount: number;
  symptomVoidCount: number;
  hasData: boolean;
  hasReview: boolean;
  averageVoidIntervalMinutes?: number;
  lastFluid?: FluidEvent;
  lastVoid?: VoidEvent;
  flags: string[];
}

export interface ReportSummary {
  startDate: string;
  endDate: string;
  days: DaySummary[];
  daysWithData: number;
  daysWithoutData: number;
  averageVoidsPerDataDay?: number;
  minVoidsPerDataDay?: number;
  maxVoidsPerDataDay?: number;
  totalVoids: number;
  totalNightVoids: number;
  averageVoidIntervalMinutes?: number;
  totalFluidMl: number;
  averageFluidMlPerDataDay?: number;
  averageDrinkVolumeMl?: number;
  measuredUrineCount: number;
  measuredUrineAverageMl?: number;
  unmeasuredUrineCount: number;
  urgency3PlusCount: number;
  incompleteEmptyingCount: number;
  burningCount: number;
  discomfortCount: number;
  streamFlagCount: number;
  triggerDays: Record<string, string[]>;
  reviewCoverage: {
    completedDays: number;
    missingDates: string[];
  };
  reviewContextDays: Record<string, string[]>;
  doctorSummaryMarkdown: string;
}

export function isSymptomVoid(event: VoidEvent): boolean {
  return (
    event.urgency0to5 >= 3 ||
    event.incompleteEmptying ||
    Boolean(event.burning) ||
    Boolean(event.discomfort) ||
    Boolean(event.streamWeak) ||
    Boolean(event.intermittentStream) ||
    Boolean(event.hesitancy)
  );
}

export function isNightVoid(event: VoidEvent, settings: Settings, review?: DailyReview): boolean {
  const hasSleepWindow = Boolean(
    review?.sleepStartTime &&
      review.sleepEndTime &&
      isValidTimeString(review.sleepStartTime) &&
      isValidTimeString(review.sleepEndTime),
  );
  const start = hasSleepWindow && review?.sleepStartTime ? review.sleepStartTime : settings.nightWindowStart;
  const end = hasSleepWindow && review?.sleepEndTime ? review.sleepEndTime : settings.nightWindowEnd;

  return isMinuteInWindow(minutesFromEvent(event), start, end);
}

export function eventsForDate<T extends { timestamp: string }>(events: T[], date: string): T[] {
  return events.filter((event) => getEventLocalDate(event) === date);
}

export function getDaySummary(
  date: string,
  fluids: FluidEvent[],
  voids: VoidEvent[],
  review: DailyReview | undefined,
  settings: Settings,
): DaySummary {
  const dayFluids = eventsForDate(fluids, date).sort(byTimestamp);
  const dayVoids = eventsForDate(voids, date).sort(byTimestamp);
  const intervals = collectIntervals(dayVoids);
  const flags = collectDayFlags(dayFluids, dayVoids, review);

  return {
    date,
    fluidMl: sum(dayFluids.map((event) => event.volumeMl)),
    fluidCount: dayFluids.length,
    voidCount: dayVoids.length,
    nightVoidCount: dayVoids.filter((event) => isNightVoid(event, settings, review)).length,
    symptomVoidCount: dayVoids.filter(isSymptomVoid).length,
    hasData: dayFluids.length > 0 || dayVoids.length > 0 || Boolean(review?.closedAt),
    hasReview: Boolean(review?.closedAt),
    averageVoidIntervalMinutes: average(intervals),
    lastFluid: dayFluids.at(-1),
    lastVoid: dayVoids.at(-1),
    flags,
  };
}

export function buildReport(
  startDate: string,
  endDate: string,
  fluids: FluidEvent[],
  voids: VoidEvent[],
  reviews: DailyReview[],
  settings: Settings,
): ReportSummary {
  const dates = enumerateDates(startDate, endDate);
  const reviewsByDate = new Map(reviews.map((review) => [review.date, review]));
  const periodFluids = fluids.filter((event) => inDateRange(getEventLocalDate(event), startDate, endDate));
  const periodVoids = voids.filter((event) => inDateRange(getEventLocalDate(event), startDate, endDate));
  const daySummaries = dates.map((date) =>
    getDaySummary(date, periodFluids, periodVoids, reviewsByDate.get(date), settings),
  );
  const dataDays = daySummaries.filter((day) => day.hasData);
  const sortedVoids = periodVoids.slice().sort(byTimestamp);
  const intervalMinutes = collectIntervals(sortedVoids);
  const measuredVoids = periodVoids.filter((event) => event.volumeKind === 'measured' && event.volumeMl);
  const unmeasuredUrineCount = periodVoids.length - measuredVoids.length;
  const triggerDays = collectTriggerDays(dates, periodFluids, reviewsByDate);
  const reviewContextDays = collectReviewContextDays(dates, reviewsByDate);

  const summaryWithoutMarkdown: Omit<ReportSummary, 'doctorSummaryMarkdown'> = {
    startDate,
    endDate,
    days: daySummaries,
    daysWithData: dataDays.length,
    daysWithoutData: daySummaries.length - dataDays.length,
    averageVoidsPerDataDay: average(dataDays.map((day) => day.voidCount)),
    minVoidsPerDataDay: dataDays.length ? Math.min(...dataDays.map((day) => day.voidCount)) : undefined,
    maxVoidsPerDataDay: dataDays.length ? Math.max(...dataDays.map((day) => day.voidCount)) : undefined,
    totalVoids: periodVoids.length,
    totalNightVoids: sum(daySummaries.map((day) => day.nightVoidCount)),
    averageVoidIntervalMinutes: average(intervalMinutes),
    totalFluidMl: sum(periodFluids.map((event) => event.volumeMl)),
    averageFluidMlPerDataDay: average(dataDays.map((day) => day.fluidMl)),
    averageDrinkVolumeMl: average(periodFluids.map((event) => event.volumeMl)),
    measuredUrineCount: measuredVoids.length,
    measuredUrineAverageMl: average(measuredVoids.map((event) => event.volumeMl ?? 0)),
    unmeasuredUrineCount,
    urgency3PlusCount: periodVoids.filter((event) => event.urgency0to5 >= 3).length,
    incompleteEmptyingCount: periodVoids.filter((event) => event.incompleteEmptying).length,
    burningCount: periodVoids.filter((event) => event.burning).length,
    discomfortCount: periodVoids.filter((event) => event.discomfort).length,
    streamFlagCount: periodVoids.filter(
      (event) => event.streamWeak || event.intermittentStream || event.hesitancy,
    ).length,
    triggerDays,
    reviewCoverage: {
      completedDays: daySummaries.filter((day) => day.hasReview).length,
      missingDates: daySummaries.filter((day) => !day.hasReview).map((day) => day.date),
    },
    reviewContextDays,
  };

  return {
    ...summaryWithoutMarkdown,
    doctorSummaryMarkdown: buildDoctorSummaryMarkdown(summaryWithoutMarkdown),
  };
}

export function buildDoctorSummaryMarkdown(summary: Omit<ReportSummary, 'doctorSummaryMarkdown'>): string {
  const urineVolumeLine =
    summary.measuredUrineCount > 0
      ? `${summary.measuredUrineCount} точных измерений, среднее ${formatNumber(summary.measuredUrineAverageMl)} мл; без точного объема: ${summary.unmeasuredUrineCount}`
      : `точных измерений нет; без точного объема: ${summary.unmeasuredUrineCount}`;

  const triggerLines = Object.entries(summary.triggerDays)
    .filter(([, flags]) => flags.length > 0)
    .map(([date, flags]) => `- ${formatDateShort(date)}: ${flags.join(', ')}`);
  const reviewContextLines = Object.entries(summary.reviewContextDays)
    .filter(([, details]) => details.length > 0)
    .map(([date, details]) => `- ${formatDateShort(date)}: ${details.join('; ')}`);

  return [
    '# Дневник жидкости и мочеиспусканий',
    '',
    `Период: ${formatDateLong(summary.startDate)} - ${formatDateLong(summary.endDate)}`,
    `Дней с данными: ${summary.daysWithData} из ${summary.days.length}`,
    '',
    '## Итоги',
    `- Мочеиспусканий в сутки: ${formatRange(summary.averageVoidsPerDataDay, summary.minVoidsPerDataDay, summary.maxVoidsPerDataDay)}`,
    `- Ночные мочеиспускания: всего ${summary.totalNightVoids}; по дням ${summary.days
      .map((day) => `${formatDateShort(day.date)}: ${day.nightVoidCount}`)
      .join(', ')}`,
    `- Выпито жидкости: всего ${summary.totalFluidMl} мл; среднее за день с данными ${formatNumber(
      summary.averageFluidMlPerDataDay,
    )} мл`,
    `- Интервалы: ${
      summary.averageVoidIntervalMinutes
        ? `средний интервал ${formatDuration(summary.averageVoidIntervalMinutes)}`
        : 'нет данных для расчета'
    }`,
    `- Измеренные объемы мочи: ${urineVolumeLine}`,
    '',
    '## Симптомы',
    `- Срочность 3+: ${summary.urgency3PlusCount}`,
    `- Неполное опорожнение: ${summary.incompleteEmptyingCount}`,
    `- Жжение/резь: ${summary.burningCount}`,
    `- Боль/дискомфорт: ${summary.discomfortCount}`,
    `- Слабая/прерывистая струя или трудный старт: ${summary.streamFlagCount}`,
    '',
    '## Возможные совпадения по дням',
    triggerLines.length ? triggerLines.join('\n') : '- не отмечены в выбранный период',
    '',
    '## Вечерние обзоры',
    `- Заполнено: ${summary.reviewCoverage.completedDays} из ${summary.days.length}`,
    summary.reviewCoverage.missingDates.length
      ? `- Без обзора: ${summary.reviewCoverage.missingDates.map(formatDateShort).join(', ')}`
      : '- Без обзора: нет',
    '',
    '## Контекст из вечерних обзоров',
    reviewContextLines.length ? reviewContextLines.join('\n') : '- нет заполненного контекста в выбранный период',
    '',
    '## Дни без данных',
    summary.daysWithoutData > 0
      ? summary.days
          .filter((day) => !day.hasData)
          .map((day) => `- ${formatDateShort(day.date)}`)
          .join('\n')
      : '- нет',
    '',
    '## Примечание',
    MEDICAL_DISCLAIMER,
  ].join('\n');
}

export function buildPrintableHtml(summary: ReportSummary): string {
  const body = markdownToSimpleHtml(summary.doctorSummaryMarkdown);
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <title>Дневник жидкости и мочеиспусканий</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #102a2a; line-height: 1.5; margin: 32px; }
    h1 { font-size: 28px; margin-bottom: 16px; }
    h2 { font-size: 18px; margin-top: 24px; }
    li { margin: 4px 0; }
    @media print { body { margin: 18mm; } }
  </style>
</head>
<body>${body}</body>
</html>`;
}

export function buildFluidCsv(events: FluidEvent[]): string {
  return toCsv(
    [
      'id',
      'timestamp',
      'localDate',
      'localTime',
      'timezoneOffsetMinutes',
      'volumeMl',
      'drinkType',
      'hasCaffeine',
      'hasAlcohol',
      'note',
      'createdAt',
      'updatedAt',
    ],
    events
      .slice()
      .sort(byTimestamp)
      .map((event) => [
        event.id,
        event.timestamp,
        getEventLocalDate(event),
        getEventLocalTime(event),
        event.timezoneOffsetMinutes ?? '',
        event.volumeMl,
        event.drinkType,
        event.hasCaffeine,
        event.hasAlcohol,
        event.note ?? '',
        event.createdAt,
        event.updatedAt,
      ]),
  );
}

export function buildVoidCsv(events: VoidEvent[]): string {
  return toCsv(
    [
      'id',
      'timestamp',
      'localDate',
      'localTime',
      'timezoneOffsetMinutes',
      'volumeKind',
      'volumeMl',
      'urgency0to5',
      'incompleteEmptying',
      'burning',
      'discomfort',
      'painScore0to10',
      'discomfortLocations',
      'streamWeak',
      'intermittentStream',
      'hesitancy',
      'note',
      'createdAt',
      'updatedAt',
    ],
    events
      .slice()
      .sort(byTimestamp)
      .map((event) => [
        event.id,
        event.timestamp,
        getEventLocalDate(event),
        getEventLocalTime(event),
        event.timezoneOffsetMinutes ?? '',
        event.volumeKind,
        event.volumeMl ?? '',
        event.urgency0to5,
        event.incompleteEmptying,
        Boolean(event.burning),
        Boolean(event.discomfort),
        event.painScore0to10 ?? '',
        (event.discomfortLocations ?? []).join('|'),
        Boolean(event.streamWeak),
        Boolean(event.intermittentStream),
        Boolean(event.hesitancy),
        event.note ?? '',
        event.createdAt,
        event.updatedAt,
      ]),
  );
}

export function buildReviewsCsv(events: DailyReview[]): string {
  return toCsv(
    [
      'date',
      'sleepHours',
      'sleepStartTime',
      'sleepEndTime',
      'stress0to10',
      'sittingHours',
      'exerciseLevel',
      'bowelStatus',
      'straining',
      'ejaculation',
      'postEjaculationPain',
      'medicationsNote',
      'dayNote',
      'closedAt',
      'updatedAt',
    ],
    events
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((review) => [
        review.date,
        review.sleepHours ?? '',
        review.sleepStartTime ?? '',
        review.sleepEndTime ?? '',
        review.stress0to10 ?? '',
        review.sittingHours ?? '',
        review.exerciseLevel ?? '',
        review.bowelStatus ?? '',
        Boolean(review.straining),
        Boolean(review.ejaculation),
        Boolean(review.postEjaculationPain),
        review.medicationsNote ?? '',
        review.dayNote ?? '',
        review.closedAt ?? '',
        review.updatedAt,
      ]),
  );
}

export function buildDiaryCsv(fluids: FluidEvent[], voids: VoidEvent[], reviews: DailyReview[]): string {
  const headers = [
    'recordType',
    'id',
    'date',
    'time',
    'timestamp',
    'timezoneOffsetMinutes',
    'fluidVolumeMl',
    'drinkType',
    'hasCaffeine',
    'hasAlcohol',
    'voidVolumeKind',
    'voidVolumeMl',
    'urgency0to5',
    'incompleteEmptying',
    'burning',
    'discomfort',
    'painScore0to10',
    'discomfortLocations',
    'streamWeak',
    'intermittentStream',
    'hesitancy',
    'sleepHours',
    'sleepStartTime',
    'sleepEndTime',
    'stress0to10',
    'sittingHours',
    'exerciseLevel',
    'bowelStatus',
    'straining',
    'ejaculation',
    'postEjaculationPain',
    'medicationsNote',
    'note',
    'createdAt',
    'updatedAt',
  ];
  const rows: Array<{ sortKey: string; values: Array<string | number | boolean> }> = [];

  for (const event of fluids) {
    const date = getEventLocalDate(event);
    const time = getEventLocalTime(event);
    rows.push({
      sortKey: `${date}T${time}:00-fluid-${event.id}`,
      values: [
        'fluid',
        event.id,
        date,
        time,
        event.timestamp,
        event.timezoneOffsetMinutes ?? '',
        event.volumeMl,
        event.drinkType,
        event.hasCaffeine,
        event.hasAlcohol,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        event.note ?? '',
        event.createdAt,
        event.updatedAt,
      ],
    });
  }

  for (const event of voids) {
    const date = getEventLocalDate(event);
    const time = getEventLocalTime(event);
    rows.push({
      sortKey: `${date}T${time}:00-void-${event.id}`,
      values: [
        'void',
        event.id,
        date,
        time,
        event.timestamp,
        event.timezoneOffsetMinutes ?? '',
        '',
        '',
        '',
        '',
        event.volumeKind,
        event.volumeMl ?? '',
        event.urgency0to5,
        event.incompleteEmptying,
        Boolean(event.burning),
        Boolean(event.discomfort),
        event.painScore0to10 ?? '',
        (event.discomfortLocations ?? []).join('|'),
        Boolean(event.streamWeak),
        Boolean(event.intermittentStream),
        Boolean(event.hesitancy),
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        event.note ?? '',
        event.createdAt,
        event.updatedAt,
      ],
    });
  }

  for (const review of reviews) {
    rows.push({
      sortKey: `${review.date}T23:59:59-review`,
      values: [
        'dailyReview',
        '',
        review.date,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        review.sleepHours ?? '',
        review.sleepStartTime ?? '',
        review.sleepEndTime ?? '',
        review.stress0to10 ?? '',
        review.sittingHours ?? '',
        review.exerciseLevel ?? '',
        review.bowelStatus ?? '',
        Boolean(review.straining),
        Boolean(review.ejaculation),
        Boolean(review.postEjaculationPain),
        review.medicationsNote ?? '',
        review.dayNote ?? '',
        review.closedAt ?? '',
        review.updatedAt,
      ],
    });
  }

  return toCsv(
    headers,
    rows.sort((left, right) => left.sortKey.localeCompare(right.sortKey)).map((row) => row.values),
  );
}

export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes)) return 'нет данных';
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours === 0) return `${remainder} мин`;
  if (remainder === 0) return `${hours} ч`;
  return `${hours} ч ${remainder} мин`;
}

function collectIntervals(events: Array<{ timestamp: string }>): number[] {
  const sorted = events.slice().sort(byTimestamp);
  const intervals: number[] = [];
  for (let index = 1; index < sorted.length; index += 1) {
    const minutes = minutesBetween(sorted[index].timestamp, sorted[index - 1].timestamp);
    if (minutes > 0) intervals.push(minutes);
  }
  return intervals;
}

function collectDayFlags(fluids: FluidEvent[], voids: VoidEvent[], review?: DailyReview): string[] {
  const flags = new Set<string>();
  if (fluids.some((event) => event.hasCaffeine)) flags.add('кофеин');
  if (fluids.some((event) => event.hasAlcohol)) flags.add('алкоголь');
  if (voids.some((event) => event.urgency0to5 >= 3)) flags.add('срочность 3+');
  if (voids.some((event) => event.burning)) flags.add('жжение');
  if (voids.some((event) => event.discomfort)) flags.add('дискомфорт');
  if (voids.some((event) => event.streamWeak || event.intermittentStream || event.hesitancy)) {
    flags.add('струя/старт');
  }
  if (review?.stress0to10 !== undefined && review.stress0to10 >= 7) flags.add('стресс 7+');
  if (review?.sittingHours !== undefined && review.sittingHours >= 6) flags.add('сидение 6+ ч');
  if (review?.bowelStatus === 'constipation' || review?.straining) flags.add('стул/натуживание');
  if (review?.exerciseLevel === 'heavy') flags.add('тяжелая тренировка');
  if (review?.postEjaculationPain) flags.add('боль после эякуляции');
  return [...flags];
}

function collectTriggerDays(
  dates: string[],
  fluids: FluidEvent[],
  reviewsByDate: Map<string, DailyReview>,
): Record<string, string[]> {
  return Object.fromEntries(
    dates.map((date) => {
      const dayFluids = eventsForDate(fluids, date);
      const review = reviewsByDate.get(date);
      const flags = collectDayFlags(dayFluids, [], review).filter(
        (flag) => !['срочность 3+', 'жжение', 'дискомфорт', 'струя/старт'].includes(flag),
      );
      return [date, flags];
    }),
  );
}

function collectReviewContextDays(dates: string[], reviewsByDate: Map<string, DailyReview>): Record<string, string[]> {
  return Object.fromEntries(
    dates.map((date) => {
      const review = reviewsByDate.get(date);
      return [date, review?.closedAt ? describeReview(review) : []];
    }),
  );
}

function inDateRange(date: string, startDate: string, endDate: string): boolean {
  return date >= startDate && date <= endDate;
}

function byTimestamp<T extends { timestamp: string }>(left: T, right: T): number {
  return left.timestamp.localeCompare(right.timestamp);
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function average(values: number[]): number | undefined {
  const valid = values.filter((value) => Number.isFinite(value));
  if (valid.length === 0) return undefined;
  return Math.round(sum(valid) / valid.length);
}

function formatNumber(value: number | undefined): string {
  if (value === undefined || Number.isNaN(value)) return 'нет данных';
  return String(Math.round(value));
}

function formatRange(averageValue?: number, min?: number, max?: number): string {
  if (averageValue === undefined || min === undefined || max === undefined) return 'нет данных';
  return `среднее ${formatNumber(averageValue)}, минимум ${min}, максимум ${max}`;
}

function toCsv(headers: string[], rows: Array<Array<string | number | boolean>>): string {
  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}

function csvCell(value: string | number | boolean): string {
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function markdownToSimpleHtml(markdown: string): string {
  return markdown
    .split('\n')
    .map((line) => {
      if (line.startsWith('# ')) return `<h1>${escapeHtml(line.slice(2))}</h1>`;
      if (line.startsWith('## ')) return `<h2>${escapeHtml(line.slice(3))}</h2>`;
      if (line.startsWith('- ')) return `<li>${escapeHtml(line.slice(2))}</li>`;
      if (line.trim() === '') return '';
      return `<p>${escapeHtml(line)}</p>`;
    })
    .join('\n')
    .replace(/(<li>.*<\/li>\n?)+/g, (match) => `<ul>${match}</ul>`);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export function describeFluid(event: FluidEvent): string {
  const markers = [event.hasCaffeine ? 'кофеин' : '', event.hasAlcohol ? 'алкоголь' : ''].filter(Boolean);
  return `${event.volumeMl} мл, ${DRINK_LABELS[event.drinkType]}${markers.length ? ` · ${markers.join(', ')}` : ''}`;
}

export function describeVoid(event: VoidEvent): string {
  const volume =
    event.volumeKind === 'measured' && event.volumeMl
      ? `${event.volumeMl} мл`
      : VOLUME_KIND_LABELS[event.volumeKind];
  const flags = [
    event.incompleteEmptying ? 'неполное опорожнение' : '',
    event.burning ? 'жжение' : '',
    event.discomfort ? `дискомфорт${event.painScore0to10 !== undefined ? ` ${event.painScore0to10}/10` : ''}` : '',
    event.streamWeak ? 'слабая струя' : '',
    event.intermittentStream ? 'прерывисто' : '',
    event.hesitancy ? 'трудный старт' : '',
  ].filter(Boolean);

  return `${volume} · срочность ${event.urgency0to5}/5${flags.length ? ` · ${flags.join(', ')}` : ''}`;
}

export function describeReview(review: DailyReview): string[] {
  return [
    review.sleepHours !== undefined ? `сон ${review.sleepHours} ч` : '',
    review.sleepStartTime && review.sleepEndTime ? `сон с ${review.sleepStartTime} до ${review.sleepEndTime}` : '',
    review.stress0to10 !== undefined ? `стресс ${review.stress0to10}/10` : '',
    review.sittingHours !== undefined ? `сидение ${review.sittingHours} ч` : '',
    review.exerciseLevel ? `тренировка: ${EXERCISE_LABELS[review.exerciseLevel]}` : '',
    review.bowelStatus ? `стул: ${BOWEL_LABELS[review.bowelStatus]}` : '',
    review.straining ? 'натуживание' : '',
    review.ejaculation ? 'секс/эякуляция' : '',
    review.postEjaculationPain ? 'боль после эякуляции' : '',
    review.medicationsNote ? `лекарства/БАДы/НПВС: ${review.medicationsNote}` : '',
    review.dayNote ? `заметка дня: ${review.dayNote}` : '',
  ].filter(Boolean);
}

export function describeDiscomfortLocations(event: VoidEvent): string {
  return (event.discomfortLocations ?? []).map((location) => DISCOMFORT_LABELS[location]).join(', ');
}

export function formatEventTime(event: { timestamp: string; localTime?: string }): string {
  return getEventLocalTime(event);
}
