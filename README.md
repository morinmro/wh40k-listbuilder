# 40k List Builder

An offline army list builder for Warhammer 40,000 (11th edition) that runs in your browser.

> **No Games Workshop content is included.** You supply your own data files. They, and
> everything generated from them, are git-ignored, and a pre-commit hook refuses to commit them.

## Features

- **List building**: detachments, force disposition, enhancements, Leaders, allies, wargear
  options and Space Marine chapters. Problems are flagged, never blocked.
- **Rules reference**: datasheets, detachment rules, enhancements and stratagems beside your list.
- **Combat calculator** and **List vs List**: simulated attacks between units or whole lists.
- **Import and export**: the official app's text format, listhammer.info links, print / PDF and backups.
- **Model collection**: record what you own and see which lists it can't cover.
- **17 colour themes**: see [Themes](#themes).

## Screenshots

> **Demo data.** Every screenshot here uses factions, units, rules and points invented for
> the purpose. None of it is Games Workshop data, and none of it ships with the app.

![The list builder: units to add, the roster grouped by role, detachment and force disposition](docs/screenshots/builder.jpg)

| | |
|---|---|
| ![Your lists, with filters by author, event and faction](docs/screenshots/home.jpg) | ![Editing a unit: size and wargear options](docs/screenshots/wargear.jpg) |
| **Home:** your lists, filtered by author, event and faction | **Unit editor:** size, wargear options and their limits |
| ![Combat calculator: one unit attacking another, with a damage distribution](docs/screenshots/combat.jpg) | ![List vs List: every unit of one list against every unit of another](docs/screenshots/list-vs-list.jpg) |
| **Combat:** one unit against another, simulated | **List vs List:** every pairing of two lists |

## Setup

Requires [Node.js](https://nodejs.org/) LTS.

1. Put your data export (the `.csv` files) in a `source-data/` folder at the repo root.
2. Install, convert the data and start the app:

   ```bash
   npm install
   npm run import-data
   npm run dev
   ```

For a newer export, replace the files, run `npm run import-data` again and reload the app.
The import also writes a data-quality report to `reports/data-report.md`.

## Using the app

### Import, export and backups

Lists live in this browser's storage, so use **Back up all** on the home page before clearing
browser data. It saves every list and your collection. Importing a backup adds its lists as new
ones and never overwrites.

- **Export** (in the builder): text in the official app's format, a printed roster with unit
  cards, or a backup of one list.
- **Import text or link** (on the home page): reads that text format, or a list page on
  listhammer.info, then reports anything that doesn't match your data. Links only work while the
  app runs through `npm run dev` or `npm run preview`.

### Model collection

Record how many units of each datasheet you own. A datasheet can also **count as** others, for
magnetised kits and proxies. Lists then note any unit you can't cover, and the unit picker gets
an **Owned only** filter. Turn the notes off for a list with **Check collection**.

### Combat calculator

Simulates one unit attacking another 10,000 times. The attacker comes from a saved list or any
faction; the target can be any unit.

- **Applied automatically**: weapon abilities, and attack bonuses that always apply from the
  unit, its Leaders, wargear, enhancement and detachment.
- **Boxes to tick**: bonuses with a condition the app can't check, such as having charged.
- **Set by hand**: cover, range, re-rolls and other modifiers. Hit and Wound roll modifiers are
  capped at +1 / −1 in total; BS/WS modifiers are separate.
- **Not read from the rules**: stratagems, auras, "on a Critical Wound" effects and
  characteristic changes from enhancements. Use the modifiers for these.

### List vs List

Simulates every unit in one list attacking every unit in another, in the Shooting or Fight
phase. It shows a matrix of results, the best targets, the biggest threats and an army summary.
The ⚙ beside a unit sets modifiers for that unit alone.

It assumes everything is in range and visible, and that each unit uses its best weapons for the
target. The Combat calculator's limits apply here too.

## Themes

The **Theme** button picks a colour theme and turns two extras on or off: **Theme effects**
(fonts, textures and ornaments) and **Mottos** (short in-universe lines).

<table>
<tr><td align="center" width="33%"><img src="docs/screenshots/themes/codex-blue.jpg" alt="The builder in the Codex Blue theme"><br><b>Codex Blue</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/machine-spirit.jpg" alt="The builder in the Machine Spirit theme"><br><b>Machine Spirit</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/pursuit-of-perfection.jpg" alt="The builder in the Pursuit of Perfection theme"><br><b>Pursuit of Perfection</b></td></tr>
</table>

<details>
<summary>All 17 themes</summary>

<table>
<tr><td align="center" width="33%"><img src="docs/screenshots/themes/light.jpg" alt="The builder in the Light theme"><br><b>Light</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/dark.jpg" alt="The builder in the Dark theme"><br><b>Dark</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/codex-blue.jpg" alt="The builder in the Codex Blue theme"><br><b>Codex Blue</b></td></tr>
<tr><td align="center" width="33%"><img src="docs/screenshots/themes/machine-cult.jpg" alt="The builder in the Machine Cult theme"><br><b>Machine Cult</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/red-thirst.jpg" alt="The builder in the Red Thirst theme"><br><b>Red Thirst</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/siege-masters.jpg" alt="The builder in the Siege Masters theme"><br><b>Siege Masters</b></td></tr>
<tr><td align="center" width="33%"><img src="docs/screenshots/themes/flak-and-khaki.jpg" alt="The builder in the Flak &amp; Khaki theme"><br><b>Flak &amp; Khaki</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/bolter-and-prayer.jpg" alt="The builder in the Bolter &amp; Prayer theme"><br><b>Bolter &amp; Prayer</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/machine-spirit.jpg" alt="The builder in the Machine Spirit theme"><br><b>Machine Spirit</b></td></tr>
<tr><td align="center" width="33%"><img src="docs/screenshots/themes/the-unforgiven.jpg" alt="The builder in the The Unforgiven theme"><br><b>The Unforgiven</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/spirit-stone.jpg" alt="The builder in the Spirit Stone theme"><br><b>Spirit Stone</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/greater-good.jpg" alt="The builder in the Greater Good theme"><br><b>Greater Good</b></td></tr>
<tr><td align="center" width="33%"><img src="docs/screenshots/themes/tomb-world.jpg" alt="The builder in the Tomb World theme"><br><b>Tomb World</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/grandfathers-garden.jpg" alt="The builder in the Grandfather's Garden theme"><br><b>Grandfather's Garden</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/rubric-dust.jpg" alt="The builder in the Rubric Dust theme"><br><b>Rubric Dust</b></td></tr>
<tr><td align="center" width="33%"><img src="docs/screenshots/themes/pursuit-of-perfection.jpg" alt="The builder in the Pursuit of Perfection theme"><br><b>Pursuit of Perfection</b></td><td align="center" width="33%"><img src="docs/screenshots/themes/more-dakka.jpg" alt="The builder in the More Dakka theme"><br><b>More Dakka</b></td></tr>
</table>

</details>

To add your own mottos, create `public/mottos.local.txt` (git-ignored) and reload the app. Theme
ids are in `src/theme.ts`.

```text
# One line each; '#' starts a comment.
A line that can appear with any theme.
[codex-blue] A line only for the Codex Blue theme.
```

## Development

| Command | What it does |
|---|---|
| `npm run import-data` | Convert `source-data/` into `public/data/` and write the report |
| `npm run dev` | Start the dev server |
| `npm run build` | Type check and build to `dist/` (**includes your data; don't publish it**) |
| `npm run typecheck` | Type check only |
| `npm test` | Unit tests, using made-up units and rules |

The importer is in `scripts/import/`, the app in `src/`, the data model they share in
`src/shared/`, and the tests in `tests/`.

## Disclaimer

This is an unofficial, non-commercial fan project for personal use. It is not affiliated with,
endorsed by, sponsored by or approved by Games Workshop Limited.

Warhammer, Warhammer 40,000, 40K, the names of factions, units, characters, rules and places, and
all associated marks, logos and imagery are trademarks and/or copyright of Games Workshop Limited,
used here without permission, only to identify what the tool works with. No challenge to their
status is intended.

This repository contains no Games Workshop datasheets, points values or artwork, and no rules text
beyond the short standard phrases the importer and calculators look for. You are responsible for
having the right to use the data files you supply.

**Don't publish a build.** `npm run build` copies your imported data into `dist/`, so hosting it
would publish that data.

## License

Copyright (C) 2026 morinmro. Licensed under the [GNU General Public License](LICENSE), version 3 or
(at your option) any later version, with no warranty.

The license covers this project's own code, themes and mottos only, and grants no rights to any
Games Workshop material. The bundled heading fonts keep their own open licenses (SIL Open Font
License or Apache 2.0), as listed in each font's package.
