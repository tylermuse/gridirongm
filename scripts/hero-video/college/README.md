# BS College Football hero video

`apps/bs-college-football/public/videos/hero-desktop.mp4` (1600x900) and `hero-mobile.mp4` (900x900): the same looping
motion piece as BS Football's (`scripts/hero-video/`), with College screens. Same scenes, timing and styling, so the two
front pages match. Shown by `apps/bs-college-football/src/components/home/HeroVideo.tsx`.

Scenes (`motion.html`): Live Coach → the 3D sim → transfer portal → NIL money → recruiting board → end card.

## Pieces
- `motion.html`: the animation. Preview: open `motion.html?mode=wide` or `?mode=square` (needs the 3D frames, below).
  Text is Inter from Google Fonts, so render while online.
- `render.mjs wide|square`: renders `motion-<mode>-master.mp4` (1920x1080 / 1080x1080) frame by frame.
  `--stills 2.2,5.0` writes preview frames to `stills/`.
- `assets/`: 3x PNG cut-outs + `sizes.js` (each PNG's size / 3). `firstdown.png` is BS Football's (the shared field's banner).
- `capture.mjs league nil live week rec portal`: re-captures the cut-outs from a throwaway guest league (Michigan by
  default) in a headless Chrome profile kept in `.work/`. Run the steps in that order; `portal` sims a whole season.
  Delete `.work/` to start a new league.
- `rec3d.mjs <name> <cam> '<result json>' [fieldPos]`: records a 3D play with a virtual clock into `v3d/frames/<name>/`
  (not committed). `shots.js` lists which frames are used; the two takes in the video are in the file's header comment.
  Every take plays out differently, so look at the frames and adjust `shots.js` after recording.
  Its two teams are set at the top of the file: keep them the same as the game on the scoreboard cut-out.

`capture.mjs` and `rec3d.mjs` read the app at `BASE` (default `http://localhost:3000`): run `next dev` in
`apps/bs-college-football` first (the 3D page is `public/chase-cam`, copied in by the app's `sync-chase-cam` step).

## Encode for the web
    V=../../../apps/bs-college-football/public/videos
    ffmpeg -i motion-wide-master.mp4 -an -vf scale=1600:900 -c:v libx264 -crf 28 -preset slow -pix_fmt yuv420p -movflags +faststart $V/hero-desktop.mp4
    ffmpeg -i motion-square-master.mp4 -an -vf scale=900:900 -c:v libx264 -crf 28 -preset slow -pix_fmt yuv420p -movflags +faststart $V/hero-mobile.mp4
    ffmpeg -ss 2.2 -i motion-wide-master.mp4 -frames:v 1 -q:v 3 -vf scale=1600:900 $V/hero-desktop-poster.jpg
    ffmpeg -ss 2.2 -i motion-square-master.mp4 -frames:v 1 -q:v 3 -vf scale=900:900 $V/hero-mobile-poster.jpg

Needs Node, `playwright-core` (or `PLAYWRIGHT_CORE=<its folder>`), Chrome (`CHROME_PATH`) and ffmpeg.
