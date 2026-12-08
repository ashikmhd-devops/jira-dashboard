// Converts the V3 prototype's embedded digitised samples into a match JSON (dense, no resampling => peaks/troughs kept).
// usage: node scripts/import-v3.mjs reference/v3-prototype.html public/matches/barca-mci-2026-12-08.json
import fs from 'node:fs';
const [src, dst] = process.argv.slice(2);
const html = fs.readFileSync(src, 'utf8');
const m = html.match(/const data=(\{.*?\});const v=/s);
const d = JSON.parse(m[1]);
const N = d.samples.length, hf = d.halftime_fraction;
const graphPoints = d.samples.map((value, k) => {
  const fr = k / (N - 1);
  return fr <= hf ? { minute: +(fr / hf * 45).toFixed(3), half: 1, value } : { minute: +(45 + (fr - hf) / (1 - hf) * 45).toFixed(3), half: 2, value };
});
const out = {
  verified: false,
  meta: {
    home: { name: 'Barcelona', short: 'BAR', color: '#ff2fb0' },
    away: { name: 'Manchester City', short: 'MCI', color: '#33d6ff' },
    date: '8 December 2026',
    competition: 'UCL MD6',
    brand: 'TOTAL FOOTBALL TACTICS',
    title: 'THE MOMENTUM SHIFT'
  },
  momentum: { source: d.source, units: d.units, note: 'Digitised from a Sofascore chart; stoppage time compressed. Positive = home, negative = away.', scale: 100, graphPoints },
  goals: [
    { minute: 34, team: 'home', scorer: 'Fermín López', tag: 'THE OPENER' },
    { minute: 73, team: 'away', scorer: 'Erling Haaland', tag: 'THE EQUALISER' },
    { minute: 78, team: 'home', scorer: 'Raphinha', tag: 'THE WINNER' }
  ],
  stats: { halftime: [], fulltime: [] }
};
fs.writeFileSync(dst, JSON.stringify(out));
console.log('wrote', dst, graphPoints.length, 'points, H1 points', graphPoints.filter(p => p.half === 1).length);
