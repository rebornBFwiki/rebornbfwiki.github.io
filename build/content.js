// Récupère le contenu public du jeu qui n'est pas dans la Data API : monde des quêtes, guide, Frontier Hunter, noms français.
// Usage : node build/content.js <dossier de travail>
// Écrit dans ce dossier : les fichiers de contenu, world.merged.json, fr-items.js ; et dans le dépôt : data/guide.json, build/fr-names.tsv.
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const dir = path.resolve(process.argv[2] || path.join(require('os').tmpdir(), 'rebornwiki-content'));
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'js'), { recursive: true });
const UA = { headers: { 'User-Agent': 'RebornWiki/1.0 (fan wiki)' } };
const get = async (u) => { const r = await fetch(u, UA); if (!r.ok) throw new Error(r.status + ' ' + u); return r.text(); };
const pool = async (list, fn, n = 8) => { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); };
(async () => {
  // 1. Scripts des pages du jeu, et hôte des fichiers.
  const chunks = new Set(); let host = null;
  for (const page of ['home', 'battle', 'units', 'missions/exchange']) {
    const h = await get('https://rebornbf.com/' + page).catch(() => '');
    for (const m of h.matchAll(/(https:\/\/[^"'\\\s]+)?\/_next\/(static\/chunks\/[A-Za-z0-9_.\-\/]+\.js)/g)) { if (m[1]) host = host || m[1]; chunks.add(m[2]); }
  }
  host = host || 'https://assets.rebornbf.com';
  const js = new Map();
  await pool(chunks, async (c) => { const t = await get(`${host}/_next/${c}`).catch(() => ''); js.set(c, t); fs.writeFileSync(path.join(dir, 'js', path.basename(c)), t); });
  const all = [...js.values()];
  // 2. Manifeste de contenu : « "nom": "/assets/content/….json" ».
  const files = {};
  for (const s of all) for (const x of s.replace(/\\"/g, '"').matchAll(/"([A-Za-z0-9_-]+)":\s*"(\/assets\/content\/[^"]+\.json)"/g)) files[x[1]] = x[2];
  if (!files.worldIndex) throw new Error('manifeste de contenu introuvable');
  await pool(Object.values(files), async (f) => fs.writeFileSync(path.join(dir, path.basename(f)), await get(host + f)));
  // 3. Textes français : table « contentText » (items, places…) → module → fichier.
  const fr = {};
  for (const s of all) for (const x of s.matchAll(/([a-zA-Z]+):\{fr:\(\)=>e\.A\((\d+)\)/g)) fr[x[1]] = x[2];
  const dict = async (kind) => {
    for (const s of all) { const m = s.match(new RegExp(`${fr[kind]},[a-z]=>\\{[a-z]\\.v\\([a-z]=>Promise\\.all\\(\\["(static/chunks/[^"]+)"`)); if (m) return get(`${host}/_next/${m[1]}`); }
    return null;
  };
  const items = await dict('items'), places = await dict('places');
  if (items) fs.writeFileSync(path.join(dir, 'fr-items.js'), items);
  if (places) {
    const a = places.indexOf("JSON.parse('") + 12, o = JSON.parse(places.slice(a, places.lastIndexOf("')")).replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
    const rows = Object.entries(o).filter(([k]) => /^(area|dungeon|mission)\.[^.]+\.name$/.test(k)).map(([k, v]) => k.replace(/\.name$/, '') + '\t' + v);
    fs.writeFileSync(path.join(root, 'build', 'fr-names.tsv'), rows.join('\n') + '\n');
    console.log('noms français :', rows.length);
  }
  // 4. Calendrier officiel (raids en rotation, saisons, événements) : données incluses dans la page.
  const cal = (await get('https://rebornbf.com/community/calendar')).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  const c0 = cal.indexOf('{"raids":{"anchor"');
  if (c0 >= 0) { let d = 0, q = false, i = c0; for (; i < cal.length; i++) { const ch = cal[i]; if (q) { if (ch === '\\') i++; else if (ch === '"') q = false; } else if (ch === '"') q = true; else if (ch === '{') d++; else if (ch === '}' && !--d) break; }
    const ev = JSON.parse(cal.slice(c0, i + 1)); fs.writeFileSync(path.join(root, 'data', 'events.json'), JSON.stringify(ev)); console.log('calendrier :', (ev.fixed || []).length, 'événements'); }
  if (files.guide) fs.copyFileSync(path.join(dir, path.basename(files.guide)), path.join(root, 'data', 'guide.json'));
  console.log('hôte', host, '· scripts', js.size, '· fichiers', Object.keys(files).length, '·', Object.keys(files).filter((k) => !/^\d+$/.test(k)).join(', '));
  console.log(execFileSync(process.execPath, [path.join(__dirname, 'world-merge.js'), dir]).toString().trim());
})().catch((e) => { console.error('ÉCHEC', e.message); process.exit(1); });
