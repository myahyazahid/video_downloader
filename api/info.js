// Cari semua versi/kualitas video dari sebuah link.
// Balikan JSON: { sources: [{ label, url, size, ref }] }
export const config = { runtime: 'edge' };

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const VID = /\.(mp4|webm|m4v|mov)(\?|$)/i;

// Setting blokir (diisi pemilik lewat Environment Variables di Vercel, pisah koma):
//   BLOCKED_HOSTS = domain yang selalu ditolak, contoh: situsA.com,situsB.net
//   BLOCKED_IPS   = alamat IP pengunjung yang diblokir, contoh: 1.2.3.4,5.6.7.8
const list = (v) => (v || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
function clientIp(req) {
  return (req.headers.get('x-real-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0] || '').trim();
}
function ipBlocked(req) {
  const ip = clientIp(req);
  return !!ip && list(process.env.BLOCKED_IPS).includes(ip.toLowerCase());
}
function hostBlocked(u) {
  return list(process.env.BLOCKED_HOSTS).some(h => u.hostname === h || u.hostname.endsWith('.' + h));
}

function allowedHost(u) {
  if (hostBlocked(u)) return false;
  const allowed = (process.env.ALLOWED_HOSTS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return !allowed.length || allowed.some(h => u.hostname === h || u.hostname.endsWith('.' + h));
}
const attr = (tag, name) => (tag.match(new RegExp(name + '\\s*=\\s*["\']([^"\']*)["\']', 'i')) || [])[1];

function qualityOf(label, url) {
  if (/^\s*\d{3,4}\s*$/.test(label)) return +label;
  let path = ''; try { path = new URL(url).pathname; } catch {}
  const m = (label + ' ' + path).match(/\b(\d{3,4})p\b|_(\d{3,4})p?(?=[_.\-/])/i);
  const q = m ? +(m[1] || m[2]) : 0;
  return q >= 144 && q <= 4320 ? q : 0;
}

function parseSources(html, base) {
  const found = new Map();
  const add = (src, label) => {
    if (!src) return;
    let u; try { u = new URL(src.replace(/&amp;/g, '&'), base); } catch { return; }
    if (!/^https?:$/.test(u.protocol) || found.has(u.href)) return;
    found.set(u.href, { url: u.href, label: (label || '').trim() });
  };
  for (const t of html.match(/<source\b[^>]*>/gi) || []) {
    add(attr(t, 'src') || attr(t, 'data-src'),
        attr(t, 'label') || attr(t, 'title') || attr(t, 'data-quality') || attr(t, 'res') || attr(t, 'size') || attr(t, 'data-res'));
  }
  for (const t of html.match(/<video\b[^>]*>/gi) || []) add(attr(t, 'src') || attr(t, 'data-src'));
  // Pola umum player JS: {file:"...", label:"720p"} atau {src:"...", size:720}
  for (const m of html.matchAll(/["']?(?:file|src)["']?\s*:\s*["']([^"']+\.(?:mp4|webm|m4v|mov)[^"']*)["'][^}]{0,80}?["']?(?:label|quality|size|res)["']?\s*:\s*["']?([\w ]+)/gi)) add(m[1], m[2]);
  if (!found.size) for (const m of html.matchAll(/["']([^"'\s]+\.(?:mp4|webm|m4v|mov)(?:\?[^"'\s]*)?)["']/gi)) add(m[1]);
  return [...found.values()].filter(s => VID.test(new URL(s.url).pathname) || s.label);
}

async function sizeOf(url, ref) {
  try {
    const h = { 'User-Agent': UA, Range: 'bytes=0-0' };
    if (ref) h.Referer = ref;
    const r = await fetch(url, { headers: h, redirect: 'follow' });
    const cr = r.headers.get('content-range');
    const ct = r.headers.get('content-type') || '';
    r.body?.cancel();
    if (!r.ok && r.status !== 206) return { ok: false };
    if (ct.includes('text/html')) return { ok: false };
    return { ok: true, size: cr ? +cr.split('/')[1] || null : +r.headers.get('content-length') || null };
  } catch { return { ok: false }; }
}

export default async function handler(req) {
  if (ipBlocked(req)) return json({ error: 'Akses diblokir oleh pemilik layanan.' }, 403);
  const target = new URL(req.url).searchParams.get('url') || '';
  const ref0 = new URL(req.url).searchParams.get('ref') || '';
  let u;
  try { u = new URL(target); } catch { return json({ error: 'URL tidak valid' }, 400); }
  if (!/^https?:$/.test(u.protocol)) return json({ error: 'Hanya http/https' }, 400);
  if (!allowedHost(u)) return json({ error: 'Situs ini diblokir oleh pemilik layanan: ' + u.hostname }, 403);

  const h = { 'User-Agent': UA, Range: 'bytes=0-0' };
  if (ref0) h.Referer = ref0;
  let r;
  try { r = await fetch(u.href, { headers: h, redirect: 'follow' }); }
  catch (e) { return json({ error: 'Gagal menghubungi sumber: ' + e.message }, 502); }
  if (r.status === 404) return json({ error: 'Tidak ada (404)' }, 404);
  if (!r.ok && r.status !== 206) return json({ error: 'Sumber membalas HTTP ' + r.status }, 502);

  const ct = r.headers.get('content-type') || '';
  if (!ct.includes('text/html')) {
    const cr = r.headers.get('content-range');
    r.body?.cancel();
    return json({ sources: [{ label: 'Asli', url: u.href, ref: ref0, size: cr ? +cr.split('/')[1] || null : null }] });
  }

  const page = r.url || u.href;
  let list = parseSources(await r.text(), page).filter(s => allowedHost(new URL(s.url))).slice(0, 8);
  if (!list.length) return json({ error: 'Video tidak ditemukan di halaman ini' }, 422);

  const sizes = await Promise.all(list.map(s => sizeOf(s.url, page)));
  list = list.map((s, i) => ({ ...s, ...sizes[i], ref: page, q: qualityOf(s.label, s.url) }))
             .filter(s => s.ok)
             .sort((a, b) => b.q - a.q || (b.size || 0) - (a.size || 0))
             .map(({ ok, q, ...s }) => ({ ...s, label: s.label || (q ? q + 'p' : '') }));
  if (!list.length) return json({ error: 'Link video ditemukan tapi tidak bisa diakses' }, 502);
  if (list.length === 1 && !list[0].label) list[0].label = 'Asli';
  list.forEach((s, i) => { if (!s.label) s.label = 'Versi ' + (i + 1); });
  return json({ sources: list });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
