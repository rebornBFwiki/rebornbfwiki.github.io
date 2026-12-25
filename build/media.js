// Vignettes et animations du wiki, tirées des packs d'images officiels (téléchargés par build/api.ps1).
//   assets/thumb/<forme>.webp : vignette de chaque forme, chargée à la demande
//   assets/idle/<forme>.webp  : animation d'attente de la forme finale des unités jouables
//   assets/art/<forme>.webp   : première image de l'attente, même cadrage : on passe de l'une à l'autre sans saut
//   assets/atk/<forme>.webp   : animation d'attaque de la même forme
//   data/anim.json            : tailles et point d'ancrage (les pieds), pour superposer les deux sans saut
// Usage : npm i --no-save sharp, puis node build/media.js [--force]
const fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib');
const sharp = require('sharp');
const root = path.join(__dirname, '..'), cache = path.join(os.tmpdir(), 'rebornwiki-api'), force = process.argv.includes('--force');
const newest = (d, re) => fs.readdirSync(d).filter((f) => re.test(f)).map((f) => ({ f: path.join(d, f), t: fs.statSync(path.join(d, f)).mtimeMs })).sort((a, b) => b.t - a.t);
// Lecture d'un zip sans dépendance : table centrale, puis chaque entrée à la demande.
function openZips(files) {
  const map = new Map();
  for (const file of files) {
    const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size, rd = (p, n) => { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, p); return b; };
    const tail = rd(Math.max(0, size - 66000), Math.min(size, 66000)); let e = tail.length - 22; while (e >= 0 && tail.readUInt32LE(e) !== 0x06054b50) e--;
    const cd = rd(tail.readUInt32LE(e + 16), tail.readUInt32LE(e + 12));
    for (let p = 0; p < cd.length && cd.readUInt32LE(p) === 0x02014b50;) {
      const n = cd.readUInt16LE(p + 28), name = cd.toString('utf8', p + 46, p + 46 + n), m = cd.readUInt16LE(p + 10), cs = cd.readUInt32LE(p + 20), off = cd.readUInt32LE(p + 42);
      map.set(name, () => { const h = rd(off, 30), d = rd(off + 30 + h.readUInt16LE(26) + h.readUInt16LE(28), cs); return m ? zlib.inflateRawSync(d) : d; });
      p += 46 + n + cd.readUInt16LE(p + 30) + cd.readUInt16LE(p + 32);
    }
  }
  return map;
}
// Les packs courants : le plus récent de chaque partie.
const pack = (id) => { const seen = new Map(); for (const x of newest(path.join(cache, 'packs'), new RegExp(`^${id}\\.\\d+\\.`))) { const k = path.basename(x.f).split('.')[1]; if (!seen.has(k)) seen.set(k, x.f); } return openZips([...seen.values()]); };
const dir = (d) => { fs.mkdirSync(path.join(root, 'assets', d), { recursive: true }); return path.join(root, 'assets', d); };
const run = async (list, fn, n) => { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); };
(async () => {
  const art = JSON.parse(fs.readFileSync(newest(cache, /^art\..*\.json$/)[0].f)).units;
  const units = JSON.parse(fs.readFileSync(path.join(root, 'data', 'units.json')));
  const thumbs = pack('unit-thumbnails'), T = dir('thumb'); let n = 0;
  await run(art, async (x) => { const o = path.join(T, x.form + '.webp'); if (!force && fs.existsSync(o)) return; const e = thumbs.get(x.thumbnail.path); if (!e) return; await sharp(e()).resize(104, 104, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 84 }).toFile(o); n++; }, 8);
  console.log('vignettes', n);
  const sprites = pack('unit-sprites'), I = dir('idle'), A = dir('atk'), R = dir('art'), meta = {};
  for (const f of fs.readdirSync(R)) if (f.endsWith('.png')) fs.unlinkSync(path.join(R, f)); // anciennes poses en PNG
  const metaFile = path.join(root, 'data', 'anim.json'); if (!force && fs.existsSync(metaFile)) Object.assign(meta, JSON.parse(fs.readFileSync(metaFile)));
  const best = units.filter((u) => u.forms.some((f) => f.leaderSkill)).map((u) => u.forms[u.forms.length - 1].id);
  const by = new Map(art.filter((x) => x.sprite).map((x) => [x.form, x.sprite])); let k = 0; const miss = [];
  await run(best, async (id) => {
    if (!force && meta[id] && fs.existsSync(path.join(I, id + '.webp'))) return;
    const sp = by.get(id); if (!sp || !sprites.get(sp.path)) { miss.push(id); return; }
    const J = JSON.parse(sprites.get(sp.json)().toString()), fr = Object.values(J.frames), tag = (t) => J.meta.frameTags.find((x) => x.name === t), anc = J.meta.anchor || { x: sp.anchorX, y: sp.anchorY };
    const { data, info } = await sharp(sprites.get(sp.path)()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const make = async (t, out, max, q) => {
      const g = tag(t); if (!g) return null; let list = fr.slice(g.from, g.to + 1); if (!list.length) return null;
      // Au plus 24 images : au-delà on en saute une sur deux et on double sa durée.
      let step = 1; while (list.length / step > 24) step++; const dl = []; list = list.filter((f, i) => { if (i % step) { dl[dl.length - 1] += f.duration; return false; } dl.push(f.duration); return true; });
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
      for (const f of list) { const b = f.frame; for (let y = 0; y < b.h; y++) { const r = ((b.y + y) * info.width + b.x) * 4; for (let x = 0; x < b.w; x++) if (data[r + x * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } } }
      if (x1 < 0) return null; const w = x1 - x0 + 1, h = y1 - y0 + 1, buf = Buffer.alloc(w * h * 4 * list.length);
      list.forEach((f, i) => { for (let y = 0; y < h; y++) { const s = ((f.frame.y + y0 + y) * info.width + f.frame.x + x0) * 4; data.copy(buf, (i * h + y) * w * 4, s, s + w * 4); } });
      const s = Math.min(1, max / Math.max(w, h)), W = Math.round(w * s), H = Math.round(h * s);
      // Réduction image par image, puis réassemblage en WebP animé.
      let stack = buf; if (s < 1) stack = Buffer.concat(await Promise.all(list.map((_, i) => sharp(buf.subarray(i * w * h * 4, (i + 1) * w * h * 4), { raw: { width: w, height: h, channels: 4 } }).resize(W, H, { fit: 'fill' }).raw().toBuffer())));
      await sharp(stack, { raw: { width: W, height: H * list.length, channels: 4, pageHeight: H } }).webp({ quality: q, alphaQuality: 70, effort: 3, loop: 0, delay: dl }).toFile(out);
      return [w, h, anc.x - x0, anc.y - y0, dl.reduce((a, x) => a + x, 0)];
    };
    const i = await make('idle', path.join(I, id + '.webp'), 360, 72), a = await make('attack', path.join(A, id + '.webp'), 420, 62);
    if (i) await sharp(path.join(I, id + '.webp'), { pages: 1 }).webp({ quality: 82, alphaQuality: 85 }).toFile(path.join(R, id + '.webp'));
    if (i) { meta[id] = { i, a }; k++; }
  }, 6);
  fs.writeFileSync(metaFile, JSON.stringify(Object.fromEntries(Object.entries(meta).filter(([id]) => best.includes(id)))));
  const mb = (d) => (fs.readdirSync(path.join(root, 'assets', d)).reduce((s, f) => s + fs.statSync(path.join(root, 'assets', d, f)).size, 0) / 1e6).toFixed(1) + ' Mo';
  console.log('animations', k, 'sans sprite', miss.length, '· vignettes', mb('thumb'), '· attente', mb('idle'), '· attaque', mb('atk'));
})();
