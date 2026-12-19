# 40k List Builder

An offline army list builder for Warhammer 40,000 (11th edition) that runs in your browser.

> **No Games Workshop content is included in this repository.** The app is built
> from data extracts that you supply yourself. The extracts, the data
> generated from them and the import reports are all git-ignored, and a pre-commit
> hook refuses to commit them.

## Screenshots

> **Demo data.** Every screenshot in this README was made with sample factions, units,
> weapons, rules and points invented for the purpose (the "Brass Covenant" and the "Hollow
> Kin"). None of it is Games Workshop data, and none of it ships with the app.

![The list builder: units to add, the roster grouped by role, detachment and force disposition](docs/screenshots/builder.jpg)

| | |
|---|---|
| ![Your lists, with filters by author, event and faction](docs/screenshots/home.jpg) | ![Editing a unit: size and wargear options](docs/screenshots/wargear.jpg) |
| **Home:** your lists, filtered by author, event and faction | **Unit editor:** size, wargear options and their limits |
| ![Combat calculator: one unit attacking another, with a damage distribution](docs/screenshots/combat.jpg) | ![List vs List: every unit of one list against every unit of another](docs/screenshots/list-vs-list.jpg) |
| **Combat:** one unit against another, simulated | **List vs List:** every pairing of two lists |

More looks: see [Colour themes](#colour-themes).

## Disclaimer

This is an unofficial fan project. It is not affiliated with, endorsed by, sponsored
by or approved by Games Workshop Limited.

Warhammer, Warhammer 40,000, 40K, the names of factions, units, characters, rules and
places, and all associated marks, logos and imagery are trademarks and/or copyright of
Games Workshop Limited, used here without permission, only to identify what the tool
works with. No challenge to their status is intended.

This repository contains no Games Workshop datasheets, points values or artwork, and no
rules text beyond the short standard phrases the importer and calculators look for
(such as "each time a model in this unit makes an attack"). Test fixtures use made-up
units and rules. You supply your own data files, and you are responsible for having the
right to use them. The project is non-commercial and intended for personal use.

**Don't publish a build.** `npm run build` copies your imported data (`public/data/`)
into `dist/`, so a hosted copy of `dist/` would publish that data. Keep builds on your
own machine.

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
  which always adds new lists and never overwrites. **Back up all** saves every list and
  your model collection; importing that file offers to restore the collection too.

**Import text or link** on the home page reads a list in the official app's text format (as
exported by that app, this one, or other builders that use it) and adds it as a new list:
faction, chapter, detachments, force disposition, battle size, units and their sizes,
Leaders and who they're attached to, Warlord, enhancements and upgrades. Wargear choices
are worked out from the listed gear. Anything that doesn't match your data, including
points that differ, is listed after the import.

The same panel takes a **link to a list on listhammer.info**: the dev server fetches that one
page when you click (the site doesn't let other pages read it directly), reads the list from
it, and fills in **Author** and **Event** from the page (dropping a leading "Warhammer 40,000 -").
This needs the app running with `npm run dev` (or `npm run preview`); only list page links are
fetched.

Each list can have an optional **Author** and **Event** (in the Army panel); the Author typed in
**New list** is remembered for the next one. The home page can filter lists by Author, Event and
Faction. They show on the
home page and the printed roster and are kept in backups; the .txt export leaves them out, as
the official format has no place for them.

Lists live in this browser's storage, so keep a backup before clearing browser data. The home
page reminds you when lists or your collection have changed since the last **Back up all**.

## Model collection

**Collection** on the home page records how many units of each datasheet you own, one faction
at a time. A datasheet can also **count as** others, from any faction (a magnetised kit, a
proxy): each unit you own then fills one place in a list as itself or as one of those.

Once you've recorded units for a faction, its lists show a note in the list checks for any unit
the collection can't cover (owned units are shared out across the whole list, so a kit that
counts as two datasheets fills only one place), and the unit picker gets an **Owned only**
filter, which also shows how many of each you own. These are notes, not problems: owning models isn't a
matched-play rule. A list's **Check collection** box (in its header) turns the notes off for that
list, e.g. for a list of models you're thinking of buying.

## Themes and mottos

The **Theme** button in the header picks a colour theme and switches two extras:

- **Theme effects**: per-theme fonts, textures, frames and ornaments (off = colours only).
- **Mottos**: short in-universe lines in the header, the empty unit list and the Checks window.

### Colour themes

17 themes, each with its own colours and, with **Theme effects** on, its own fonts and
ornaments. Shown here on the builder, with the same demo list:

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

The built-in mottos are original to this project. To add your own, create
`public/mottos.local.txt` (git-ignored, so it stays on your machine):

```text
# One line each; '#' starts a comment.
A line that can appear with any theme.
[codex-blue] A line only for the Codex Blue theme.
```

Theme ids are listed in `src/theme.ts`. Reload the app after editing the file.

## Combat calculator

**Combat** (on the home page, or in the builder header) opens a page that simulates one unit
attacking any unit from any faction (10,000 simulated attacks per change). The ⚔ button on a unit in the roster opens
it with that unit (and its attached Leaders) attacking. Settings are remembered; **Reset** in the
header returns them all to their defaults.

- **Attacker**: **From a list**: pick any saved list, then one of its units (opened from a list,
  that list is chosen), with its configured wargear, enhancement and any
  attached Leaders; or **Any faction**: any unit at a size you pick, with its default wargear.
  Pick the phase, which weapons fire or fight, how many of each, and the profile for weapons
  with firing modes.
- **Target**: faction, unit, size, an optional Leader, and invulnerable save / Feel No Pain
  overrides.
- **Situation**: half range or distance, stationary, cover, indirect fire, charged, re-rolls,
  critical hits, granted Lethal/Sustained Hits and Devastating Wounds, and modifiers. Hit and Wound roll
  modifiers are capped at +1 / −1 after everything is added up (e.g. Heavy plus +1 is still +1).
  BS/WS modifiers change the characteristic itself, so they stack with a Hit roll modifier
  (BS 4+ with +1 BS and +1 to hit hits on 2+).

Weapon abilities (Rapid Fire, Blast, Melta, Heavy, Torrent, Lance, Twin-linked, Anti-X,
Sustained/Lethal Hits, Devastating Wounds and so on) are applied automatically, including ones
the unit's own abilities, its attached Leaders' abilities, its wargear or its enhancement give
its weapons (e.g. "while this model is leading a unit, ranged weapons ... have [SUSTAINED HITS
1]", "the bearer's melee weapons have [LETHAL HITS]").

**Attack bonuses** from the same sources, and from **Detachment rules** (on by default), are
read from sentences shaped like "each time a model in <this unit / that unit / the bearer's
unit / a KEYWORD unit from your army> makes a (ranged/melee) attack (that targets ...), add 1
to the Hit or Wound roll / re-roll a Hit or Wound roll of 1 / you can re-roll the Hit or Wound
roll / that attack has [ABILITY]". They're listed under Attacker. Ones that always apply are
used automatically (e.g. Combined Arms' Lethal Hits by target type, a Leader's +1 to hit); ones
with a condition the calculator can't check ("while this unit is below its Starting
Strength", "if this unit made a Charge move", "if the Protector Imperative is active", "that
targets a unit within range of an objective marker") are offered as boxes to tick when they
hold. Effects "on a Critical Wound", characteristic changes from enhancements, stratagems and
auras aren't read yet: set them with the modifiers.

## List vs List

**List vs List** (on the home page, or in the builder header next to Combat) simulates every
unit of the **Attacker** list attacking every unit of the **Defender** list, both chosen from your
saved lists, in the Shooting or Fight phase. Opened from a list, that list attacks first. Settings
are remembered; **Reset** in the header returns them all (per-unit options included) to defaults:

- **Matrix**: the attacker's units down the side, the defender's across the top. Each cell shows the
  average share of the target's wounds lost, the average number of its models destroyed, or
  the chance to destroy it; click one for the
  median, percentiles and the weapons used. **Combine identical units** (on by default) gives
  identical units one row or column, marked ×N, as for combined cards in the printed roster.
- **Best targets**: for each attacking unit, the defending units it removes the most points of.
- **Biggest threats**: for each defending unit, the attacking units most likely to destroy it.
- **Army summary**: each unit picks a target in turn (the attack removing the most points
  not already removed), giving the expected points of the enemy army removed in one phase.
- **⇄** swaps the attacker and defender.
- **Per-unit options** (⚙ beside each row and column, for each phase): an attacker can have
  its own half range, stationary or charged, Lethal Hits, Devastating Wounds, Sustained Hits,
  re-rolls, critical hits on 5+, and BS/WS, Hit, Wound, Attacks, Strength, AP and Damage
  modifiers. A target can have cover, modifiers to Hit and Wound rolls against it, to the AP
  and Damage of attacks against it and to its save rolls, and an invulnerable save or Feel No
  Pain. These add to the page's settings and to each other (Hit and Wound roll modifiers are
  then capped at ±1); units with options are marked with a dot. With **Combine identical
  units** on, options cover every copy. Only pairings whose inputs change are re-simulated.
  An attacker's panel also lists the bonuses from its own abilities, wargear and enhancements,
  with boxes for conditional ones; conditional detachment rules have boxes under the controls.

Targets use each unit's real size, attached Leaders, and the invulnerable saves, Save, Wounds
and Feel No Pain their wargear gives (on the models carrying it, or the whole unit when the
rule says so). Shooting uses every ranged weapon
(pistols only for models with no other gun) in its best firing mode for each target; in the
Fight phase each model uses its best melee weapon (plus Extra Attacks weapons). Everything is
assumed in range and visible. Weapons get the abilities their unit's, Leaders' or wargear's
abilities give them, and **Detachment rules** adds the attacking army's detachment bonuses, as
on the Combat page. Other unit abilities, detachment rules, stratagems and conditional effects
(e.g. "against mortal wounds") aren't included.

## Scripts

| Script | What it does |
|---|---|
| `npm run import-data` | CSV extracts → `public/data/*.json` + `reports/data-report.md` |
| `npm run dev` | Start the dev server |
| `npm run build` | Typecheck and build to `dist/` (includes your data; don't publish it) |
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
- [x] Plain-text import in the same format, with wargear choices worked out from the listed gear, or from a listhammer.info list link
- [x] Rules reference in the builder (datasheets, detachment rules, enhancements, stratagems)
- [x] Wargear options with legality checks and per-item wargear costs
- [x] Allies: Assigned Agents, Freeblades, Dreadblades and Daemonic Pact, with their limits
- [x] Chapter-only detachments (detected from their rules text)
- [x] Keywords from detachment rules: Battleline and Character grants (including Warlord conditions and "select units" picks) change copy limits, categories, Warlord and enhancement checks
- [x] Detachment list-building rules: units they bring in (Brood Brothers, Plague Legions, Harlequins, Damned, Forgepact Skitarii...) with their points caps, Warlord bans and excluded keywords; extra copies of named models ("up to three of each"); detachments that let another Faction keyword's Character be Warlord; enhancement limits. Datasheets' own limits ("no more than one of this model", one Patriarch) and "cannot be your Warlord"; units that "cannot be given Enhancements" (unless an enhancement names them). The Warlord needs the army's Faction keyword (11th edition); Devoted of Ynnead needs Yvraine and/or the Yncarne in the army, one of them as Warlord (the Visarch can't be)
- [x] Combat calculator: a list unit against any unit, with weapon abilities and manual modifiers
- [x] List vs List: every unit of a list against every unit of another, with best targets and biggest threats
- [x] List vs List: army-wide summary, swapping attacker and defender, saves from wargear
- [x] Combat calculator and List vs List: weapon abilities given by unit, Leader and wargear abilities
- [x] Combat calculator and List vs List: detachment attack bonuses that always apply (e.g. Combined Arms)
- [x] Combat calculator and List vs List: attack bonuses from unit, Leader, wargear and enhancement abilities and detachment rules, with conditional ones as boxes to tick; attacker from any faction; launch it from a unit in the roster
- [ ] Verify the Space Marine chapter rules: choosing a chapter hides and flags other chapters' units; without a chapter, mixing chapters is flagged; a chapter detachment needs its chapter. Saga of the Beastslayer, Blade of Ultramar, Medusa's Wrath and Shadowmark Talon name no chapter in their rules, so they are open to any chapter. Detachments whose rules let you include another chapter's units (Deathwatch Support) are open to any chapter, and checks apply their points cap and Warlord limit
- [x] Home page: filter lists by Author, Event and Faction
- [x] A default Author for new lists (the Author field in New list is remembered)
- [x] Model collection: units owned per datasheet, "counts as" for proxies and magnetised kits, notes on lists it can't cover, an Owned only filter, and a backup reminder
- Later: data-change warnings for saved lists, more export formats, saved list versions, list comparison

## License

Copyright (C) 2026 morinmro

This program is free software: you can redistribute it and/or modify it under the
terms of the GNU General Public License as published by the Free Software Foundation,
either version 3 of the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY
WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
PARTICULAR PURPOSE. See the [GNU General Public License](LICENSE) for more details.

The license covers this project's own code, themes and mottos only. It grants no
rights to any Games Workshop material (see [Disclaimer](#disclaimer)). The bundled
heading fonts keep their own open licenses (SIL Open Font License or Apache 2.0),
as listed in each font's package.
