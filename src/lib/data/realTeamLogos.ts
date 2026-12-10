/**
 * Real league logos we no longer show (Dec 2026, trademark risk).
 *
 * The bundled NFL roster files used to carry these as team imgURLs. They are
 * stripped from the files now, but leagues saved before that still store them
 * as team.logoUrl, so every logo renderer filters through safeTeamLogoUrl().
 * Teams then fall back to the bundled original icons / abbreviation badge.
 * Other URLs (e.g. a player's own imported FBGM league art) still render.
 */
const BLOCKED = new Set<string>([
  'https://cdn.discordapp.com/attachments/648620434601803781/805218298530365480/image-removebg-preview.png',
  'https://cdn.discordapp.com/attachments/893904081037447261/938539813437603870/Washington_Commanders_logo.png',
  'https://i.imgur.com/1MIDoQh.png',
  'https://i.imgur.com/1ib1Fpw.png',
  'https://i.imgur.com/3zfySIe.png',
  'https://i.imgur.com/4Ash5sK.png',
  'https://i.imgur.com/55UsF9l.png',
  'https://i.imgur.com/6Tu5610.png',
  'https://i.imgur.com/6iBrIMc.png',
  'https://i.imgur.com/7ZzDoR5.png',
  'https://i.imgur.com/Bo5NUNo.png',
  'https://i.imgur.com/ByQu8Pt.png',
  'https://i.imgur.com/HpPbINR.png',
  'https://i.imgur.com/IZUTafr.png',
  'https://i.imgur.com/NCVIKV1.png',
  'https://i.imgur.com/NMUCkji.png',
  'https://i.imgur.com/SK3ugYm.png',
  'https://i.imgur.com/UO9QKcQ.png',
  'https://i.imgur.com/UqY4PNA.png',
  'https://i.imgur.com/Uwgf4yw.png',
  'https://i.imgur.com/YieB7tM.png',
  'https://i.imgur.com/Yjc9Viy.png',
  'https://i.imgur.com/ZM4LtGZ.png',
  'https://i.imgur.com/d14N94r.png',
  'https://i.imgur.com/dgvg5Da.png',
  'https://i.imgur.com/g4YfUav.png',
  'https://i.imgur.com/idCbHe3.png',
  'https://i.imgur.com/mFr9M6z.png',
  'https://i.imgur.com/pFWZVFL.png',
  'https://i.imgur.com/rirv5xn.pnghttps://i.imgur.com/rirv5xn.png',
  'https://i.imgur.com/rmtcetb.png',
  'https://i.imgur.com/tDKz3n0.png',
  'https://i.imgur.com/tfRfSpQ.png',
  'https://i.imgur.com/wfkAZqW.png',
  'https://i.imgur.com/zdfGLVi.png',
  'https://static.nfl.com/static/site/img/logos/svg/teams/MIN.svg',
]);

export function safeTeamLogoUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  return BLOCKED.has(url) ? undefined : url;
}
