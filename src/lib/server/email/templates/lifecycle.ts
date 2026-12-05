import { SITE_URL, trackedUrl, unsubscribePageUrl } from '../config';
import { bulletList, button, escapeHtml, image, paragraph, renderLayout, textFooter } from '../layout';
import type { BuiltEmail } from './winback';

/**
 * Lifecycle emails: three onboarding emails for a new account (day 0, 2, 7)
 * and a weekly email for players who are still active.
 *
 * Only mention things that are live in production. Features named here:
 * Watch Live, 3D Sim, Live Coach, Call Defense, trades, the draft, free agency, re-signing,
 * the real 2026 season with its Wednesday refresh, the mock draft simulator,
 * the playoff machine and the Discord server.
 */

export type LifecycleRecipient = { token: string; team_name: string | null };

export const WELCOME_CAMPAIGN = 'onboard_welcome_v1';
export const DAY2_CAMPAIGN = 'onboard_day2_v1';
export const DAY7_CAMPAIGN = 'onboard_day7_v1';
export const DISCORD_URL = 'https://discord.gg/RMtusS2GKW';

type Link = { label: string; path: string };
type Bullet = { text: string; link?: Link };

type Spec = {
  campaign: string;
  subject: string;
  preheader: string;
  intro: string[];
  bullets?: Bullet[];
  showSim?: boolean;
  outro?: string[];
  cta: Link;
};

function team(r: LifecycleRecipient): string | null {
  const name = (r.team_name ?? '').trim();
  return name || null;
}

function render(spec: Spec, r: LifecycleRecipient): BuiltEmail {
  const cta = trackedUrl(spec.cta.path, spec.campaign);
  const unsubscribeUrl = unsubscribePageUrl(r.token);
  const bullets = spec.bullets ?? [];

  const bulletHtml = bullets.map((b) =>
    b.link
      ? `${escapeHtml(b.text)} <a href="${escapeHtml(trackedUrl(b.link.path, spec.campaign))}" style="color:#2563eb;text-decoration:underline;">${escapeHtml(b.link.label)}</a>`
      : escapeHtml(b.text),
  );

  const bodyHtml = [
    paragraph('Hey GM,'),
    ...spec.intro.map((line) => paragraph(escapeHtml(line))),
    bullets.length ? bulletList(bulletHtml) : '',
    spec.showSim
      ? image({
          src: `${SITE_URL}/email/winback-3d-sim.jpg`,
          alt: 'A pass play developing in the BS Football live 3D sim',
          href: cta,
          width: 502,
          height: 283,
        })
      : '',
    ...(spec.outro ?? []).map((line) => paragraph(escapeHtml(line))),
    button(spec.cta.label, cta),
    paragraph('Tyler<br>BS Football'),
  ]
    .filter(Boolean)
    .join('\n');

  const text = [
    'Hey GM,',
    '',
    ...spec.intro.flatMap((line) => [line, '']),
    ...bullets.map((b) => (b.link ? `- ${b.text} ${trackedUrl(b.link.path, spec.campaign)}` : `- ${b.text}`)),
    ...(bullets.length ? [''] : []),
    ...(spec.outro ?? []).flatMap((line) => [line, '']),
    `${spec.cta.label}: ${cta}`,
    '',
    'Tyler',
    'BS Football',
    '',
    textFooter(unsubscribeUrl),
  ].join('\n');

  return {
    subject: spec.subject,
    html: renderLayout({ preheader: spec.preheader, bodyHtml, unsubscribeUrl }),
    text,
  };
}

/** Day 0: the account exists and the league is safe; three things to try. */
export function buildWelcomeEmail(r: LifecycleRecipient): BuiltEmail {
  return render(
    {
      campaign: WELCOME_CAMPAIGN,
      subject: 'Welcome to BS Football',
      preheader: 'Your league now follows your account. Three things to try next.',
      intro: [
        "Thanks for making an account. I'm Tyler, and I build BS Football.",
        'While you are signed in, your league is backed up to your account and syncs as you play, so you can sign in on another device and pick it up.',
        'Three things worth trying this week:',
      ],
      bullets: [
        { text: 'Press Watch Live on your next game, then turn on 3D Sim to see it played out on the field.' },
        { text: 'Open Trades and see what the rest of the league will give you.' },
        { text: 'Start from the real 2026 NFL season. Rosters and injuries are refreshed every Wednesday.' },
      ],
      outro: ['If anything is broken or confusing, reply to this email. It comes straight to me.'],
      cta: { label: 'Back to my franchise', path: '/' },
    },
    r,
  );
}

/** Day 2: the 3D sim, which is what brings most players back. */
export function buildDay2Email(r: LifecycleRecipient): BuiltEmail {
  const name = team(r);
  return render(
    {
      campaign: DAY2_CAMPAIGN,
      subject: 'Have you watched a game in 3D yet?',
      preheader: 'Watch Live and 3D Sim put your next game on the field, and Live Coach lets you call it.',
      intro: [
        name
          ? `Most GMs sim straight through the schedule. The ${name} are more fun to watch.`
          : 'Most GMs sim straight through the schedule. Your team is more fun to watch.',
        'Press Watch Live, turn on 3D Sim, and your next game plays out on the field snap by snap. Live Coach lets you call the plays, and Call Defense lets you call the other side of the ball too.',
      ],
      showSim: true,
      cta: { label: 'Watch my next game', path: '/' },
    },
    r,
  );
}

/** Day 7: the offseason, the two free tools, and an ask for feedback. */
export function buildDay7Email(r: LifecycleRecipient): BuiltEmail {
  return render(
    {
      campaign: DAY7_CAMPAIGN,
      subject: 'The offseason is where a GM earns it',
      preheader: 'Re-signing, the draft and free agency decide next season. Plus two free tools.',
      intro: [
        "You've had your account for a week. If you haven't reached the offseason yet, that is where the real decisions are: who to re-sign, who to draft and what to spend in free agency.",
        'Two more things you may not have seen:',
      ],
      bullets: [
        { text: 'The 2027 mock draft simulator. Draft as any team.', link: { label: 'Try a mock draft', path: '/mock-draft' } },
        {
          text: 'The playoff machine. Pick the winners and watch the odds move.',
          link: { label: 'Open the playoff machine', path: '/predictions/playoff-machine' },
        },
      ],
      outro: [
        `One question: what would make you play more? Reply here, or tell me in the Discord at ${DISCORD_URL}. Most of what ships each week comes from players asking.`,
      ],
      cta: { label: 'Keep building', path: '/' },
    },
    r,
  );
}

// ---------------------------------------------------------------------------
// Weekly email
// ---------------------------------------------------------------------------

/** Each week's send is its own campaign row, so a player gets one per week. */
export const WEEKLY_FAMILY = 'weekly';

/** ISO week of a date, as the campaign key for that week: weekly_2026w49. */
export function weeklyCampaignKey(now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay() || 7; // Monday = 1 ... Sunday = 7
  d.setUTCDate(d.getUTCDate() + 4 - day); // the Thursday of this ISO week
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${WEEKLY_FAMILY}_${d.getUTCFullYear()}w${String(week).padStart(2, '0')}`;
}

/**
 * The weekly email goes out Thursday to Sunday (UTC): after the Wednesday
 * roster refresh has been merged, with the days after Thursday there to work
 * through an audience larger than one day's cap.
 */
export function isWeeklySendDay(now: Date): boolean {
  const day = now.getUTCDay();
  return day === 4 || day === 5 || day === 6 || day === 0;
}

export function buildWeeklyEmail(r: LifecycleRecipient, campaign: string): BuiltEmail {
  const name = team(r);
  return render(
    {
      campaign,
      subject: name ? `This week's real rosters are in for the ${name}` : "This week's real NFL rosters are in",
      preheader: 'Real rosters and injuries are refreshed every Wednesday. Start a league from this week.',
      intro: [
        'BS Football is refreshed every Wednesday with real NFL rosters, injuries and records.',
        'Start a new league from the real 2026 season and you take over a team exactly where it stands this week. Or keep going with the one you have.',
      ],
      bullets: [
        {
          text: 'See how this week changes the playoff picture.',
          link: { label: 'Open the playoff machine', path: '/predictions/playoff-machine' },
        },
        { text: 'Already thinking about April?', link: { label: 'Run a 2027 mock draft', path: '/mock-draft' } },
      ],
      cta: { label: 'Play this week', path: '/' },
    },
    r,
  );
}
