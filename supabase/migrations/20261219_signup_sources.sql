-- "Sign-up sources" for /admin/analytics: where players drop between reaching /login and
-- having an account.
--
-- Every in-app link to /login carries ?src=<placement> (packages/core/src/analytics/signup.ts)
-- and the login page stamps it on its funnel events:
--
--   login_viewed               opened /login
--   signup_method_clicked      picked Google / Discord, or first touched the email form
--   signup_submitted           handed off to the provider, or submitted the email form
--   signup_confirmation_sent   email sign-up accepted; a confirmation link is on its way
--   signup_completed           first signed-in load of a brand-new account
--   signup_error               a failed attempt (error code only)
--   login                      an existing account signed in (src attached from 2026-12-19)
--
-- Per app + source, by distinct device. src 'none' is a /login link with no source (typed URL,
-- old bundle); 'unknown' on a completion means the device held no attempt, e.g. a confirmation
-- link opened in a different browser from the one that signed up.
--
-- 'methods' in the result is the same funnel by method (google / discord / email), which is
-- where the email confirmation drop shows: confirmation sent vs completed.
--
-- Both read analytics_events through analytics_events_event_created_idx (event, created_at).

create or replace function public.admin_signup_sources(p_since timestamptz)
returns json
language sql
stable
security definer
set search_path = public
as $$
  with ev as (
    select event,
           coalesce(properties ->> 'app', 'unknown') as app,
           coalesce(nullif(properties ->> 'src', ''), 'none') as src,
           coalesce(nullif(properties ->> 'method', ''), 'unknown') as method,
           properties ->> 'device_id' as device_id
    from analytics_events
    where event in ('login_viewed', 'signup_method_clicked', 'signup_submitted',
                    'signup_confirmation_sent', 'signup_completed', 'signup_error', 'login')
      and created_at >= p_since
      -- login rows from before src was attached would all pile into 'none'
      and (event <> 'login' or properties ? 'src')
  ),
  by_src as (
    select app, src,
           count(distinct device_id) filter (where event = 'login_viewed') as viewed,
           count(distinct device_id) filter (where event = 'signup_method_clicked') as clicked,
           count(distinct device_id) filter (where event = 'signup_submitted') as submitted,
           count(distinct device_id) filter (where event = 'signup_error') as errored,
           count(distinct device_id) filter (where event = 'signup_completed') as completed,
           count(distinct device_id) filter (where event = 'login') as signed_in
    from ev
    group by 1, 2
  ),
  by_method as (
    select app, method,
           count(distinct device_id) filter (where event = 'signup_method_clicked') as clicked,
           count(distinct device_id) filter (where event = 'signup_submitted') as submitted,
           count(distinct device_id) filter (where event = 'signup_confirmation_sent') as confirmation_sent,
           count(distinct device_id) filter (where event = 'signup_error') as errored,
           count(distinct device_id) filter (where event = 'signup_completed') as completed,
           count(distinct device_id) filter (where event = 'login') as signed_in
    from ev
    where event <> 'login_viewed'
    group by 1, 2
  )
  select json_build_object(
    'since', p_since,
    'rows', coalesce((
      select json_agg(json_build_object(
        'app', app,
        'src', src,
        'viewed', viewed,
        'clicked', clicked,
        'submitted', submitted,
        'errored', errored,
        'completed', completed,
        'signedIn', signed_in,
        'pctCompleted', case when viewed > 0 then round(100.0 * completed / viewed, 1) else null end
      ) order by completed desc, viewed desc, app, src)
      from by_src
    ), '[]'::json),
    'methods', coalesce((
      select json_agg(json_build_object(
        'app', app,
        'method', method,
        'clicked', clicked,
        'submitted', submitted,
        'confirmationSent', confirmation_sent,
        'errored', errored,
        'completed', completed,
        'signedIn', signed_in,
        'pctCompleted', case when submitted > 0 then round(100.0 * completed / submitted, 1) else null end
      ) order by completed desc, submitted desc, app, method)
      from by_method
    ), '[]'::json)
  );
$$;

revoke all on function public.admin_signup_sources(timestamptz) from public;
revoke all on function public.admin_signup_sources(timestamptz) from anon;
revoke all on function public.admin_signup_sources(timestamptz) from authenticated;
