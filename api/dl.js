// Proxy download: ambil video dari URL sumber, kirim ke HP sebagai "attachment"
// supaya browser langsung mengunduh, bukan memutar.
// Kalau URL ternyata halaman pemutar (HTML), cari <source>/<video src> di dalamnya.
export const config = { runtime: 'edge' };

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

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

function findVideo(html, base) {
  const pats = [
    /<source[^>]+src\s*=\s*["']([^"']+)["']/i,
    /<video[^>]+src\s*=\s*["']([^"']+)["']/i,
    /["']([^"'\s]+\.(?:mp4|webm|m4v|mov)(?:\?[^"'\s]*)?)["']/i,
  ];
  for (const p of pats) {
    const m = html.match(p);
    if (m) { try { return new URL(m[1].replace(/&amp;/g, '&'), base); } catch {} }
  }
  return null;
}

export default async function handler(req) {
  const { searchParams } = new URL(req.url);
  const target = searchParams.get('url') || '';
  let referer = searchParams.get('ref') || '';
  const inline = searchParams.get('inline') === '1';  // untuk diputar di halaman, bukan diunduh
  if (ipBlocked(req)) return text('Akses diblokir oleh pemilik layanan.', 403);

  let u;
  try { u = new URL(target); } catch { return text('URL tidak valid', 400); }
  if (!/^https?:$/.test(u.protocol)) return text('Hanya http/https', 400);
  if (!allowedHost(u)) return text('Situs ini diblokir oleh pemilik layanan: ' + u.hostname, 403);

  const range = req.headers.get('range');
  const get = (url, ref, withRange) => {
    const h = { 'User-Agent': UA, 'Accept': '*/*' };
    if (ref) { h['Referer'] = ref; h['Origin'] = new URL(ref).origin; }
    if (withRange && range) h['Range'] = range;
    return fetch(url, { headers: h, redirect: 'follow' });
  };

  let up;
  try { up = await get(u.toString(), referer, true); }
  catch (e) { return text('Gagal menghubungi sumber: ' + e.message, 502); }
  if (!up.ok && up.status !== 206) return text('Sumber membalas HTTP ' + up.status, up.status);

  // Halaman pemutar? Ambil link video aslinya (maks 2 lapis).
  for (let hop = 0; hop < 2 && (up.headers.get('content-type') || '').includes('text/html'); hop++) {
    const page = up.url || u.toString();
    const vid = findVideo(await up.text(), page);
    if (!vid) return text('Link ini halaman web, dan link videonya tidak ditemukan di dalamnya.', 422);
    if (!allowedHost(vid)) return text('Situs video ini diblokir oleh pemilik layanan: ' + vid.hostname, 403);
    u = vid; referer = page;
    try { up = await get(u.toString(), referer, true); }
    catch (e) { return text('Gagal mengambil video: ' + e.message, 502); }
    if (!up.ok && up.status !== 206) return text('Video membalas HTTP ' + up.status, up.status);
  }
  if ((up.headers.get('content-type') || '').includes('text/html')) return text('Video tidak ditemukan.', 422);

  const name = decodeURIComponent(u.pathname.split('/').pop() || 'video.mp4').replace(/["\\\r\n]/g, '') || 'video.mp4';
  const out = new Headers({
    'Content-Type': (/octet-stream/.test(up.headers.get('content-type') || 'x') || !up.headers.get('content-type')) && /\.(mp4|m4v)$/i.test(name) ? 'video/mp4' : (up.headers.get('content-type') || 'application/octet-stream'),
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Cache-Control': 'no-store',
  });
  for (const h of ['content-length', 'content-range', 'accept-ranges']) {
    const v = up.headers.get(h); if (v) out.set(h, v);
  }
  return new Response(up.body, { status: up.status, headers: out });
}

function text(msg, status) {
  return new Response(msg, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
