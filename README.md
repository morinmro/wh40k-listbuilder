# 40k List Builder

An offline army list builder for Warhammer 40,000 (11th edition) that runs in your browser.

> **No Games Workshop content is included in this repository.** The app is built
> from data extracts that you supply yourself. The extracts, the data
> generated from them and the import reports are all git-ignored, and a pre-commit
> hook refuses to commit them.

## Setup

Requires [Node.js](https://nodejs.org/) LTS.

```bash
npm install
```

1. Put the data export (the `.csv` files) in a `source-data/` folder at the repo root.
2. Convert them into the app's data format:

   ```bash
   npm run import-data
   ```

   This writes `public/data/` and a data-quality report at `reports/data-report.md`.
   Run it again whenever you download a newer export, then reload the app.
3. Start the app:

   ```bash
   npm run dev
   ```

## Scripts

| Script | What it does |
|---|---|
| `npm run import-data` | CSV extracts → `public/data/*.json` + `reports/data-report.md` |
| `npm run dev` | Start the dev server |
| `npm run build` | Typecheck and build to `dist/` |
| `npm run typecheck` | TypeScript check only |
| `npm test` | Unit tests (synthetic fixtures only) |

## Layout

```
scripts/import/   CSV parser, HTML sanitiser, points/composition parsers, report
src/shared/       Data model shared by the importer and the app
src/              The app
tests/            Unit tests
```

## Roadmap

- [x] Data import + data-quality report
- [x] Army setup: faction, battle size, detachments (DP budget), force disposition, Space Marine chapter
- [x] Add units: size, points tiers, enhancements/upgrades, leaders, warlord
- [x] List validation (flags problems, doesn't block)
- [x] Plain-text export (.txt) in the official app's format
- [x] Rules reference in the builder (datasheets, detachment rules, enhancements, stratagems)
- [x] Wargear options with legality checks and per-item wargear costs
- [ ] Verify the Space Marine chapter rules: choosing a chapter hides and flags other chapters' units; without a chapter, mixing chapters is flagged; chapter-only detachments (e.g. Champions of Fenris) aren't restricted yet
- Later: allies, import, more export formats, saved list versions, list comparison, collection tracking
