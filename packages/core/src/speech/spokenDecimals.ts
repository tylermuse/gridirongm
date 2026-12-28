/**
 * Sports-style reading of three-digit rate decimals for TTS.
 *
 * A TTS engine reads ".500" literally ("point five zero zero"). On a
 * broadcast a winning percentage, batting-style average or shooting split
 * is read as a whole number: ".500" is "five hundred", ".625" is
 * "six twenty-five", ".405" is "four oh five". Pure, client-safe.
 *
 * Only bare ".ddd" / "0.ddd" values are touched. "4.250", "$1.500M",
 * version-like "v2.500" and leading-zero values like ".075" are left alone.
 */

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function twoDigitWords(n: number): string {
  if (n < 20) return ONES[n];
  const ones = n % 10;
  return ones === 0 ? TENS[Math.floor(n / 10)] : `${TENS[Math.floor(n / 10)]}-${ONES[ones]}`;
}

export function speakRateDecimals(text: string): string {
  // The character before the value is captured and put back, not checked with
  // a lookbehind: Safari before 16.4 can't parse one.
  return text.replace(/(^|[^\w.$])0?\.([1-9])(\d)(\d)(?![\d%])/g, (_m, pre: string, h: string, t: string, o: string) => {
    const hundreds = ONES[Number(h)];
    const rest = Number(t + o);
    if (rest === 0) return `${pre}${hundreds} hundred`;
    if (rest < 10) return `${pre}${hundreds} oh ${ONES[rest]}`;
    return `${pre}${hundreds} ${twoDigitWords(rest)}`;
  });
}
