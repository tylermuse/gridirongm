// Which recorded frames the 3D scene plays, back to back at 30 fps (see rec3d.mjs). Recorded with:
//   node rec3d.mjs bomb_chase low '{"kind":"complete","depth":"deep","yards":44}' 31
//   node rec3d.mjs td_bcast broadcast '{"kind":"run","yards":36,"gap":7}' 64
window.SHOTS=[{dir:'v3d/frames/bomb_chase',from:36,n:92},{dir:'v3d/frames/td_bcast',from:84,n:82}];
