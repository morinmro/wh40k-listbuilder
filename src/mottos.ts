/**
 * In-universe mottos, one voice per theme. All lines are original to this project.
 *
 * Your own lines: create public/mottos.local.txt (git-ignored). One line each;
 * '#' starts a comment; prefix a line with [theme-id] to tie it to one theme,
 * e.g. "[codex-blue] Stand fast." Unprefixed lines join every theme's pool.
 */
import { useSyncExternalStore } from 'react';

interface Voice {
  lines: string[];
  /** Shown in place of an empty unit list. */
  empty: string;
  /** Checks window heading when the list is legal. */
  legal: string;
  /** Checks window heading prefix when there are problems ("Heresy detected: 2"). */
  problems: string;
}

const IMPERIAL: Voice = {
  lines: [
    'Points spent in faith are never wasted.',
    'A list unwritten is a battle already lost.',
    'Count your foes after the battle. It is quicker.',
    'Every model fielded is a prayer answered.',
    'Measure twice. Deploy once.',
    'The Emperor provides. The muster sheet confirms.',
    'Victory is a matter of arithmetic and conviction.',
    'Hesitation is a luxury of the well-defended.',
    'A tidy roster is a loyal roster.',
    'There is no such thing as too many lascannons. Only too few points.',
    'Better a full muster than a full apology.',
    'Know thy enemy. Know thy points costs better.',
  ],
  empty: 'An empty muster is a quiet battlefield. Fill it.',
  legal: 'The muster is pure',
  problems: 'Heresy detected',
};

const VOICES: Record<string, Voice> = {
  light: IMPERIAL,
  dark: IMPERIAL,
  'codex-blue': {
    lines: [
      'Consult the Codex. Then consult it again.',
      'Discipline is the shield; doctrine is the blade.',
      'Ten brothers, ten bolters, one purpose.',
      'Order before glory. Glory follows order.',
      'Adapt the plan. Never abandon it.',
      'The line holds because each brother holds it.',
      'Precision is a form of devotion.',
      'Every flank considered, every reserve accounted for.',
      'Strategy is patience made sharp.',
      'A battle well planned is half won before the first shot.',
      'Honour the chain of command. It is load-bearing.',
      'Logistics win wars. Bolters win arguments.',
    ],
    empty: 'The Codex anticipates every situation, including this blank page.',
    legal: 'Codex-compliant',
    problems: 'Deviation from doctrine',
  },
  'machine-cult': {
    lines: [
      'Query: is the weapon anointed? Response: it is now.',
      'Flesh is a rounding error.',
      'Praise the cog, for it turns without complaint.',
      'Apply the sacred unguents. Apply them again.',
      'Knowledge hoarded is knowledge preserved.',
      'The rite of activation requires three chants and one firm thump.',
      'Every rivet a psalm, every gear a verse.',
      'Error is merely data awaiting correction.',
      'Weakness of the flesh noted. Augmentation scheduled.',
      'To understand the machine is to revere it.',
      'Logic is a sacred path. It is also the shortest one.',
      'The forge never sleeps. Neither, frankly, do we.',
    ],
    empty: 'No constructs catalogued. The forge awaits input.',
    legal: 'All parameters within sacred tolerances',
    problems: 'Fault codes logged',
  },
  'machine-spirit': {
    lines: [
      '> 01010111 — loadout accepted. The Machine Spirit is placated.',
      '> INITIALISING MUSTER PROTOCOL... DONE.',
      '> Litany of Calibration: complete.',
      '> Cogitator uptime: 4,117 years. Rebooting not advised.',
      '> Incense levels nominal. Proceed.',
      '> Data-psalm 7 of 12 loaded.',
      '> WARNING: optimism detected. Recalibrating.',
      '> The Machine Spirit hungers. Feed it points.',
      '> Query accepted. Answer withheld pending further prayer.',
      "> Sub-routine 'Righteous Fury' loaded into memory.",
      '> Uplink stable. Faith: required.',
      '> Do not strike the console. The console remembers.',
    ],
    empty: '> NO DATA. AWAITING INPUT_',
    legal: '> VALIDATION PASSED',
    problems: '> ERRORS',
  },
  'red-thirst': {
    lines: [
      'Mastery of the thirst is the truest victory.',
      'Grace in the charge; fury in the blow.',
      'Beauty and wrath are not opposites.',
      "The angel's wings carry a heavy blade.",
      'Remember the fallen; become what they could not.',
      'Nobility is a choice made every hour.',
      'Strike swiftly. Linger never.',
      'The finest art is a perfectly timed charge.',
      'Rage is a tool. Keep it sheathed until needed.',
      'Gold gleams brightest in the darkest hour.',
      'Sorrow sharpens the edge.',
      'What the blood demands, discipline denies.',
    ],
    empty: 'The host gathers. Call your angels.',
    legal: 'The host is worthy',
    problems: 'Flaws in the host',
  },
  'siege-masters': {
    lines: [
      'Every wall is a promise. Keep it.',
      'Build it thick. Hold it longer.',
      'No gate falls while one defender stands.',
      'Patience is the mortar of victory.',
      'Attack the wall where it is weakest. Then make it weaker.',
      'A fortress is only as strong as its stubbornest defender.',
      'Dig in. Then dig in deeper.',
      'The siege ends when we decide it ends.',
      'Stone remembers. So do we.',
      'Pain is a lesson. Learn quickly.',
      'Yield nothing. Not an inch, not a point.',
      'Fortify first; ask questions later.',
    ],
    empty: 'The walls are unmanned. Garrison them.',
    legal: 'Defences secure',
    problems: 'Breaches found',
  },
  'flak-and-khaki': {
    lines: [
      'Field Manual 4.2: The lasgun is your friend. Keep your friend clean.',
      'Hold the line. If the line moves, hold the new line.',
      'Dig, soldier. The trench will not dig itself.',
      'Rations are a privilege. So is breathing. Earn both.',
      "A commissar's patience is finite. Do not test it.",
      'Keep your head down and your bayonet fixed.',
      'Ten thousand lasguns make their own argument.',
      'The tank is your cover. Do not lean on the tank.',
      'Report for duty. Then report for duty again.',
      'Orders are simple: advance, hold, survive. In that order.',
      'Your sacrifice is noted and appreciated in triplicate.',
      'Field Manual 9.1: Artillery solves most problems.',
    ],
    empty: 'Muster roll blank. Report to the quartermaster.',
    legal: 'Inspection passed',
    problems: 'Infractions noted',
  },
  'bolter-and-prayer': {
    lines: [
      'Faith is armour. Wear it. Also wear armour.',
      'Burn away doubt; what remains is certainty.',
      'A prayer on the lips, a flamer in the hands.',
      'The faithful do not tire. They are merely resting their eyes.',
      'Every hymn a volley; every volley a hymn.',
      'Purity is maintained daily, like a weapon.',
      'Kneel in prayer, stand in battle.',
      'The righteous need no cover. They take it anyway.',
      'Let the zealous lead and the wise follow closely.',
      'Conviction does not flinch.',
      'What faith begins, promethium finishes.',
      'Sing loudly. The enemy should hear you coming.',
    ],
    empty: 'The choir is silent. Gather the faithful.',
    legal: 'Sanctified',
    problems: 'Impurities found',
  },
  'spirit-stone': {
    lines: [
      'The path is long; only the patient walk it twice.',
      'Foresight is the sharpest of blades.',
      'Strike once, gracefully, and be elsewhere.',
      'What the young races call luck, we call planning.',
      'Every future has a cost. Choose the cheapest.',
      'Grace is not weakness; it is precision without effort.',
      'The stars remember what the races forget.',
      'Move as the wind, strike as the storm, leave as the dusk.',
      'Sorrow is a long song. Sing it well.',
      'One perfect warrior is worth a crowd of clumsy ones.',
      'The thread of fate is thin. Do not pull it.',
      'Haste is for those who cannot see the end.',
    ],
    empty: 'The paths are unwalked. Choose your warriors.',
    legal: 'The weave holds true',
    problems: 'Threads unravel',
  },
  'greater-good': {
    lines: [
      'Your contribution to the Greater Good has been noted.',
      'Unity of purpose, unity of fire.',
      'Every caste in its place; every place in the plan.',
      'Distance is a gift. Keep the gift.',
      'Range is respect, measured in metres.',
      'Cooperation is efficiency with a smile.',
      'The individual matters. The whole matters more.',
      'Patience, observation, and overwhelming firepower.',
      'Many hands, one future.',
      'Progress is inevitable. Resistance is inefficient.',
      'The best fight is the one decided before contact.',
      'Coordinate. Calculate. Commit.',
    ],
    empty: 'No cadre assigned. Your contribution awaits.',
    legal: 'Optimal configuration',
    problems: 'Inefficiencies identified',
  },
  'tomb-world': {
    lines: [
      'Awakening protocols: 3% complete. Patience, organics.',
      'We were old when your stars were young.',
      'Death is a temporary inconvenience.',
      'The sleepers wake. The galaxy will remember why it feared them.',
      'Reassemble. Advance. Repeat.',
      'Flesh rots. Metal endures.',
      'Our dynasties counted time in aeons. Count your turns carefully.',
      'What falls will stand again.',
      'Eternity is a long time to be wrong. We are rarely wrong.',
      'Phase out, phase in, prevail.',
      'The tomb is silent. The tomb is waiting.',
      'Organic error detected. Correction will be swift.',
    ],
    empty: 'The tomb lies dormant. Awaken your legions.',
    legal: 'Protocols nominal',
    problems: 'Anomalies detected',
  },
  'grandfathers-garden': {
    lines: [
      'Everything blooms in time. Everything.',
      'Rot is just growth with ambition.',
      'Grandfather loves all his children. Especially the sticky ones.',
      'Despair is a seed. Water it generously.',
      'What does not kill you makes you more interesting.',
      'A cough is merely a song the lungs are learning.',
      'Patience. The garden grows whether you watch or not.',
      'Endurance outlasts glory.',
      'Share everything, especially your blessings.',
      'The flies know the way. Follow them.',
      'Decay is the only certainty, and certainty is comforting.',
      'Pain fades. Pustules are forever.',
    ],
    empty: 'The garden is bare. Plant something.',
    legal: 'Ripe and ready',
    problems: 'Unwanted blights',
  },
  'the-unforgiven': {
    lines: [
      'Some secrets are kept for ten thousand years. Keep yours.',
      'Repent. Then repent with bolters.',
      'The hunt is long. The hunter is patient.',
      'Trust is earned, then quietly verified.',
      'What is buried does not always stay buried.',
      'Speak little. Strike hard. Reveal nothing.',
      'The circle within the circle knows more than you.',
      'A sword in the hand outweighs a secret in the heart. Usually.',
      'Loyalty proven once must be proven again.',
      'Some questions are answered in the dark. Do not ask them in the light.',
      'Every lost brother will be found. Every one.',
      'Wings of black, hearts of iron, lips sealed.',
    ],
    empty: 'The muster is concealed. Even from you.',
    legal: 'Nothing to confess',
    problems: 'Matters for the inner circle',
  },
  'rubric-dust': {
    lines: [
      'Knowledge is the one treasure that cannot be stolen. Only rewritten.',
      'Every spell has a price. Read the small print.',
      'The dust remembers who it was.',
      'Change is the only constant. Plan accordingly.',
      'The wise sorcerer counts twice and casts once.',
      'Fate is a library. Some pages are missing.',
      'Power without understanding is merely noise.',
      'A thousand voices, one purpose. Most of them quiet.',
      'Gold for wisdom, blue for the deep, dust for the faithful.',
      'The plan within the plan is working perfectly.',
      'Curiosity built empires. It also burned them.',
      'Silence the dust; let the master speak.',
    ],
    empty: 'The scrolls are blank. Begin the ritual.',
    legal: 'The ritual is sound',
    problems: 'Flaws in the ritual',
  },
  'pursuit-of-perfection': {
    lines: [
      'Perfection is not a goal. It is a habit.',
      'Too much is merely the beginning.',
      'Every flaw is an insult to the self.',
      'The finest blade deserves the finest flourish.',
      'Sensation is the truest form of knowledge.',
      'Excess, refined, becomes art.',
      'One more coat of paint. Always one more.',
      'The crowd must gasp. Then the crowd must fall.',
      'Precision first. Pleasure after.',
      'Mediocrity is the only unforgivable sin.',
      'Louder. Brighter. Sharper.',
      'Admire the duel before you finish it.',
    ],
    empty: 'An empty stage. How unbearably dull.',
    legal: 'Exquisite',
    problems: 'Imperfections',
  },
  'more-dakka': {
    lines: [
      'More dakka. Then a bit more dakka.',
      "If it's red, it goes faster. Obviously.",
      'Da plan iz simple: go dat way and krump everyfing.',
      'Too many shootas iz not a fing.',
      'Da biggest boss makes da rules. And da noise.',
      "If at first ya don't succeed, add more boyz.",
      'A good fight iz da best medicine. Also da worst.',
      'Paint it red, bolt it on, call it dun.',
      'Teef spent on guns iz never wasted.',
      'Shout first, fink later. Or never.',
      "Lucky blue paint can't hurt.",
      "Every fight's a good fight if ya win it.",
    ],
    empty: "No boyz! Where'd all da boyz go?",
    legal: 'Proppa ard',
    problems: 'Fings wot iz broke',
  },
};

export function voiceFor(theme: string): Voice {
  return VOICES[theme] ?? IMPERIAL;
}

/** Wrap a line the way it's shown: "+++ line +++" (terminal lines start with '>' and stay bare). */
export function framed(line: string): string {
  return line.startsWith('>') ? line : `+++ ${line} +++`;
}

// ---- Optional private lines from public/mottos.local.txt ----
interface Custom {
  any: string[];
  byTheme: Record<string, string[]>;
}
let custom: Custom = { any: [], byTheme: {} };
let customVersion = 0;
const listeners = new Set<() => void>();

export function parseCustomMottos(text: string): Custom {
  const out: Custom = { any: [], byTheme: {} };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^\[([a-z0-9-]+)\]\s*(.+)$/i.exec(line);
    if (m) (out.byTheme[m[1]!.toLowerCase()] ??= []).push(m[2]!.trim());
    else out.any.push(line);
  }
  return out;
}

export async function loadCustomMottos(): Promise<void> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}mottos.local.txt`, { cache: 'no-store' });
    // The dev server answers unknown paths with index.html; only accept plain text.
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('text/plain')) return;
    custom = parseCustomMottos(await r.text());
    customVersion++;
    for (const l of listeners) l();
  } catch {
    // No custom file: built-in lines only.
  }
}

/** All lines available for a theme, built-in plus custom. */
export function linesFor(theme: string): string[] {
  return [...voiceFor(theme).lines, ...custom.any, ...(custom.byTheme[theme] ?? [])];
}

/** Re-render when the custom file arrives. */
export function useCustomMottosVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => customVersion,
  );
}
