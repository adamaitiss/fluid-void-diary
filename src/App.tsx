import { FormEvent, ReactNode, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Droplets,
  Edit3,
  FileText,
  Moon,
  Plus,
  Settings as SettingsIcon,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import {
  addDays,
  captureDateTimeLocal,
  eventDateTimeLocalValue,
  formatDateLong,
  formatDateShort,
  getEventLocalDate,
  isValidTimeString,
  startDateForPreset,
  todayDate,
} from './dateUtils';
import {
  buildDiaryCsv,
  buildPrintableHtml,
  buildReport,
  describeDiscomfortLocations,
  describeFluid,
  describeVoid,
  formatEventTime,
  formatDuration,
  getDaySummary,
  isSymptomVoid,
} from './reporting';
import {
  clearAllDiaryData,
  deleteFluidEvent,
  deleteVoidEvent,
  loadDailyReviews,
  loadFluidEvents,
  loadSettings,
  loadVoidEvents,
  saveDailyReview,
  saveFluidEvent,
  saveSettings,
  saveVoidEvent,
} from './storage';
import {
  BOWEL_LABELS,
  BowelStatus,
  DailyReview,
  DISCOMFORT_LABELS,
  DiscomfortLocation,
  DrinkType,
  DRINK_LABELS,
  ExerciseLevel,
  EXERCISE_LABELS,
  FluidEvent,
  MEDICAL_DISCLAIMER,
  Settings,
  VoidEvent,
  VoidVolumeKind,
  VOLUME_KIND_LABELS,
} from './types';

type Tab = 'today' | 'week' | 'settings';
type PeriodMode = '7' | '14' | 'custom';
type SheetState =
  | { kind: 'fluid'; event?: FluidEvent }
  | { kind: 'void'; event?: VoidEvent }
  | { kind: 'review'; review?: DailyReview }
  | undefined;

const drinkTypes = Object.keys(DRINK_LABELS) as DrinkType[];
const volumeKinds = Object.keys(VOLUME_KIND_LABELS) as VoidVolumeKind[];
const estimatedVolumeKinds = volumeKinds.filter((kind) => kind !== 'measured');
const exerciseLevels = Object.keys(EXERCISE_LABELS) as ExerciseLevel[];
const bowelStatuses = Object.keys(BOWEL_LABELS) as BowelStatus[];
const discomfortLocations = Object.keys(DISCOMFORT_LABELS) as DiscomfortLocation[];

function App() {
  const [tab, setTab] = useState<Tab>('today');
  const [selectedDate, setSelectedDate] = useState(todayDate());
  const [fluids, setFluids] = useState<FluidEvent[]>([]);
  const [voids, setVoids] = useState<VoidEvent[]>([]);
  const [reviews, setReviews] = useState<DailyReview[]>([]);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [sheet, setSheet] = useState<SheetState>();
  const [status, setStatus] = useState<string>();
  const [error, setError] = useState<string>();
  const [isLoading, setIsLoading] = useState(true);
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [periodMode, setPeriodMode] = useState<PeriodMode>('7');
  const [customStart, setCustomStart] = useState(startDateForPreset(7));
  const [customEnd, setCustomEnd] = useState(todayDate());

  useEffect(() => {
    let isMounted = true;
    Promise.all([loadFluidEvents(), loadVoidEvents(), loadDailyReviews()])
      .then(([loadedFluids, loadedVoids, loadedReviews]) => {
        if (!isMounted) return;
        setFluids(loadedFluids);
        setVoids(loadedVoids);
        setReviews(loadedReviews);
      })
      .catch(() => {
        setStorageUnavailable(true);
        setError('Локальное хранилище недоступно');
      })
      .finally(() => isMounted && setIsLoading(false));
    return () => {
      isMounted = false;
    };
  }, []);

  const selectedReview = reviews.find((review) => review.date === selectedDate);
  const daySummary = useMemo(
    () => getDaySummary(selectedDate, fluids, voids, selectedReview, settings),
    [selectedDate, fluids, voids, selectedReview, settings],
  );

  const period = useMemo(() => {
    if (periodMode === 'custom') return { start: customStart, end: customEnd };
    const days = Number(periodMode);
    const end = todayDate();
    return { start: startDateForPreset(days, end), end };
  }, [periodMode, customStart, customEnd]);

  const report = useMemo(
    () => buildReport(period.start, period.end, fluids, voids, reviews, settings),
    [period.start, period.end, fluids, voids, reviews, settings],
  );
  const periodValid = period.start <= period.end;

  function calmStatus(message: string) {
    setError(undefined);
    setStatus(message);
    window.setTimeout(() => setStatus(undefined), 2200);
  }

  function calmError(message: string) {
    setStatus(undefined);
    setError(message);
    window.setTimeout(() => setError(undefined), 3200);
  }

  async function handleSaveFluid(input: FluidFormValue) {
    const now = new Date().toISOString();
    const event: FluidEvent = {
      id: sheet?.kind === 'fluid' && sheet.event ? sheet.event.id : createId(),
      timestamp: input.timestamp,
      localDate: input.localDate,
      localTime: input.localTime,
      timezoneOffsetMinutes: input.timezoneOffsetMinutes,
      volumeMl: input.volumeMl,
      drinkType: input.drinkType,
      hasCaffeine: input.hasCaffeine,
      hasAlcohol: input.hasAlcohol,
      note: input.note.trim() || undefined,
      createdAt: sheet?.kind === 'fluid' && sheet.event ? sheet.event.createdAt : now,
      updatedAt: now,
    };

    try {
      await saveFluidEvent(event);
      const next = replaceById(fluids, event);
      setFluids(next);
      saveSettingsBestEffort({ ...settings, lastFluidVolumeMl: input.volumeMl }, setSettings);
      setSelectedDate(getEventLocalDate(event));
      setSheet(undefined);
      calmStatus('Запись сохранена');
    } catch {
      calmError('Не удалось сохранить локально');
    }
  }

  async function handleSaveVoid(input: VoidFormValue) {
    const now = new Date().toISOString();
    const volumeMl = input.volumeMl && input.volumeMl > 0 ? input.volumeMl : undefined;
    const event: VoidEvent = {
      id: sheet?.kind === 'void' && sheet.event ? sheet.event.id : createId(),
      timestamp: input.timestamp,
      localDate: input.localDate,
      localTime: input.localTime,
      timezoneOffsetMinutes: input.timezoneOffsetMinutes,
      volumeKind: volumeMl ? 'measured' : input.volumeKind === 'measured' ? 'not_measured' : input.volumeKind,
      volumeMl,
      urgency0to5: input.urgency0to5,
      incompleteEmptying: input.incompleteEmptying,
      burning: input.burning || undefined,
      discomfort: input.discomfort || undefined,
      painScore0to10: input.discomfort ? input.painScore0to10 : undefined,
      discomfortLocations: input.discomfort ? input.discomfortLocations : undefined,
      streamWeak: input.streamWeak || undefined,
      intermittentStream: input.intermittentStream || undefined,
      hesitancy: input.hesitancy || undefined,
      note: input.note.trim() || undefined,
      createdAt: sheet?.kind === 'void' && sheet.event ? sheet.event.createdAt : now,
      updatedAt: now,
    };

    try {
      await saveVoidEvent(event);
      setVoids(replaceById(voids, event));
      setSelectedDate(getEventLocalDate(event));
      setSheet(undefined);
      calmStatus('Запись сохранена');
    } catch {
      calmError('Не удалось сохранить локально');
    }
  }

  async function handleSaveReview(input: ReviewFormValue) {
    const now = new Date().toISOString();
    const review: DailyReview = {
      date: input.date,
      sleepHours: input.sleepHours,
      sleepStartTime: input.sleepStartTime,
      sleepEndTime: input.sleepEndTime,
      stress0to10: input.stress0to10,
      sittingHours: input.sittingHours,
      exerciseLevel: input.exerciseLevel,
      bowelStatus: input.bowelStatus,
      straining: input.straining || undefined,
      ejaculation: input.ejaculation || undefined,
      postEjaculationPain: input.ejaculation ? input.postEjaculationPain || undefined : undefined,
      medicationsNote: input.medicationsNote.trim() || undefined,
      dayNote: input.dayNote.trim() || undefined,
      closedAt: sheet?.kind === 'review' && sheet.review?.closedAt ? sheet.review.closedAt : now,
      updatedAt: now,
    };

    try {
      await saveDailyReview(review);
      setReviews(replaceByKey(reviews, review, 'date'));
      setSelectedDate(review.date);
      setSheet(undefined);
      calmStatus('Обзор сохранен');
    } catch {
      calmError('Не удалось сохранить локально');
    }
  }

  async function handleDeleteFluid(event: FluidEvent) {
    if (!window.confirm('Удалить эту запись о жидкости?')) return;
    try {
      await deleteFluidEvent(event.id);
      setFluids(fluids.filter((item) => item.id !== event.id));
      calmStatus('Запись удалена');
    } catch {
      calmError('Не удалось удалить локально');
    }
  }

  async function handleDeleteVoid(event: VoidEvent) {
    if (!window.confirm('Удалить эту запись о мочеиспускании?')) return;
    try {
      await deleteVoidEvent(event.id);
      setVoids(voids.filter((item) => item.id !== event.id));
      calmStatus('Запись удалена');
    } catch {
      calmError('Не удалось удалить локально');
    }
  }

  function handleSaveSettings(next: Settings) {
    try {
      saveSettings(next);
      setSettings(next);
      calmStatus('Настройки сохранены');
    } catch {
      calmError('Не удалось сохранить настройки');
    }
  }

  async function handleClearAll() {
    try {
      await clearAllDiaryData();
      setFluids([]);
      setVoids([]);
      setReviews([]);
      const reset = loadSettings();
      setSettings(reset);
      setShowClearConfirm(false);
      calmStatus('Локальные данные удалены');
    } catch {
      calmError('Не удалось очистить локальные данные');
    }
  }

  function exportDoctorSummary() {
    if (!periodValid) {
      calmError('Проверьте период отчета');
      return;
    }
    if (!confirmExport()) return;
    downloadFile(
      `doctor-summary-${period.start}_to_${period.end}.html`,
      buildPrintableHtml(report),
      'text/html;charset=utf-8',
    );
  }

  async function exportCsv() {
    if (!periodValid) {
      calmError('Проверьте период отчета');
      return;
    }
    if (!confirmExport()) return;
    const inPeriod = <T extends { timestamp: string }>(event: T) => {
      const date = getEventLocalDate(event);
      return date >= period.start && date <= period.end;
    };
    await shareOrDownloadFile(
      `diary-export-${period.start}_to_${period.end}.csv`,
      withUtf8Bom(
        buildDiaryCsv(
          fluids.filter(inPeriod),
          voids.filter(inPeriod),
          reviews.filter((review) => review.date >= period.start && review.date <= period.end),
        ),
      ),
      'text/csv;charset=utf-8',
    );
  }

  const content = (() => {
    if (isLoading) return <LoadingState />;
    if (storageUnavailable) return <StorageUnavailableState onRetry={() => window.location.reload()} />;
    if (tab === 'today') {
      return (
        <TodayView
          date={selectedDate}
          setDate={setSelectedDate}
          summary={daySummary}
          fluids={fluids}
          voids={voids}
          review={selectedReview}
          onAddFluid={() => setSheet({ kind: 'fluid' })}
          onAddVoid={() => setSheet({ kind: 'void' })}
          onReview={() => setSheet({ kind: 'review', review: selectedReview })}
          onEditFluid={(event) => setSheet({ kind: 'fluid', event })}
          onEditVoid={(event) => setSheet({ kind: 'void', event })}
          onDeleteFluid={handleDeleteFluid}
          onDeleteVoid={handleDeleteVoid}
          onGoWeek={() => setTab('week')}
        />
      );
    }
    if (tab === 'week') {
      return (
        <WeekView
          mode={periodMode}
          setMode={setPeriodMode}
          customStart={customStart}
          customEnd={customEnd}
          setCustomStart={setCustomStart}
          setCustomEnd={setCustomEnd}
          report={report}
          periodValid={periodValid}
          onExportSummary={exportDoctorSummary}
          onExportCsv={exportCsv}
        />
      );
    }
    return (
      <SettingsView
        settings={settings}
        canExport={periodValid}
        onSave={handleSaveSettings}
        onExportSummary={exportDoctorSummary}
        onExportCsv={exportCsv}
        onClear={() => setShowClearConfirm(true)}
      />
    );
  })();

  return (
    <div className="app-shell">
      <main className="app-main">{content}</main>

      <BottomNav active={tab} onChange={setTab} />

      {(status || error) && (
        <div className={`toast ${error ? 'toast-error' : ''}`} role="status">
          {error || status}
        </div>
      )}

      {sheet?.kind === 'fluid' && (
        <Sheet title={sheet.event ? 'Изменить жидкость' : 'Добавить жидкость'} onClose={() => setSheet(undefined)}>
          <FluidForm event={sheet.event} settings={settings} onSubmit={handleSaveFluid} />
        </Sheet>
      )}

      {sheet?.kind === 'void' && (
        <Sheet
          title={sheet.event ? 'Изменить мочеиспускание' : 'Добавить мочеиспускание'}
          onClose={() => setSheet(undefined)}
        >
          <VoidForm event={sheet.event} onSubmit={handleSaveVoid} />
        </Sheet>
      )}

      {sheet?.kind === 'review' && (
        <Sheet title="Вечерний обзор" onClose={() => setSheet(undefined)}>
          <ReviewForm date={selectedDate} review={sheet.review} onSubmit={handleSaveReview} />
        </Sheet>
      )}

      {showClearConfirm && (
        <Dialog title="Очистить данные?" onClose={() => setShowClearConfirm(false)}>
          <p>
            Все записи, обзоры и настройки будут удалены с этого устройства. Это действие необратимо.
          </p>
          <div className="dialog-actions">
            <button className="secondary-button" type="button" onClick={() => setShowClearConfirm(false)}>
              Отменить
            </button>
            <button className="danger-button" type="button" onClick={handleClearAll}>
              Удалить данные
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

interface TodayViewProps {
  date: string;
  setDate: (date: string) => void;
  summary: ReturnType<typeof getDaySummary>;
  fluids: FluidEvent[];
  voids: VoidEvent[];
  review?: DailyReview;
  onAddFluid: () => void;
  onAddVoid: () => void;
  onReview: () => void;
  onEditFluid: (event: FluidEvent) => void;
  onEditVoid: (event: VoidEvent) => void;
  onDeleteFluid: (event: FluidEvent) => void;
  onDeleteVoid: (event: VoidEvent) => void;
  onGoWeek: () => void;
}

function TodayView({
  date,
  setDate,
  summary,
  fluids,
  voids,
  review,
  onAddFluid,
  onAddVoid,
  onReview,
  onEditFluid,
  onEditVoid,
  onDeleteFluid,
  onDeleteVoid,
  onGoWeek,
}: TodayViewProps) {
  const timeline = useMemo(
    () =>
      [
        ...fluids
          .filter((event) => getEventLocalDate(event) === date)
          .map((event) => ({ type: 'fluid' as const, event, timestamp: event.timestamp })),
        ...voids
          .filter((event) => getEventLocalDate(event) === date)
          .map((event) => ({ type: 'void' as const, event, timestamp: event.timestamp })),
      ].sort((left, right) => right.timestamp.localeCompare(left.timestamp)),
    [date, fluids, voids],
  );

  return (
    <section className="screen">
      <header className="top-header">
        <div>
          <p className="screen-label">Сегодня</p>
          <h1>{formatDateLong(date)}</h1>
        </div>
        <div className="date-switcher" aria-label="Выбор дня">
          <button className="icon-button" type="button" onClick={() => setDate(addDays(date, -1))} aria-label="Назад">
            <ChevronLeft size={20} />
          </button>
          <input value={date} onChange={(event) => setDate(event.target.value)} type="date" aria-label="Дата" />
          <button className="icon-button" type="button" onClick={() => setDate(addDays(date, 1))} aria-label="Вперед">
            <ChevronRight size={20} />
          </button>
        </div>
      </header>

      <div className="summary-grid">
        <Metric icon={<Waves />} label="Мочеиспусканий" value={summary.voidCount || '0'} />
        <Metric icon={<Moon />} label="Ночью" value={summary.nightVoidCount || '0'} />
        <Metric icon={<Droplets />} label="Выпито" value={`${summary.fluidMl} мл`} />
        <Metric
          icon={<CalendarDays />}
          label="Интервал"
          value={summary.averageVoidIntervalMinutes ? formatDuration(summary.averageVoidIntervalMinutes) : 'нет данных'}
        />
      </div>

      <div className="last-event-row">
        <span>
          Последняя жидкость:{' '}
          <strong>
            {summary.lastFluid ? `${formatEventTime(summary.lastFluid)} · ${summary.lastFluid.volumeMl} мл` : 'нет'}
          </strong>
        </span>
        <span>
          Последнее мочеиспускание:{' '}
          <strong>{summary.lastVoid ? `${formatEventTime(summary.lastVoid)} · ${describeVoid(summary.lastVoid)}` : 'нет'}</strong>
        </span>
      </div>

      <div className="quick-actions" aria-label="Быстрые действия">
        <button className="primary-action fluid" type="button" onClick={onAddFluid}>
          <Droplets size={22} />
          <span>Выпил</span>
        </button>
        <button className="primary-action void" type="button" onClick={onAddVoid}>
          <Waves size={22} />
          <span>Помочился</span>
        </button>
      </div>

      <div className="review-strip">
        <div>
          <strong>Вечерний обзор</strong>
          <span>{review?.closedAt ? 'заполнен' : 'можно заполнить позже'}</span>
        </div>
        <button className="small-button" type="button" onClick={onReview}>
          {review?.closedAt ? 'Изменить' : 'Заполнить'}
        </button>
      </div>

      <section className="section-block">
        <div className="section-title-row">
          <h2>Таймлайн</h2>
          <button className="text-button" type="button" onClick={onGoWeek}>
            Отчет за неделю
          </button>
        </div>

        {timeline.length === 0 ? (
          <EmptyState
            title="Пока нет записей"
            text="Добавьте жидкость или мочеиспускание. Пропущенные записи можно спокойно внести позже."
          />
        ) : (
          <div className="timeline">
            {timeline.map((item) =>
              item.type === 'fluid' ? (
                <TimelineRow
                  key={`fluid-${item.event.id}`}
                  icon={<Droplets />}
                  time={formatEventTime(item.event)}
                  title="Жидкость"
                  detail={describeFluid(item.event)}
                  note={item.event.note}
                  onEdit={() => onEditFluid(item.event)}
                  onDelete={() => onDeleteFluid(item.event)}
                />
              ) : (
                <TimelineRow
                  key={`void-${item.event.id}`}
                  icon={<Waves />}
                  time={formatEventTime(item.event)}
                  title="Мочеиспускание"
                  detail={describeVoid(item.event)}
                  note={[describeDiscomfortLocations(item.event), item.event.note].filter(Boolean).join(' · ')}
                  highlighted={isSymptomVoid(item.event)}
                  onEdit={() => onEditVoid(item.event)}
                  onDelete={() => onDeleteVoid(item.event)}
                />
              ),
            )}
          </div>
        )}
      </section>
    </section>
  );
}

interface WeekViewProps {
  mode: PeriodMode;
  setMode: (mode: PeriodMode) => void;
  customStart: string;
  customEnd: string;
  setCustomStart: (date: string) => void;
  setCustomEnd: (date: string) => void;
  report: ReturnType<typeof buildReport>;
  periodValid: boolean;
  onExportSummary: () => void;
  onExportCsv: () => void;
}

function WeekView({
  mode,
  setMode,
  customStart,
  customEnd,
  setCustomStart,
  setCustomEnd,
  report,
  periodValid,
  onExportSummary,
  onExportCsv,
}: WeekViewProps) {
  const maxVoids = Math.max(1, ...report.days.map((day) => day.voidCount));
  const invalidCustom = mode === 'custom' && !periodValid;

  return (
    <section className="screen">
      <header className="top-header">
        <div>
          <p className="screen-label">Неделя</p>
          <h1>Врачебная сводка</h1>
        </div>
      </header>

      <div className="period-panel">
        <div className="segmented">
          <button className={mode === '7' ? 'selected' : ''} type="button" onClick={() => setMode('7')}>
            7 дней
          </button>
          <button className={mode === '14' ? 'selected' : ''} type="button" onClick={() => setMode('14')}>
            14 дней
          </button>
          <button className={mode === 'custom' ? 'selected' : ''} type="button" onClick={() => setMode('custom')}>
            Период
          </button>
        </div>
        {mode === 'custom' && (
          <div className="date-range">
            <label>
              С
              <input type="date" value={customStart} onChange={(event) => setCustomStart(event.target.value)} />
            </label>
            <label>
              По
              <input type="date" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} />
            </label>
          </div>
        )}
        {invalidCustom && <p className="field-error">Выберите период, где начало не позже конца</p>}
      </div>

      {report.daysWithData === 0 ? (
        <EmptyState
          title="Нет данных за период"
          text="Дни без записей показаны отдельно. Добавьте события или выберите другой период."
        />
      ) : (
        <>
          <div className="summary-grid">
            <Metric icon={<CalendarDays />} label="Дней с данными" value={`${report.daysWithData}/${report.days.length}`} />
            <Metric icon={<Waves />} label="В среднем" value={report.averageVoidsPerDataDay ?? 'нет'} />
            <Metric icon={<Moon />} label="Ночью всего" value={report.totalNightVoids} />
            <Metric icon={<Droplets />} label="Жидкость" value={`${report.totalFluidMl} мл`} />
          </div>

          <section className="section-block">
            <h2>Частота по дням</h2>
            <div className="bar-chart" aria-label="Мочеиспускания по дням">
              {report.days.map((day) => (
                <div className="bar-day" key={day.date}>
                  <span className="bar-value">{day.voidCount}</span>
                  <div
                    className={`bar ${day.hasData ? '' : 'empty'}`}
                    style={{ height: `${Math.max(8, (day.voidCount / maxVoids) * 88)}px` }}
                  />
                  <span>{formatDateShort(day.date)}</span>
                </div>
              ))}
            </div>
            <div className="night-row">
              {report.days.map((day) => (
                <span key={day.date} title={`${formatDateShort(day.date)}: ${day.nightVoidCount}`}>
                  {day.nightVoidCount}
                </span>
              ))}
            </div>
            <p className="subtle">Отдельная строка показывает ночные мочеиспускания по настроенному окну.</p>
          </section>

          <section className="section-block">
            <h2>Симптомы и объемы</h2>
            <div className="fact-list">
              <Fact label="Срочность 3+" value={report.urgency3PlusCount} />
              <Fact label="Неполное опорожнение" value={report.incompleteEmptyingCount} />
              <Fact label="Жжение/резь" value={report.burningCount} />
              <Fact label="Боль/дискомфорт" value={report.discomfortCount} />
              <Fact label="Точные объемы мочи" value={report.measuredUrineCount} />
              <Fact label="Без точного объема" value={report.unmeasuredUrineCount} />
            </div>
          </section>

          <section className="section-block">
            <h2>Возможные совпадения по дням</h2>
            <div className="day-list">
              {report.days.map((day) => {
                const flags = report.triggerDays[day.date] ?? [];
                return (
                  <div className="day-row" key={day.date}>
                    <div>
                      <strong>{formatDateShort(day.date)}</strong>
                      <span>
                        {day.hasData ? `${day.voidCount} моч., ${day.fluidMl} мл` : 'нет данных'} ·{' '}
                        {day.hasReview ? 'обзор заполнен' : 'без обзора'}
                      </span>
                    </div>
                    <div className="flag-wrap">
                      {flags.length ? flags.map((flag) => <span key={flag}>{flag}</span>) : <em>без факторов</em>}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}

      <section className="section-block">
        <div className="section-title-row">
          <h2>Врачебная сводка</h2>
          <div className="inline-actions">
            <button className="small-button" type="button" onClick={onExportSummary} disabled={invalidCustom}>
              <FileText size={16} />
              HTML
            </button>
            <button className="small-button" type="button" onClick={onExportCsv} disabled={invalidCustom}>
              <Download size={16} />
              CSV
            </button>
          </div>
        </div>
        <pre className="doctor-summary">{report.doctorSummaryMarkdown}</pre>
      </section>
    </section>
  );
}

interface SettingsViewProps {
  settings: Settings;
  canExport: boolean;
  onSave: (settings: Settings) => void;
  onExportSummary: () => void;
  onExportCsv: () => void;
  onClear: () => void;
}

function SettingsView({ settings, canExport, onSave, onExportSummary, onExportCsv, onClear }: SettingsViewProps) {
  const [quickVolumes, setQuickVolumes] = useState(settings.fluidQuickVolumesMl.join(', '));
  const [nightStart, setNightStart] = useState(settings.nightWindowStart);
  const [nightEnd, setNightEnd] = useState(settings.nightWindowEnd);
  const [error, setError] = useState<string>();

  useEffect(() => {
    setQuickVolumes(settings.fluidQuickVolumesMl.join(', '));
    setNightStart(settings.nightWindowStart);
    setNightEnd(settings.nightWindowEnd);
  }, [settings]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const volumeInputs = quickVolumes
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    const volumes = volumeInputs.map((item) => Number(item.replace(',', '.')));
    if (volumes.length === 0) {
      setError('Введите хотя бы один быстрый объем');
      return;
    }
    if (volumes.some((item) => !Number.isFinite(item) || item < 1)) {
      setError('Быстрые объемы должны быть числами от 1 мл');
      return;
    }
    if (!isValidTimeString(nightStart) || !isValidTimeString(nightEnd)) {
      setError('Проверьте ночное окно');
      return;
    }
    if (nightStart === nightEnd) {
      setError('Ночное окно не должно быть пустым');
      return;
    }
    setError(undefined);
    onSave({
      ...settings,
      fluidQuickVolumesMl: [...new Set(volumes.map((volume) => Math.round(volume)))].slice(0, 6),
      nightWindowStart: nightStart,
      nightWindowEnd: nightEnd,
    });
  }

  return (
    <section className="screen">
      <header className="top-header">
        <div>
          <p className="screen-label">Настройки</p>
          <h1>Локальные данные</h1>
        </div>
      </header>

      <form className="section-block settings-form" onSubmit={submit}>
        <h2>Быстрый ввод</h2>
        <label>
          Быстрые объемы жидкости, мл
          <input value={quickVolumes} onChange={(event) => setQuickVolumes(event.target.value)} inputMode="numeric" />
        </label>
        <div className="date-range">
          <label>
            Ночное окно с
            <input type="time" value={nightStart} onChange={(event) => setNightStart(event.target.value)} />
          </label>
          <label>
            до
            <input type="time" value={nightEnd} onChange={(event) => setNightEnd(event.target.value)} />
          </label>
        </div>
        {error && <p className="field-error">{error}</p>}
        <button className="submit-button" type="submit">
          Сохранить настройки
        </button>
      </form>

      <section className="section-block">
        <h2>Экспорт</h2>
        <p className="subtle">
          Перед экспортом проверьте заметки: они могут содержать личную информацию, если вы сами ее добавили.
        </p>
        <div className="export-actions">
          <button className="secondary-button" type="button" onClick={onExportSummary} disabled={!canExport}>
            <FileText size={18} />
            Сводка HTML
          </button>
          <button className="secondary-button" type="button" onClick={onExportCsv} disabled={!canExport}>
            <Download size={18} />
            CSV
          </button>
        </div>
      </section>

      <section className="section-block">
        <h2>Приватность и ограничения</h2>
        <p>
          Это приложение хранит дневник наблюдений локально на вашем устройстве и не является медицинским сервисом.
        </p>
        <p className="subtle">{MEDICAL_DISCLAIMER}</p>
      </section>

      <section className="section-block danger-zone">
        <h2>Очистка</h2>
        <p className="subtle">Удаление необратимо. Перед очисткой можно экспортировать данные.</p>
        <button className="danger-button" type="button" onClick={onClear}>
          <Trash2 size={18} />
          Очистить все данные
        </button>
      </section>
    </section>
  );
}

type CapturedLocalTimestamp = ReturnType<typeof captureDateTimeLocal>;

type FluidFormValue = CapturedLocalTimestamp &
  Pick<FluidEvent, 'volumeMl' | 'drinkType' | 'hasCaffeine' | 'hasAlcohol'> & {
  note: string;
};

function FluidForm({
  event,
  settings,
  onSubmit,
}: {
  event?: FluidEvent;
  settings: Settings;
  onSubmit: (value: FluidFormValue) => void;
}) {
  const [timestamp, setTimestamp] = useState(
    event ? eventDateTimeLocalValue(event) : eventDateTimeLocalValue({ timestamp: new Date().toISOString() }),
  );
  const [volumeMl, setVolumeMl] = useState(String(event?.volumeMl ?? settings.lastFluidVolumeMl ?? ''));
  const [drinkType, setDrinkType] = useState<DrinkType>(event?.drinkType ?? 'water');
  const [hasCaffeine, setHasCaffeine] = useState(Boolean(event?.hasCaffeine));
  const [hasAlcohol, setHasAlcohol] = useState(Boolean(event?.hasAlcohol));
  const [note, setNote] = useState(event?.note ?? '');
  const [detailsOpen, setDetailsOpen] = useState(Boolean(event?.note || event?.hasCaffeine || event?.hasAlcohol));
  const [error, setError] = useState<string>();

  function chooseDrink(next: DrinkType) {
    setDrinkType(next);
    setHasCaffeine(next === 'coffee' || next === 'tea');
    setHasAlcohol(next === 'alcohol');
  }

  function submit(formEvent: FormEvent) {
    formEvent.preventDefault();
    const volume = Number(volumeMl);
    if (!timestamp) {
      setError('Выберите время');
      return;
    }
    if (!Number.isFinite(volume) || volume < 1) {
      setError('Введите объем');
      return;
    }
    setError(undefined);
    onSubmit({
      ...captureDateTimeLocal(timestamp),
      volumeMl: Math.round(volume),
      drinkType,
      hasCaffeine,
      hasAlcohol,
      note,
    });
  }

  return (
    <form className="entry-form" onSubmit={submit}>
      <label>
        Время
        <input type="datetime-local" value={timestamp} onChange={(event) => setTimestamp(event.target.value)} />
      </label>

      <label>
        Объем, мл
        <input
          inputMode="numeric"
          value={volumeMl}
          onChange={(event) => setVolumeMl(event.target.value)}
          placeholder="например, 300"
        />
      </label>

      <div className="choice-grid volumes" aria-label="Быстрые объемы">
        {settings.fluidQuickVolumesMl.map((volume) => (
          <button key={volume} type="button" onClick={() => setVolumeMl(String(volume))}>
            {volume} мл
          </button>
        ))}
      </div>

      <label>
        Тип напитка
        <select value={drinkType} onChange={(event) => chooseDrink(event.target.value as DrinkType)}>
          {drinkTypes.map((type) => (
            <option key={type} value={type}>
              {DRINK_LABELS[type]}
            </option>
          ))}
        </select>
      </label>

      <Disclosure title="Подробнее" open={detailsOpen} onToggle={setDetailsOpen}>
        <Toggle checked={hasCaffeine} onChange={setHasCaffeine} label="Кофеин" />
        <Toggle checked={hasAlcohol} onChange={setHasAlcohol} label="Алкоголь" />
        <label>
          Заметка
          <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} />
        </label>
      </Disclosure>

      {error && <p className="field-error">{error}</p>}
      <button className="submit-button" type="submit">
        Сохранить
      </button>
    </form>
  );
}

type VoidFormValue = CapturedLocalTimestamp &
  Pick<
  VoidEvent,
  | 'timestamp'
  | 'volumeKind'
  | 'urgency0to5'
  | 'incompleteEmptying'
  | 'burning'
  | 'discomfort'
  | 'painScore0to10'
  | 'discomfortLocations'
  | 'streamWeak'
  | 'intermittentStream'
  | 'hesitancy'
> & {
  volumeMl?: number;
  note: string;
};

function VoidForm({ event, onSubmit }: { event?: VoidEvent; onSubmit: (value: VoidFormValue) => void }) {
  const [timestamp, setTimestamp] = useState(
    event ? eventDateTimeLocalValue(event) : eventDateTimeLocalValue({ timestamp: new Date().toISOString() }),
  );
  const [volumeKind, setVolumeKind] = useState<VoidVolumeKind>(event?.volumeKind ?? 'not_measured');
  const [volumeMl, setVolumeMl] = useState(event?.volumeMl ? String(event.volumeMl) : '');
  const [urgency, setUrgency] = useState(event?.urgency0to5 ?? 0);
  const [incomplete, setIncomplete] = useState(Boolean(event?.incompleteEmptying));
  const [burning, setBurning] = useState(Boolean(event?.burning));
  const [discomfort, setDiscomfort] = useState(Boolean(event?.discomfort));
  const [pain, setPain] = useState(event?.painScore0to10 ?? 0);
  const [locations, setLocations] = useState<DiscomfortLocation[]>(event?.discomfortLocations ?? []);
  const [streamWeak, setStreamWeak] = useState(Boolean(event?.streamWeak));
  const [intermittentStream, setIntermittentStream] = useState(Boolean(event?.intermittentStream));
  const [hesitancy, setHesitancy] = useState(Boolean(event?.hesitancy));
  const [note, setNote] = useState(event?.note ?? '');
  const [detailsOpen, setDetailsOpen] = useState(
    Boolean(event?.burning || event?.discomfort || event?.streamWeak || event?.intermittentStream || event?.hesitancy || event?.note),
  );
  const [error, setError] = useState<string>();

  function submit(formEvent: FormEvent) {
    formEvent.preventDefault();
    const exactVolume = volumeMl.trim() ? Number(volumeMl) : undefined;
    if (!timestamp) {
      setError('Выберите время');
      return;
    }
    if (exactVolume !== undefined && (!Number.isFinite(exactVolume) || exactVolume < 1)) {
      setError('Введите объем больше 0 мл');
      return;
    }
    if (urgency < 0 || urgency > 5) {
      setError('Выберите срочность 0-5');
      return;
    }
    if (discomfort && (pain < 0 || pain > 10)) {
      setError('Выберите силу боли 0-10');
      return;
    }
    setError(undefined);
    onSubmit({
      ...captureDateTimeLocal(timestamp),
      volumeKind,
      volumeMl: exactVolume ? Math.round(exactVolume) : undefined,
      urgency0to5: urgency,
      incompleteEmptying: incomplete,
      burning,
      discomfort,
      painScore0to10: discomfort ? pain : undefined,
      discomfortLocations: discomfort ? locations : [],
      streamWeak,
      intermittentStream,
      hesitancy,
      note,
    });
  }

  function toggleLocation(location: DiscomfortLocation) {
    setLocations((current) =>
      current.includes(location) ? current.filter((item) => item !== location) : [...current, location],
    );
  }

  return (
    <form className="entry-form" onSubmit={submit}>
      <label>
        Время
        <input type="datetime-local" value={timestamp} onChange={(event) => setTimestamp(event.target.value)} />
      </label>

      <div>
        <span className="field-label">Объем</span>
        <div className="choice-grid volume-kind">
          {estimatedVolumeKinds.map((kind) => (
            <button
              className={volumeKind === kind ? 'selected' : ''}
              key={kind}
              type="button"
              onClick={() => setVolumeKind(kind)}
            >
              {VOLUME_KIND_LABELS[kind]}
            </button>
          ))}
        </div>
      </div>

      <label>
        Точный объем, мл
        <input inputMode="numeric" value={volumeMl} onChange={(event) => setVolumeMl(event.target.value)} />
      </label>

      <div>
        <span className="field-label">Срочность позыва</span>
        <div className="choice-grid urgency-grid" aria-label="Срочность позыва">
          {[0, 1, 2, 3, 4, 5].map((value) => (
            <button
              className={urgency === value ? 'selected' : ''}
              key={value}
              type="button"
              onClick={() => setUrgency(value)}
              aria-label={`Срочность ${value}`}
            >
              {value}
            </button>
          ))}
        </div>
        <div className="range-labels">
          <span>спокойно</span>
          <span>трудно отложить</span>
        </div>
      </div>

      <div>
        <span className="field-label">Неполное опорожнение</span>
        <div className="segmented two">
          <button className={!incomplete ? 'selected' : ''} type="button" onClick={() => setIncomplete(false)}>
            Нет
          </button>
          <button className={incomplete ? 'selected' : ''} type="button" onClick={() => setIncomplete(true)}>
            Да
          </button>
        </div>
      </div>

      <Disclosure title="Подробнее" open={detailsOpen} onToggle={setDetailsOpen}>
        <Toggle checked={burning} onChange={setBurning} label="Жжение/резь" />
        <Toggle checked={discomfort} onChange={setDiscomfort} label="Боль/дискомфорт" />
        {discomfort && (
          <>
            <div>
              <span className="field-label">Сила боли: {pain}/10</span>
              <input
                className="range-input"
                type="range"
                min="0"
                max="10"
                step="1"
                value={pain}
                onChange={(event) => setPain(Number(event.target.value))}
              />
            </div>
            <div>
              <span className="field-label">Где дискомфорт</span>
              <div className="choice-grid locations">
                {discomfortLocations.map((location) => (
                  <button
                    className={locations.includes(location) ? 'selected' : ''}
                    type="button"
                    key={location}
                    onClick={() => toggleLocation(location)}
                  >
                    {DISCOMFORT_LABELS[location]}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        <Toggle checked={streamWeak} onChange={setStreamWeak} label="Слабая струя" />
        <Toggle checked={intermittentStream} onChange={setIntermittentStream} label="Прерывистая струя" />
        <Toggle checked={hesitancy} onChange={setHesitancy} label="Трудно начать" />
        <label>
          Заметка
          <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} />
        </label>
      </Disclosure>

      {error && <p className="field-error">{error}</p>}
      <button className="submit-button" type="submit">
        Сохранить
      </button>
    </form>
  );
}

type ReviewFormValue = Omit<DailyReview, 'closedAt' | 'updatedAt'> & {
  medicationsNote: string;
  dayNote: string;
};

function ReviewForm({
  date,
  review,
  onSubmit,
}: {
  date: string;
  review?: DailyReview;
  onSubmit: (value: ReviewFormValue) => void;
}) {
  const [reviewDate, setReviewDate] = useState(review?.date ?? date);
  const [sleepHours, setSleepHours] = useState(valueToInput(review?.sleepHours));
  const [sleepStartTime, setSleepStartTime] = useState(review?.sleepStartTime ?? '');
  const [sleepEndTime, setSleepEndTime] = useState(review?.sleepEndTime ?? '');
  const [stress, setStress] = useState(valueToInput(review?.stress0to10));
  const [sittingHours, setSittingHours] = useState(valueToInput(review?.sittingHours));
  const [exerciseLevel, setExerciseLevel] = useState<ExerciseLevel | undefined>(review?.exerciseLevel);
  const [bowelStatus, setBowelStatus] = useState<BowelStatus | undefined>(review?.bowelStatus);
  const [straining, setStraining] = useState(Boolean(review?.straining));
  const [ejaculation, setEjaculation] = useState(Boolean(review?.ejaculation));
  const [postEjaculationPain, setPostEjaculationPain] = useState(Boolean(review?.postEjaculationPain));
  const [medicationsNote, setMedicationsNote] = useState(review?.medicationsNote ?? '');
  const [dayNote, setDayNote] = useState(review?.dayNote ?? '');
  const [error, setError] = useState<string>();

  function submit(formEvent: FormEvent) {
    formEvent.preventDefault();
    const parsedSleep = parseOptionalDecimal(sleepHours);
    const parsedStress = parseOptionalInteger(stress);
    const parsedSitting = parseOptionalDecimal(sittingHours);
    const normalizedSleepStart = sleepStartTime.trim() || undefined;
    const normalizedSleepEnd = sleepEndTime.trim() || undefined;

    if (!reviewDate) {
      setError('Выберите день');
      return;
    }
    if (parsedSleep.invalid) {
      setError('Проверьте часы сна');
      return;
    }
    if (parsedSleep.value !== undefined && (parsedSleep.value < 0 || parsedSleep.value > 24)) {
      setError('Проверьте часы сна');
      return;
    }
    if (Boolean(normalizedSleepStart) !== Boolean(normalizedSleepEnd)) {
      setError('Укажите оба времени сна');
      return;
    }
    if (
      (normalizedSleepStart && !isValidTimeString(normalizedSleepStart)) ||
      (normalizedSleepEnd && !isValidTimeString(normalizedSleepEnd))
    ) {
      setError('Проверьте время сна');
      return;
    }
    if (normalizedSleepStart && normalizedSleepStart === normalizedSleepEnd) {
      setError('Время сна не должно быть пустым');
      return;
    }
    if (parsedStress.invalid) {
      setError('Стресс должен быть целым числом 0-10');
      return;
    }
    if (parsedStress.value !== undefined && (parsedStress.value < 0 || parsedStress.value > 10)) {
      setError('Стресс должен быть 0-10');
      return;
    }
    if (parsedSitting.invalid) {
      setError('Проверьте часы сидения');
      return;
    }
    if (parsedSitting.value !== undefined && parsedSitting.value < 0) {
      setError('Проверьте часы сидения');
      return;
    }
    setError(undefined);
    onSubmit({
      date: reviewDate,
      sleepHours: parsedSleep.value,
      sleepStartTime: normalizedSleepStart,
      sleepEndTime: normalizedSleepEnd,
      stress0to10: parsedStress.value,
      sittingHours: parsedSitting.value,
      exerciseLevel,
      bowelStatus,
      straining,
      ejaculation,
      postEjaculationPain: ejaculation ? postEjaculationPain : undefined,
      medicationsNote,
      dayNote,
    });
  }

  return (
    <form className="entry-form" onSubmit={submit}>
      <label>
        День
        <input type="date" value={reviewDate} onChange={(event) => setReviewDate(event.target.value)} />
      </label>
      <div className="form-pair">
        <label>
          Сон, часов
          <input inputMode="decimal" value={sleepHours} onChange={(event) => setSleepHours(event.target.value)} />
        </label>
        <label>
          Стресс 0-10
          <input inputMode="numeric" value={stress} onChange={(event) => setStress(event.target.value)} />
        </label>
      </div>
      <div className="form-pair">
        <label>
          Сон с
          <input type="time" value={sleepStartTime} onChange={(event) => setSleepStartTime(event.target.value)} />
        </label>
        <label>
          Сон до
          <input type="time" value={sleepEndTime} onChange={(event) => setSleepEndTime(event.target.value)} />
        </label>
      </div>
      <label>
        Долгое сидение, часов
        <input inputMode="decimal" value={sittingHours} onChange={(event) => setSittingHours(event.target.value)} />
      </label>

      <div>
        <span className="field-label">Тренировка</span>
        <div className="choice-grid">
          {exerciseLevels.map((level) => (
            <button
              className={exerciseLevel === level ? 'selected' : ''}
              type="button"
              key={level}
              onClick={() => setExerciseLevel(exerciseLevel === level ? undefined : level)}
            >
              {EXERCISE_LABELS[level]}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="field-label">Стул</span>
        <div className="choice-grid">
          {bowelStatuses.map((status) => (
            <button
              className={bowelStatus === status ? 'selected' : ''}
              type="button"
              key={status}
              onClick={() => setBowelStatus(bowelStatus === status ? undefined : status)}
            >
              {BOWEL_LABELS[status]}
            </button>
          ))}
        </div>
      </div>

      <Toggle checked={straining} onChange={setStraining} label="Натуживание" />
      <Toggle checked={ejaculation} onChange={setEjaculation} label="Секс/эякуляция" />
      {ejaculation && (
        <Toggle checked={postEjaculationPain} onChange={setPostEjaculationPain} label="Боль после эякуляции" />
      )}

      <label>
        Лекарства/БАДы/НПВС
        <textarea value={medicationsNote} onChange={(event) => setMedicationsNote(event.target.value)} rows={2} />
      </label>
      <label>
        Заметка дня
        <textarea value={dayNote} onChange={(event) => setDayNote(event.target.value)} rows={3} />
      </label>

      {error && <p className="field-error">{error}</p>}
      <button className="submit-button" type="submit">
        Сохранить обзор
      </button>
    </form>
  );
}

function BottomNav({ active, onChange }: { active: Tab; onChange: (tab: Tab) => void }) {
  const items: Array<{ id: Tab; label: string; icon: ReactNode }> = [
    { id: 'today', label: 'Сегодня', icon: <ClipboardList size={20} /> },
    { id: 'week', label: 'Неделя', icon: <CalendarDays size={20} /> },
    { id: 'settings', label: 'Настройки', icon: <SettingsIcon size={20} /> },
  ];

  return (
    <nav className="bottom-nav" aria-label="Основная навигация">
      {items.map((item) => (
        <button
          className={active === item.id ? 'active' : ''}
          key={item.id}
          type="button"
          onClick={() => onChange(item.id)}
          aria-current={active === item.id ? 'page' : undefined}
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}

function Metric({ icon, label, value }: { icon: ReactNode; label: string; value: ReactNode }) {
  return (
    <div className="metric">
      <span className="metric-icon">{icon}</span>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function TimelineRow({
  icon,
  time,
  title,
  detail,
  note,
  highlighted,
  onEdit,
  onDelete,
}: {
  icon: ReactNode;
  time: string;
  title: string;
  detail: string;
  note?: string;
  highlighted?: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <article className={`timeline-row ${highlighted ? 'highlighted' : ''}`}>
      <div className="timeline-icon">{icon}</div>
      <div className="timeline-content">
        <div className="timeline-head">
          <span>{time}</span>
          <strong>{title}</strong>
        </div>
        <p>{detail}</p>
        {note && <em>{note}</em>}
      </div>
      <div className="row-actions">
        <button className="icon-button" type="button" onClick={onEdit} aria-label="Редактировать">
          <Edit3 size={17} />
        </button>
        <button className="icon-button" type="button" onClick={onDelete} aria-label="Удалить">
          <Trash2 size={17} />
        </button>
      </div>
    </article>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="fact">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty-state">
      <Plus size={22} />
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  );
}

function LoadingState() {
  return (
    <section className="screen">
      <div className="empty-state">
        <Droplets size={24} />
        <strong>Загружаем дневник</strong>
        <p>Данные остаются на устройстве.</p>
      </div>
    </section>
  );
}

function StorageUnavailableState({ onRetry }: { onRetry: () => void }) {
  return (
    <section className="screen">
      <div className="empty-state">
        <Trash2 size={24} />
        <strong>Локальное хранилище недоступно</strong>
        <p>Проверьте режим приватного просмотра, место на устройстве или разрешения сайта.</p>
        <button className="small-button" type="button" onClick={onRetry}>
          Повторить
        </button>
      </div>
    </section>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet">
        <div className="sheet-header">
          <h2>{title}</h2>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Закрыть">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="dialog">
        <div className="sheet-header">
          <h2>{title}</h2>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Закрыть">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Disclosure({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: (value: boolean) => void;
  children: ReactNode;
}) {
  return (
    <section className="disclosure">
      <button type="button" onClick={() => onToggle(!open)} aria-expanded={open}>
        <span>{title}</span>
        <ChevronRight className={open ? 'rotated' : ''} size={18} />
      </button>
      {open && <div className="disclosure-body">{children}</div>}
    </section>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <button
      className={`toggle ${checked ? 'checked' : ''}`}
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
    >
      <span>{label}</span>
      <span className="toggle-control">{checked && <Check size={15} />}</span>
    </button>
  );
}

function confirmExport(): boolean {
  return window.confirm('Экспорт может содержать ваши заметки. Проверьте, нет ли в них личной информации.');
}

async function shareOrDownloadFile(filename: string, content: string, type: string): Promise<void> {
  const blob = new Blob([content], { type });

  if ('File' in window && navigator.canShare && navigator.share) {
    const file = new File([blob], filename, { type });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
  }

  downloadBlob(filename, blob);
}

function downloadFile(filename: string, content: string, type: string) {
  downloadBlob(filename, new Blob([content], { type }));
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function withUtf8Bom(content: string): string {
  return `\uFEFF${content}`;
}

function saveSettingsBestEffort(nextSettings: Settings, setSettings: (settings: Settings) => void) {
  setSettings(nextSettings);
  try {
    saveSettings(nextSettings);
  } catch {
    // The primary diary entry was already saved; a failed shortcut preference should not invite duplicate retries.
  }
}

function replaceById<T extends { id: string }>(items: T[], item: T): T[] {
  return items.some((current) => current.id === item.id)
    ? items.map((current) => (current.id === item.id ? item : current))
    : [...items, item];
}

function replaceByKey<T, K extends keyof T>(items: T[], item: T, key: K): T[] {
  return items.some((current) => current[key] === item[key])
    ? items.map((current) => (current[key] === item[key] ? item : current))
    : [...items, item];
}

function createId(): string {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function parseOptionalDecimal(value: string): { value?: number; invalid: boolean } {
  const trimmed = value.trim();
  if (!trimmed) return { invalid: false };
  const parsed = Number(trimmed.replace(',', '.'));
  return Number.isFinite(parsed) ? { value: parsed, invalid: false } : { invalid: true };
}

function parseOptionalInteger(value: string): { value?: number; invalid: boolean } {
  const parsed = parseOptionalDecimal(value);
  if (parsed.invalid || parsed.value === undefined) return parsed;
  return Number.isInteger(parsed.value) ? parsed : { invalid: true };
}

function valueToInput(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

export default App;
