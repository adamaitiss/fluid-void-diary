import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

async function resetDiary(page: Page) {
  await page.goto('/fluid-void-diary/');
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise<void>((resolve) => {
      const request = indexedDB.deleteDatabase('fluid-void-diary-db');
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
    });
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: /июня|января|февраля|марта|апреля|мая|июля|августа|сентября|октября|ноября|декабря/ })).toBeVisible();
}

async function addFluid(page: Page, volume = '300') {
  await page.getByRole('button', { name: 'Выпил' }).click();
  await page.getByLabel('Объем, мл').fill(volume);
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText(`${volume} мл, вода`)).toBeVisible();
}

async function addVoid(page: Page, options: { urgency?: number; exactMl?: string; details?: boolean } = {}) {
  await page.getByRole('button', { name: 'Помочился' }).click();
  if (options.exactMl) await page.getByLabel('Точный объем, мл').fill(options.exactMl);
  if (options.urgency !== undefined) {
    await page.getByRole('button', { name: `Срочность ${options.urgency}` }).click();
  }
  if (options.details) {
    await page.getByRole('button', { name: 'Подробнее' }).click();
    await page.getByRole('button', { name: 'Жжение/резь' }).click();
    await page.getByRole('button', { name: 'Слабая струя' }).click();
  }
  await page.getByRole('button', { name: 'Сохранить' }).click();
}

async function fillReview(page: Page) {
  await page.getByRole('button', { name: 'Заполнить' }).click();
  await page.getByLabel('Сон с').fill('23:30');
  await page.getByLabel('Сон до').fill('07:00');
  await page.getByLabel('Стресс 0-10').fill('8');
  await page.getByLabel('Долгое сидение, часов').fill('7');
  await page.getByRole('button', { name: 'тяжелая' }).click();
  await page.getByRole('button', { name: 'запор' }).click();
  await page.getByRole('button', { name: 'Натуживание' }).click();
  await page.getByRole('button', { name: 'Сохранить обзор' }).click();
  await expect(page.getByText('заполнен')).toBeVisible();
}

test('primary diary workflow, report language, and export', async ({ page }, testInfo) => {
  await resetDiary(page);
  await expect(page.getByText('Пока нет записей')).toBeVisible();

  await addFluid(page);
  await addVoid(page);
  await addVoid(page, { urgency: 4, exactMl: '220', details: true });
  await fillReview(page);

  await expect(page.locator('.metric strong').filter({ hasText: '2' })).toHaveCount(1);
  await expect(page.getByText('300 мл, вода')).toBeVisible();
  await expect(page.locator('.timeline-row').filter({ hasText: '220 мл · срочность 4/5' })).toBeVisible();

  await page.getByRole('button', { name: 'Неделя' }).click();
  await expect(page.getByRole('heading', { name: 'Возможные совпадения по дням' })).toBeVisible();
  await expect(page.locator('.fact').filter({ hasText: 'Точные объемы мочи' })).toBeVisible();
  await expect(page.locator('.fact').filter({ hasText: 'Без точного объема' })).toBeVisible();
  await expect(page.locator('.doctor-summary')).toContainText('Данные являются дневником наблюдений');
  await expect(page.locator('.doctor-summary')).toContainText('Вечерние обзоры');
  await expect(page.locator('.doctor-summary')).toContainText('сон с 23:30 до 07:00');
  await expect(page.getByText('причина симптомов')).toHaveCount(0);

  page.once('dialog', (dialog) => dialog.accept());
  const htmlDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'HTML' }).click();
  await expect((await htmlDownload).suggestedFilename()).toContain('doctor-summary');

  const csv = await exportCsvAndRead(page, testInfo.project.name);
  expect(csv.hasBom).toBe(true);
  const csvText = csv.text;
  expect(csvText).toContain('recordType,id,date,time,timestamp,timezoneOffsetMinutes');
  expect(csvText).toContain('fluid,');
  expect(csvText).toContain('void,');
  expect(csvText).toContain('dailyReview');
  expect(csvText).toContain('23:30,07:00');
});

async function exportCsvAndRead(page: Page, projectName: string): Promise<{ text: string; hasBom: boolean }> {
  page.once('dialog', (dialog) => dialog.accept());

  if (projectName === 'iphone-se') {
    await page.evaluate(() => {
      const sharedWindow = window as Window & {
        __sharedCsvHasBom?: boolean;
        __sharedCsvName?: string;
        __sharedCsvText?: string;
      };
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: () => true,
      });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data: ShareData) => {
          const file = data.files?.[0];
          sharedWindow.__sharedCsvName = file?.name;
          if (!file) {
            sharedWindow.__sharedCsvHasBom = false;
            sharedWindow.__sharedCsvText = '';
            return;
          }
          const bytes = new Uint8Array(await file.arrayBuffer());
          sharedWindow.__sharedCsvHasBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
          sharedWindow.__sharedCsvText = await file.text();
        },
      });
    });
    await page.getByRole('button', { name: 'CSV' }).click();
    await expect
      .poll(() => page.evaluate(() => (window as Window & { __sharedCsvName?: string }).__sharedCsvName ?? ''))
      .toContain('diary-export');
    return page.evaluate(() => {
      const sharedWindow = window as Window & { __sharedCsvHasBom?: boolean; __sharedCsvText?: string };
      return { text: sharedWindow.__sharedCsvText ?? '', hasBom: Boolean(sharedWindow.__sharedCsvHasBom) };
    });
  }

  const csvDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV' }).click();
  const csv = await csvDownload;
  expect(csv.suggestedFilename()).toContain('diary-export');
  const csvPath = await csv.path();
  if (!csvPath) throw new Error('CSV download path is unavailable');
  const buffer = await readFile(csvPath);
  return {
    text: buffer.toString('utf8'),
    hasBom: buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf,
  };
}

test('events can be edited and deleted', async ({ page }) => {
  await resetDiary(page);
  await addFluid(page, '300');
  await addVoid(page, { urgency: 1 });

  const rows = page.locator('.timeline-row');
  await expect(rows).toHaveCount(2);

  const fluidRow = rows.filter({ hasText: 'Жидкость' });
  await fluidRow.getByRole('button', { name: 'Редактировать' }).click();
  await page.getByLabel('Объем, мл').fill('500');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText('500 мл, вода')).toBeVisible();
  await expect(page.locator('.metric strong').filter({ hasText: '500 мл' })).toHaveCount(1);

  page.once('dialog', (dialog) => dialog.accept());
  await rows.filter({ hasText: 'Мочеиспускание' }).getByRole('button', { name: 'Удалить' }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.locator('.metric strong')).toHaveText(['0', '0', '500 мл', 'нет данных']);
});

test('invalid review and settings values are blocked', async ({ page }) => {
  await resetDiary(page);

  await page.getByRole('button', { name: 'Заполнить' }).click();
  await page.getByLabel('Стресс 0-10').fill('abc');
  await page.getByRole('button', { name: 'Сохранить обзор' }).click();
  await expect(page.getByText('Стресс должен быть целым числом 0-10')).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть' }).click();

  await page.getByRole('button', { name: 'Настройки' }).click();
  await page.getByLabel('Быстрые объемы жидкости, мл').fill('100, abc');
  await page.getByRole('button', { name: 'Сохранить настройки' }).click();
  await expect(page.getByText('Быстрые объемы должны быть числами от 1 мл')).toBeVisible();
});

test('iphone se layout has no horizontal overflow and core tap targets are large enough', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-se', 'mobile layout audit only');
  await resetDiary(page);
  await addFluid(page);
  await addVoid(page, { urgency: 4 });

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);

  const shortButtons = await page.evaluate(() =>
    Array.from(document.querySelectorAll('button'))
      .map((button) => ({
        text: button.textContent?.trim() ?? button.getAttribute('aria-label') ?? '',
        height: button.getBoundingClientRect().height,
        width: button.getBoundingClientRect().width,
      }))
      .filter((button) => button.text && (button.height < 44 || button.width < 44)),
  );
  expect(shortButtons).toEqual([]);

  await page.getByRole('button', { name: 'Неделя' }).click();
  const reportOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(reportOverflow).toBe(0);
});

test('live app reloads offline after first load', async ({ page, context }, testInfo) => {
  test.skip(!process.env.PLAYWRIGHT_BASE_URL, 'service worker is only registered in production builds');
  test.skip(testInfo.project.name !== 'chromium', 'one browser is enough for service-worker coverage');

  await resetDiary(page);
  await waitForServiceWorkerControl(page);
  await addFluid(page, '200');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('200 мл, вода')).toBeVisible();

  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Выпил' })).toBeVisible();
  await expect(page.getByText('200 мл, вода')).toBeVisible();
  await context.setOffline(false);
});

async function waitForServiceWorkerControl(page: Page) {
  await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) throw new Error('Service worker is unavailable');
    await navigator.serviceWorker.ready;
  });
  const hasController = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
  if (!hasController) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  }
}
