const RU_DATE = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const RU_SHORT = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
});

const RU_TIME = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
});

export function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function toLocalDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function todayDate(): string {
  return toLocalDate(new Date());
}

export function addDays(dateIso: string, amount: number): string {
  const date = new Date(`${dateIso}T12:00:00`);
  date.setDate(date.getDate() + amount);
  return toLocalDate(date);
}

export function enumerateDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  for (let date = startDate; date <= endDate; date = addDays(date, 1)) {
    dates.push(date);
  }
  return dates;
}

export function formatDateLong(dateIso: string): string {
  return RU_DATE.format(new Date(`${dateIso}T12:00:00`));
}

export function formatDateShort(dateIso: string): string {
  return RU_SHORT.format(new Date(`${dateIso}T12:00:00`));
}

export function formatTime(iso: string): string {
  return RU_TIME.format(new Date(iso));
}

export function dateTimeLocalValue(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}`;
}

export function dateTimeLocalToIso(localValue: string): string {
  return new Date(localValue).toISOString();
}

export function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export function minutesFromTimestamp(iso: string): number {
  const date = new Date(iso);
  return date.getHours() * 60 + date.getMinutes();
}

export function isMinuteInWindow(minute: number, start: string, end: string): boolean {
  const startMinute = timeToMinutes(start);
  const endMinute = timeToMinutes(end);

  if (startMinute === endMinute) return false;
  if (startMinute < endMinute) return minute >= startMinute && minute < endMinute;
  return minute >= startMinute || minute < endMinute;
}

export function minutesBetween(laterIso: string, earlierIso: string): number {
  return Math.round((new Date(laterIso).getTime() - new Date(earlierIso).getTime()) / 60000);
}

export function startDateForPreset(days: number, endDate = todayDate()): string {
  return addDays(endDate, -(days - 1));
}
