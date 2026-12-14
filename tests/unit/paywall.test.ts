import { describe, it, expect } from 'vitest';
import { pricingHref, sanitizePaywallFrom, paywallFromParam } from '@bs/core/analytics/paywall';

describe('pricingHref', () => {
  it('tags the link with its source', () => {
    expect(pricingHref('sidebar')).toBe('/pricing?from=sidebar');
  });

  it('keeps extra params', () => {
    expect(pricingHref('ad_slot', { intent: 'checkout' })).toBe('/pricing?from=ad_slot&intent=checkout');
  });

  it('normalises a dynamic suffix to a valid slug', () => {
    expect(pricingHref('sim3d_cap_out')).toBe('/pricing?from=sim3d_cap_out');
    expect(pricingHref('court_cam_Game-End')).toBe('/pricing?from=court_cam_game_end');
    expect(sanitizePaywallFrom(new URL(pricingHref('x'.repeat(60)), 'https://a.b').searchParams.get('from'))).toBe('x'.repeat(40));
  });
});

describe('from validation', () => {
  it('accepts short lowercase slugs', () => {
    expect(sanitizePaywallFrom('sim3d_q1')).toBe('sim3d_q1');
    expect(sanitizePaywallFrom('a'.repeat(40))).toBe('a'.repeat(40));
  });

  it('turns anything else into unknown', () => {
    for (const bad of [undefined, null, 42, '', 'Sidebar', 'a b', 'x;drop', 'a'.repeat(41), { from: 'x' }]) {
      expect(sanitizePaywallFrom(bad)).toBe('unknown');
    }
  });

  it('reads ?from= on /pricing as none when missing', () => {
    expect(paywallFromParam(null)).toBe('none');
    expect(paywallFromParam('')).toBe('none');
    expect(paywallFromParam('home_intro')).toBe('home_intro');
    expect(paywallFromParam('<script>')).toBe('unknown');
  });
});
