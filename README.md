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

## Exporting and backups

The **Export** menu in the builder offers:

- **Download .txt** / **Copy text**: the list in the official app's text format.
- **Print / PDF**: a roster summary plus one card per unit, showing only the
  weapons and wargear that unit actually has. Identical units can share one card.
  Choose "Save as PDF" in the print dialog for a file.
- **Save backup (.json)**: re-import it from the home page (**Import (.json)**),
  which always adds new lists and never overwrites. **Back up all** saves every list.

Lists live in this browser's storage, so keep a backup before clearing browser data.

## Themes and mottos

The **Theme** button in the header picks a colour theme and switches two extras:

- **Theme effects**: per-theme fonts, textures, frames and ornaments (off = colours only).
- **Mottos**: short in-universe lines in the header, the empty unit list and the Checks window.

The built-in mottos are original to this project. To add your own, create
`public/mottos.local.txt` (git-ignored, so it stays on your machine):

```text
# One line each; '#' starts a comment.
A line that can appear with any theme.
[codex-blue] A line only for the Codex Blue theme.
```

Theme ids are listed in `src/theme.ts`. Reload the app after editing the file.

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
- [x] Allies: Assigned Agents, Freeblades, Dreadblades and Daemonic Pact, with their limits
- [x] Chapter-only detachments (detected from their rules text)
- [ ] Verify the Space Marine chapter rules: choosing a chapter hides and flags other chapters' units; without a chapter, mixing chapters is flagged; a chapter detachment needs its chapter. Saga of the Beastslayer, Blade of Ultramar, Medusa's Wrath and Shadowmark Talon name no chapter in their rules, so they are open to any chapter
- Later: data-change warnings for saved lists, more export formats, saved list versions, list comparison, collection tracking
