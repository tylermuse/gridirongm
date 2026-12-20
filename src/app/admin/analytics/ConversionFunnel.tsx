'use client';

import { Card, SectionHeading } from './ui';

/** admin_paywall_sources (migration 20261213_conversion_funnel). */
export interface PaywallSources {
  since: string;
  rows: {
    app: string;
    from: string;
    viewed: number;
    signupRequired: number;
    started: number;
    completed: number;
    pctCompleted: number | null;
  }[];
}

/** admin_season_signup_test (same migration). Keyed by arm: 'modal' | 'banner'. */
export interface SeasonSignupArm {
  devices: number;
  pctClicked: number;
  pctDismissed: number;
  signedUp24h: number;
  pctSignedUp24h: number;
  paid7d: number;
  matureDevices: number;
  pctReturned7d: number | null;
}
export interface SeasonSignupTest {
  since: string;
  arms: Partial<Record<'modal' | 'banner', SeasonSignupArm>>;
}

/** admin_signup_sources (migration 20261219_signup_sources). Counts are distinct devices. */
export interface SignupSources {
  since: string;
  rows: {
    app: string;
    src: string;
    viewed: number;
    clicked: number;
    submitted: number;
    errored: number;
    completed: number;
    signedIn: number;
    pctCompleted: number | null;
  }[];
  methods: {
    app: string;
    method: string;
    clicked: number;
    submitted: number;
    confirmationSent: number;
    errored: number;
    completed: number;
    signedIn: number;
    pctCompleted: number | null;
  }[];
}

const MIGRATION = 'supabase/migrations/20261213_conversion_funnel.sql';
const SIGNUP_MIGRATION = 'supabase/migrations/20261219_signup_sources.sql';
const APP_LABEL: Record<string, string> = { 'bs-football': 'Football', 'bs-hoops': 'Hoops' };

/**
 * Which upsell sends players to /pricing, and which ones pay. Every in-app
 * /pricing link carries ?from=<placement>; checkout rows are logged on the
 * server so they can't be lost to the redirect to Stripe.
 */
export function PaywallSourcesSection({ data, when }: { data: PaywallSources | null | undefined; when: string }) {
  return (
    <div>
      <SectionHeading
        title="Paywall sources"
        note={<>Which upsell sent players to /pricing, {when}. &ldquo;none&rdquo; is a plain link (marketing pages, typed URL); &ldquo;unknown&rdquo; is a checkout with no source. Tracking started Dec 13.</>}
      />
      <Card>
        {!data ? (
          <p className="text-xs text-gray-400">Needs {MIGRATION}. Run it in the Supabase SQL editor.</p>
        ) : data.rows.length === 0 ? (
          <p className="text-sm text-gray-500">No /pricing views in this window yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-gray-500 border-b border-gray-100">
                  <th className="text-left font-medium pb-2 pr-3">Source</th>
                  <th className="text-left font-medium pb-2 pr-3">App</th>
                  <th className="text-right font-medium pb-2 pr-3" title="Distinct devices that opened /pricing">Viewed</th>
                  <th className="text-right font-medium pb-2 pr-3" title="Signed out: sent to sign up before checkout">Sign-up first</th>
                  <th className="text-right font-medium pb-2 pr-3" title="Users who started a Stripe checkout">Checkout</th>
                  <th className="text-right font-medium pb-2 pr-3" title="Users who completed it (Stripe webhook)">Paid</th>
                  <th className="text-right font-medium pb-2" title="Paid ÷ viewed">Paid / viewed</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map(r => (
                  <tr key={`${r.app}:${r.from}`} className="border-t border-gray-50">
                    <td className="py-1.5 pr-3 font-mono text-xs">{r.from}</td>
                    <td className="py-1.5 pr-3 text-xs text-gray-500">{APP_LABEL[r.app] ?? r.app}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{r.viewed.toLocaleString()}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{r.signupRequired.toLocaleString()}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{r.started.toLocaleString()}</td>
                    <td className={`py-1.5 pr-3 text-right tabular-nums ${r.completed > 0 ? 'font-bold text-emerald-700' : ''}`}>{r.completed.toLocaleString()}</td>
                    <td className="py-1.5 text-right tabular-nums">{r.pctCompleted === null ? '—' : `${r.pctCompleted}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

/**
 * Where players drop between reaching /login and having an account. Every
 * in-app /login link carries ?src=<placement>, and the attempt is remembered
 * on the device so the first signed-in load can say where it started.
 */
export function SignupSourcesSection({ data, when }: { data: SignupSources | null | undefined; when: string }) {
  const th = 'text-right font-medium pb-2 pr-3';
  const td = 'py-1.5 pr-3 text-right tabular-nums';
  const n = (v: number) => v.toLocaleString();
  return (
    <div>
      <SectionHeading
        title="Sign-up sources"
        note={<>Which link sent players to /login, {when}, counted by device. &ldquo;none&rdquo; is a link with no source (typed URL); &ldquo;unknown&rdquo; is a new account with no attempt on its device, such as a confirmation link opened in another browser. Sources with no views skip /login (the season modal&rsquo;s Google button). Tracking started Dec 19.</>}
      />
      <Card>
        {!data ? (
          <p className="text-xs text-gray-400">Needs {SIGNUP_MIGRATION}. Run it in the Supabase SQL editor.</p>
        ) : data.rows.length === 0 ? (
          <p className="text-sm text-gray-500">No /login views in this window yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-gray-500 border-b border-gray-100">
                  <th className="text-left font-medium pb-2 pr-3">Source</th>
                  <th className="text-left font-medium pb-2 pr-3">App</th>
                  <th className={th} title="Devices that opened /login">Viewed</th>
                  <th className={th} title="Picked Google or Discord, or touched the email form">Method clicked</th>
                  <th className={th} title="Handed off to Google / Discord, or submitted the email form">Submitted</th>
                  <th className={th} title="Devices with a failed attempt">Errors</th>
                  <th className={th} title="Existing accounts that signed in">Signed in</th>
                  <th className={th} title="New accounts: first signed-in load">Completed</th>
                  <th className="text-right font-medium pb-2" title="New accounts ÷ viewed">Completed / viewed</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map(r => (
                  <tr key={`${r.app}:${r.src}`} className="border-t border-gray-50">
                    <td className="py-1.5 pr-3 font-mono text-xs">{r.src}</td>
                    <td className="py-1.5 pr-3 text-xs text-gray-500">{APP_LABEL[r.app] ?? r.app}</td>
                    <td className={td}>{n(r.viewed)}</td>
                    <td className={td}>{n(r.clicked)}</td>
                    <td className={td}>{n(r.submitted)}</td>
                    <td className={td}>{n(r.errored)}</td>
                    <td className={td}>{n(r.signedIn)}</td>
                    <td className={`${td} ${r.completed > 0 ? 'font-bold text-emerald-700' : ''}`}>{n(r.completed)}</td>
                    <td className="py-1.5 text-right tabular-nums">{r.pctCompleted === null ? '—' : `${r.pctCompleted}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.methods.length > 0 && (
              <table className="w-full text-sm mt-5">
                <thead>
                  <tr className="text-xs text-gray-500 border-b border-gray-100">
                    <th className="text-left font-medium pb-2 pr-3">Method</th>
                    <th className="text-left font-medium pb-2 pr-3">App</th>
                    <th className={th}>Method clicked</th>
                    <th className={th}>Submitted</th>
                    <th className={th} title="Email only: sign-up accepted, confirmation link sent">Confirmation sent</th>
                    <th className={th}>Errors</th>
                    <th className={th}>Signed in</th>
                    <th className={th}>Completed</th>
                    <th className="text-right font-medium pb-2" title="New accounts ÷ submitted. Submitted includes existing accounts signing in.">Completed / submitted</th>
                  </tr>
                </thead>
                <tbody>
                  {data.methods.map(r => (
                    <tr key={`${r.app}:${r.method}`} className="border-t border-gray-50">
                      <td className="py-1.5 pr-3 font-mono text-xs">{r.method}</td>
                      <td className="py-1.5 pr-3 text-xs text-gray-500">{APP_LABEL[r.app] ?? r.app}</td>
                      <td className={td}>{n(r.clicked)}</td>
                      <td className={td}>{n(r.submitted)}</td>
                      <td className={td}>{r.method === 'email' ? n(r.confirmationSent) : '—'}</td>
                      <td className={td}>{n(r.errored)}</td>
                      <td className={td}>{n(r.signedIn)}</td>
                      <td className={`${td} ${r.completed > 0 ? 'font-bold text-emerald-700' : ''}`}>{n(r.completed)}</td>
                      <td className="py-1.5 text-right tabular-nums">{r.pctCompleted === null ? '—' : `${r.pctCompleted}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

/**
 * Season-end sign-up test (Football, from Dec 13): guests who finish a season
 * get either a centered modal or today's banner. Intent-to-treat by arm.
 */
export function SeasonSignupTestBlock({ data }: { data: SeasonSignupTest | null | undefined }) {
  if (!data) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <p className="text-xs text-gray-400">The season sign-up test needs {MIGRATION}. Run it in the Supabase SQL editor.</p>
      </div>
    );
  }
  const modal = data.arms.modal, banner = data.arms.banner;
  const rows: { label: string; help: string; get: (a: SeasonSignupArm) => string; num: (a: SeasonSignupArm) => number | null }[] = [
    { label: 'Guests enrolled', help: 'saw the season prompt at least once', get: a => a.devices.toLocaleString(), num: () => null },
    { label: 'Signed up within 24h', help: 'the metric: of enrolled guests, from first prompt', get: a => `${a.pctSignedUp24h}% (${a.signedUp24h})`, num: a => a.pctSignedUp24h },
    { label: 'Clicked', help: 'Google, email or the banner button', get: a => `${a.pctClicked}%`, num: a => a.pctClicked },
    { label: 'Dismissed', help: '"Not now"', get: a => `${a.pctDismissed}%`, num: () => null },
    { label: 'Paid within 7 days', help: 'of those who signed up', get: a => String(a.paid7d), num: a => a.paid7d },
    { label: 'Came back 7+ days later', help: 'guests enrolled a week or more ago; watch it does not drop', get: a => (a.pctReturned7d === null ? '—' : `${a.pctReturned7d}% of ${a.matureDevices}`), num: a => a.pctReturned7d },
  ];
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="text-sm font-bold mb-1">Season-end sign-up: modal vs banner</h2>
      <p className="text-xs text-gray-500 mb-3">
        Guests are split 50/50 at their first finished season (from Dec 13). Read it at about 1,000 guests per arm (2–3 weeks).
      </p>
      {!modal && !banner ? <div className="text-sm text-gray-500">No guests in the test yet.</div> : (
        <table className="w-full text-sm">
          <thead><tr className="text-xs text-gray-500"><th className="text-left font-medium pb-2">Metric</th><th className="text-right font-medium pb-2">Modal</th><th className="text-right font-medium pb-2">Banner</th></tr></thead>
          <tbody>
            {rows.map(r => {
              const m = modal ? r.num(modal) : null, b = banner ? r.num(banner) : null;
              const best = m !== null && b !== null && m !== b ? (m > b ? 'modal' : 'banner') : null;
              return (
                <tr key={r.label} className="border-t border-gray-100">
                  <td className="py-1.5">{r.label}<span className="block text-[11px] text-gray-400">{r.help}</span></td>
                  <td className={`py-1.5 text-right tabular-nums ${best === 'modal' ? 'font-bold text-emerald-700' : ''}`}>{modal ? r.get(modal) : '—'}</td>
                  <td className={`py-1.5 text-right tabular-nums ${best === 'banner' ? 'font-bold text-emerald-700' : ''}`}>{banner ? r.get(banner) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
