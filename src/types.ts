export type DrinkType = 'water' | 'tea' | 'coffee' | 'juice' | 'soda' | 'alcohol' | 'other';

export type VoidVolumeKind = 'not_measured' | 'small' | 'medium' | 'large' | 'measured';

export type ExerciseLevel = 'none' | 'light' | 'heavy';

export type BowelStatus = 'normal' | 'constipation' | 'diarrhea' | 'none' | 'unknown';

export type DiscomfortLocation = 'perineum' | 'suprapubic' | 'penis' | 'testicles' | 'low_back' | 'other';

export interface FluidEvent {
  id: string;
  timestamp: string;
  localDate?: string;
  localTime?: string;
  timezoneOffsetMinutes?: number;
  volumeMl: number;
  drinkType: DrinkType;
  hasCaffeine: boolean;
  hasAlcohol: boolean;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VoidEvent {
  id: string;
  timestamp: string;
  localDate?: string;
  localTime?: string;
  timezoneOffsetMinutes?: number;
  volumeKind: VoidVolumeKind;
  volumeMl?: number;
  urgency0to5: number;
  incompleteEmptying: boolean;
  burning?: boolean;
  discomfort?: boolean;
  painScore0to10?: number;
  discomfortLocations?: DiscomfortLocation[];
  streamWeak?: boolean;
  intermittentStream?: boolean;
  hesitancy?: boolean;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DailyReview {
  date: string;
  sleepHours?: number;
  sleepStartTime?: string;
  sleepEndTime?: string;
  stress0to10?: number;
  sittingHours?: number;
  exerciseLevel?: ExerciseLevel;
  bowelStatus?: BowelStatus;
  straining?: boolean;
  ejaculation?: boolean;
  postEjaculationPain?: boolean;
  medicationsNote?: string;
  dayNote?: string;
  closedAt?: string;
  updatedAt: string;
}

export interface Settings {
  fluidQuickVolumesMl: number[];
  nightWindowStart: string;
  nightWindowEnd: string;
  defaultReportDays: number;
  schemaVersion: number;
  lastFluidVolumeMl?: number;
}

export interface DiaryData {
  fluids: FluidEvent[];
  voids: VoidEvent[];
  reviews: DailyReview[];
  settings: Settings;
}

export type TimelineEvent =
  | { type: 'fluid'; event: FluidEvent; timestamp: string }
  | { type: 'void'; event: VoidEvent; timestamp: string };

export const DRINK_LABELS: Record<DrinkType, string> = {
  water: 'вода',
  tea: 'чай',
  coffee: 'кофе',
  juice: 'сок/сладкий напиток',
  soda: 'газировка',
  alcohol: 'алкоголь',
  other: 'другое',
};

export const VOLUME_KIND_LABELS: Record<VoidVolumeKind, string> = {
  not_measured: 'не мерил',
  small: 'мало',
  medium: 'средне',
  large: 'много',
  measured: 'точно',
};

export const EXERCISE_LABELS: Record<ExerciseLevel, string> = {
  none: 'нет',
  light: 'легкая',
  heavy: 'тяжелая',
};

export const BOWEL_LABELS: Record<BowelStatus, string> = {
  normal: 'норм',
  constipation: 'запор',
  diarrhea: 'диарея',
  none: 'не было',
  unknown: 'не указано',
};

export const DISCOMFORT_LABELS: Record<DiscomfortLocation, string> = {
  perineum: 'промежность',
  suprapubic: 'над лобком',
  penis: 'пенис',
  testicles: 'яички',
  low_back: 'поясница',
  other: 'другое',
};

export const DEFAULT_SETTINGS: Settings = {
  fluidQuickVolumesMl: [100, 200, 300, 500],
  nightWindowStart: '00:00',
  nightWindowEnd: '06:00',
  defaultReportDays: 7,
  schemaVersion: 1,
};

export const MEDICAL_DISCLAIMER =
  'Данные являются дневником наблюдений. Приложение не ставит диагноз, не оценивает риск заболевания и не назначает лечение. Интерпретацию симптомов и плана обследования должен выполнять врач.';
