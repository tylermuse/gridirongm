/**
 * The general manager who answers a GM call (spec §5.2).
 *
 * Always fictional, in every league, real-roster leagues included: a generated
 * name, never a real GM's or coach's, and a style written as a type of
 * executive, never as an imitation of anyone.
 */
import type { Team } from '@/types';
import { getTeamStrategy, type TeamStrategy } from '@/lib/engine/teamStrategy';
import type { GmVoice } from './constants';

export type GmArchetype = 'shark' | 'by_the_book' | 'friendly_firm' | 'impatient' | 'rebuilding_realist';

export interface GmPersona {
  teamId: string;
  /** Full name, e.g. "Walt Brannigan". Fictional. */
  name: string;
  archetype: GmArchetype;
  /** Short label for the call panel, e.g. "friendly but firm". */
  archetypeLabel: string;
  /** How the GM talks, for the system prompt. */
  style: string;
  startingPatience: number;
  voice: GmVoice;
  strategy: TeamStrategy;
}

const ARCHETYPES: Record<GmArchetype, { label: string; style: string; patience: number }> = {
  shark: {
    label: 'shark',
    style: 'Sharp and competitive. Enjoys the haggle, pokes at weak offers, never sounds desperate. Talks quick and confident, teases a little, and goes quiet and amused when an offer is bad.',
    patience: 3,
  },
  by_the_book: {
    label: 'by the book',
    style: 'Measured and procedural. Talks about fit, contracts and the cap. Polite, never rushed, never flashy. Thinks out loud before answering, chooses words with care, and rarely raises the temperature.',
    patience: 4,
  },
  friendly_firm: {
    label: 'friendly but firm',
    style: 'Warm and easygoing with a bit of humor, but does not give ground on value. Chatty, laughs easily, sounds glad you called, and says no like a friend would.',
    patience: 4,
  },
  impatient: {
    label: 'impatient',
    style: 'Busy and clipped. Wants a real offer fast and says so. Short sentences. Sounds like someone with another call waiting: blunt, a little gruff, sighs at time-wasting.',
    patience: 2,
  },
  rebuilding_realist: {
    label: 'rebuilding realist',
    style: 'Plain-spoken about where the team is. Likes young players and picks, open to moving veterans. Unhurried and candid, a bit wry about the losing, with no ego about it.',
    patience: 3,
  },
};

export const GM_ARCHETYPES = Object.keys(ARCHETYPES) as GmArchetype[];

/** The label, style and starting patience for an archetype. The server rebuilds
 *  the prompt's style line from this rather than trusting text from the browser. */
export function archetypeProfile(archetype: GmArchetype): { label: string; style: string; patience: number } {
  const { label, style, patience } = ARCHETYPES[archetype];
  return { label, style, patience };
}

/**
 * The voice goes with the first name, so "Joan" never answers in a man's voice.
 * Only the four most natural built-in voices are used (2026-12-28): cedar and
 * marin are the two OpenAI recommends, with ash and coral for variety. alloy,
 * echo, sage, verse and ballad are no longer assigned; the admin test page
 * (/admin/gm-call) still lists every voice for a listen.
 */
const MALE_VOICES: GmVoice[] = ['cedar', 'ash'];
const FEMALE_VOICES: GmVoice[] = ['marin', 'coral'];
/** FIRST_NAMES holds the men's names first, then the women's. */
const MALE_NAME_COUNT = 12;

// Invented combinations. Checked against the league's coaches at build time,
// and rerolled on a match, so a real-roster league never gets a real name.
const FIRST_NAMES = [
  'Walt', 'Dale', 'Marv', 'Glen', 'Russ', 'Hank', 'Lyle', 'Curt', 'Norm', 'Vern', 'Wade', 'Boyd',
  'Dana', 'Joan', 'Lorna', 'Pam', 'Rita', 'Gwen', 'Tess', 'Marla', 'Della', 'Ines', 'Faye', 'Opal',
];
const LAST_NAMES = [
  'Brannigan', 'Halloran', 'Mercado', 'Pettibone', 'Raskin', 'Toller', 'Vandermeer', 'Quarles', 'Lindqvist',
  'Okonkwo', 'Dunleavy', 'Szabo', 'Hartigan', 'Castellanos', 'Fenwick', 'Abernathy', 'Kowalczyk', 'Ingersoll',
  'Whitlow', 'Prendergast', 'Mabry', 'Ostrander', 'Nakamura', 'Bellweather',
];

/** FNV-1a: a small stable string hash, so a team always gets the same GM in a league. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function pickArchetype(team: Team, strategy: TeamStrategy, h: number): GmArchetype {
  if (strategy === 'Rebuilding') return 'rebuilding_realist';
  if (strategy === 'Win Now') return team.ownerPersonality === 'frugal' ? 'by_the_book' : 'shark';
  if (team.ownerPersonality === 'win-now') return 'impatient';
  if (team.ownerPersonality === 'frugal') return 'by_the_book';
  // Contending or developing with a balanced owner: vary it so the league is not all one type.
  const pool: GmArchetype[] = strategy === 'Contending' ? ['friendly_firm', 'shark', 'by_the_book'] : ['friendly_firm', 'by_the_book'];
  return pool[h % pool.length];
}

const normalize = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '');

/**
 * Builds the GM for `team`. Deterministic for a given team and `leagueSeed`.
 * `reservedNames` are names the GM must not have, normally every coach in the
 * league (real-roster leagues carry real head coaches).
 */
export function buildGmPersona(
  team: Team,
  leagueSeed: string,
  opts: { rosterAges?: number[]; reservedNames?: string[] } = {},
): GmPersona {
  const h = hash(`${leagueSeed}|${team.id}`);
  const strategy = getTeamStrategy(team, (opts.rosterAges ?? []).map(age => ({ age })));
  const archetype = pickArchetype(team, strategy, h);
  const spec = ARCHETYPES[archetype];

  const reserved = new Set((opts.reservedNames ?? []).map(normalize));
  let name = '';
  let firstNameIndex = 0;
  for (let k = 0; k < FIRST_NAMES.length * LAST_NAMES.length; k++) {
    const hk = hash(`${leagueSeed}|${team.id}|${k}`);
    const candidate = `${FIRST_NAMES[hk % FIRST_NAMES.length]} ${LAST_NAMES[(hk >>> 8) % LAST_NAMES.length]}`;
    if (!reserved.has(normalize(candidate))) { name = candidate; firstNameIndex = hk % FIRST_NAMES.length; break; }
  }

  const voices = firstNameIndex < MALE_NAME_COUNT ? MALE_VOICES : FEMALE_VOICES;

  return {
    teamId: team.id,
    name,
    archetype,
    archetypeLabel: spec.label,
    style: spec.style,
    startingPatience: spec.patience,
    voice: voices[(h >>> 4) % voices.length],
    strategy,
  };
}

/** Every coach name in the league, for `reservedNames`. */
export function leagueCoachNames(teams: Team[]): string[] {
  return teams.flatMap(t => (t.coaches ?? []).map(c => `${c.firstName} ${c.lastName}`));
}
