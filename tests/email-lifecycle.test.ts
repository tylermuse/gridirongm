import { describe, expect, it } from 'vitest';
import { FOOTER_ADDRESS } from '@/lib/server/email/config';
import { HELP_SHEET } from '@/lib/feedback/helpSheet';
import {
  buildDay2Email,
  buildDay7Email,
  buildWeeklyEmail,
  buildWelcomeEmail,
  DAY2_CAMPAIGN,
  DAY7_CAMPAIGN,
  isWeeklySendDay,
  weeklyCampaignKey,
  WELCOME_CAMPAIGN,
} from '@/lib/server/email/templates/lifecycle';

const TOKEN = '3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b';
const r = { token: TOKEN, team_name: 'Dallas Cowboys' };

const all = [
  { name: 'welcome', campaign: WELCOME_CAMPAIGN, email: buildWelcomeEmail(r) },
  { name: 'day 2', campaign: DAY2_CAMPAIGN, email: buildDay2Email(r) },
  { name: 'day 7', campaign: DAY7_CAMPAIGN, email: buildDay7Email(r) },
  { name: 'weekly', campaign: 'weekly_2026w49', email: buildWeeklyEmail(r, 'weekly_2026w49') },
];

describe('lifecycle emails', () => {
  it.each(all)('$name carries the unsubscribe link and mailing address in html and text', ({ email }) => {
    for (const body of [email.html, email.text]) {
      expect(body).toContain(`https://bs-football.com/unsubscribe?t=${TOKEN}`);
      expect(body).toContain(FOOTER_ADDRESS);
    }
  });

  it.each(all)('$name tags every game link with its own campaign', ({ email, campaign }) => {
    const links = [...email.html.matchAll(/href="(https:\/\/bs-football\.com\/[^"]*)"/g)]
      .map((m) => m[1])
      .filter((href) => !href.includes('/unsubscribe'));
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) expect(href).toContain(`utm_campaign=${campaign}`);
  });

  it.each(all)('$name has a subject, no template leftovers and matching text', ({ email }) => {
    expect(email.subject.length).toBeGreaterThan(10);
    expect(email.subject.length).toBeLessThan(70);
    for (const body of [email.html, email.text]) expect(body).not.toMatch(/undefined|null|\$\{/);
    expect(email.text).toContain('Hey GM,');
  });

  it('only names controls the game really has', () => {
    for (const label of ['Watch Live', '3D Sim', 'Live Coach', 'Call Defense']) expect(HELP_SHEET).toContain(label);
  });

  it('works without a team name and escapes a custom one', () => {
    expect(buildDay2Email({ token: TOKEN, team_name: null }).text).toContain('Your team is more fun to watch.');
    expect(buildWeeklyEmail({ token: TOKEN, team_name: '  ' }, 'weekly_2026w49').subject).toBe("This week's real NFL rosters are in");
    const html = buildDay2Email({ token: TOKEN, team_name: '<b>Hackers</b>' }).html;
    expect(html).not.toContain('<b>Hackers</b>');
    expect(html).toContain('&lt;b&gt;Hackers&lt;/b&gt;');
  });
});

describe('weekly schedule', () => {
  it('keys each ISO week once, across a year boundary too', () => {
    expect(weeklyCampaignKey(new Date('2026-12-03T16:17:00Z'))).toBe('weekly_2026w49');
    expect(weeklyCampaignKey(new Date('2026-12-06T16:17:00Z'))).toBe('weekly_2026w49'); // Sunday, same week
    expect(weeklyCampaignKey(new Date('2026-12-07T16:17:00Z'))).toBe('weekly_2026w50');
    expect(weeklyCampaignKey(new Date('2027-01-01T16:17:00Z'))).toBe('weekly_2026w53');
    expect(weeklyCampaignKey(new Date('2027-01-04T16:17:00Z'))).toBe('weekly_2027w01');
  });

  it('sends Thursday to Sunday only', () => {
    const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
    expect(days.map((d) => isWeeklySendDay(new Date(`${d}T16:17:00Z`)))).toEqual([false, false, false, true, true, true, true]);
  });
});
