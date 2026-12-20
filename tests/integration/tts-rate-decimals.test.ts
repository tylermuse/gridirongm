/**
 * TTS reads ".500" as "point five zero zero". The shared speakRateDecimals
 * helper (wired into every Hoops + Football speech normalizer) turns bare
 * three-digit rate decimals into the broadcast reading.
 */
import { describe, it, expect } from 'vitest';
import { speakRateDecimals } from '@bs/core/speech';
import { normalizeTtsText as footballTts } from '@/lib/spotlight/tts';
import { normalizeTtsText as hoopsPodcastTts } from '@/../apps/bs-basketball/src/lib/show/podcastScript';
import { normalizeTtsText as hoopsShowTts } from '@/../apps/bs-basketball/src/lib/videoShow/tts';

describe('speakRateDecimals', () => {
  it('reads win-percentage style decimals the way a broadcaster does', () => {
    expect(speakRateDecimals('They finished .500 and you say it like a filing category.'))
      .toBe('They finished five hundred and you say it like a filing category.');
    expect(speakRateDecimals('a 0.500 team')).toBe('a five hundred team');
    expect(speakRateDecimals('.625')).toBe('six twenty-five');
    expect(speakRateDecimals('.405 from deep')).toBe('four oh five from deep');
    expect(speakRateDecimals('.317')).toBe('three seventeen');
    expect(speakRateDecimals('.640,')).toBe('six forty,');
    expect(speakRateDecimals('playing .500.')).toBe('playing five hundred.');
    expect(speakRateDecimals('(.750)')).toBe('(seven fifty)');
  });

  it('leaves other numbers alone', () => {
    for (const s of ['4.250 yards', '$1.500M', '12.5 points', '.50', '.5000', '.075', '1.000', 'v2.500', '.385%', '27.3 PPG']) {
      expect(speakRateDecimals(s)).toBe(s);
    }
  });
});

describe('speech normalizers', () => {
  it.each([
    ['football spotlight', footballTts],
    ['hoops podcast', hoopsPodcastTts],
    ['hoops video show', hoopsShowTts],
  ])('%s says "five hundred"', (_name, normalize) => {
    const out = normalize('They finished .500 this year.');
    expect(out).toContain('five hundred');
    expect(out).not.toContain('.500');
  });
});
