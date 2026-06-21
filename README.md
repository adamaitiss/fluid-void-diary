# Дневник жидкости и мочеиспусканий

iPhone-first offline PWA for tracking fluid intake, void events, evening context, and a clinician-friendly summary.

The app is local-first: it does not require an account or server, stores diary data in IndexedDB on the device, and includes export tools for a printable HTML summary and CSV event files.

## Beta Scope

- Fast fluid and void event entry.
- Optional details hidden behind `Подробнее`.
- Evening review for day context.
- 7-day, 14-day, and custom-period report.
- Local-only storage and confirmed data clearing.
- GitHub Pages static deployment.

## Medical Boundary

Данные являются дневником наблюдений. Приложение не ставит диагноз, не оценивает риск заболевания и не назначает лечение. Интерпретацию симптомов и плана обследования должен выполнять врач.

## Development

```bash
npm install
npm run dev
npm test
npm run build
npm run e2e
```

The public beta deployment is configured for GitHub Pages at:

```text
https://adamaitiss.github.io/fluid-void-diary/
```

Design concept reference: `docs/concepts/urinary-diary-concept-v1.png`.
