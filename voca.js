/* Supabase 연결: 로그인, 데이터 읽기/쓰기, 파일 올리기 */
(() => {
const BASE = 'https://csgmoppvetzivjdrrbhh.supabase.co';
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNzZ21vcHB2ZXR6aXZqZHJyYmhoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc1Mzc2NzUsImV4cCI6MjExMzExMzY3NX0.2UGvgKoH9prrGrPZ5dreKNzcqJZSsKGd2WlAmnWiWyw';
const TK = 'voca1.token';
const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
let token = null; try { token = localStorage.getItem(TK) } catch {}
let lost = null;
const DK = 'voca1.dev', okDev = v => /^[a-f0-9]{32}$/.test(v || '');
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let dev = null; try { dev = localStorage.getItem(DK) } catch {}
/* 홈 화면 아이콘으로 처음 열렸을 때는 사파리에서 쓰던 기기 표시를 주소에서 이어받는다 */
if (!okDev(dev) && standalone) { const q = new URLSearchParams(location.search).get('d'); if (okDev(q)) dev = q }
if (!okDev(dev)) dev = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
try { localStorage.setItem(DK, dev) } catch {}
try { history.replaceState(null, '', location.pathname + '?d=' + dev) } catch {}
if (isIOS) { const l = document.querySelector('link[rel=manifest]'); l && l.remove() }
const setToken = t => { token = t; try { t ? localStorage.setItem(TK, t) : localStorage.removeItem(TK) } catch {} };

async function rpc(fn, args) {
  const r = await fetch(BASE + '/rest/v1/rpc/' + fn, { method: 'POST', headers: H, body: JSON.stringify(args) });
  const j = await r.json().catch(() => null);
  if (!r.ok) { const e = new Error((j && j.message) || 'net'); e.code = j && j.message; throw e }
  return j;
}
async function api(reqs) {
  if (!token) { const e = new Error('nosession'); e.code = 'nosession'; throw e }
  try { return await rpc('voca_api', { p_token: token, p_reqs: reqs }) }
  catch (e) {
    if (e.code === 'blocked' || e.code === 'nosession') { setToken(null); stop(); lost && lost(e.code) }
    throw e;
  }
}
async function one(req) {
  const r = (await api([req])).res[0];
  if (!r.ok) { const e = new Error(r.e); e.code = r.e; throw e }
  return r.v;
}
const docSnap = (path, v) => ({ exists: !!(v && v.exists), id: path.split('/').pop(), data: () => v.data, metadata: { fromCache: false } });
const colSnap = v => ({ docs: (v || []).map(d => ({ id: d.id, exists: true, data: () => d.data })), metadata: { fromCache: false } });

/* 구독: 바뀐 것만 다시 받아 오는 주기적 확인 */
const subs = []; let timer = null, busy = false, again = false, stopped = false;
function stop() { stopped = true; clearTimeout(timer) }
function soon(ms) { if (stopped) return; clearTimeout(timer); timer = setTimeout(poll, ms) }
async function poll() {
  if (stopped) return;
  if (busy) { again = true; return }
  if (document.hidden || !subs.length) { soon(10000); return }
  busy = true;
  try {
    const list = subs.slice();
    const vers = (await api(list.map(s => ({ op: 'ver', path: s.path })))).res;
    const need = [];
    list.forEach((s, i) => {
      const v = vers[i];
      if (!v.ok) { if (!s.failed) { s.failed = true; s.err && s.err(new Error(v.e)) } return }
      if (s.ver !== v.v) need.push([s, v.v]);
    });
    if (need.length) {
      const res = (await api(need.map(([s]) => ({ op: s.col ? 'list' : 'get', path: s.path })))).res;
      need.forEach(([s, ver], i) => {
        const r = res[i]; if (!r.ok) return;
        s.ver = ver;
        try { s.cb(s.col ? colSnap(r.v) : docSnap(s.path, r.v)) } catch (e) { console.error(e) }
      });
    }
  } catch (e) {}
  busy = false;
  if (again) { again = false; soon(200) } else soon(10000);
}
function sub(path, col, cb, err) {
  const s = { path, col, cb, err, ver: undefined }; subs.push(s); soon(30);
  return () => { const i = subs.indexOf(s); if (i >= 0) subs.splice(i, 1) };
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(50) });

const db = {
  doc: path => ({
    get: async () => docSnap(path, await one({ op: 'get', path })),
    set: async data => { await one({ op: 'set', path, data }); soon(150) },
    delete: async () => { await one({ op: 'del', path }); soon(150) },
    onSnapshot: (cb, err) => sub(path, false, cb, err),
  }),
  collection: path => ({
    get: async () => colSnap(await one({ op: 'list', path })),
    onSnapshot: (cb, err) => sub(path, true, cb, err),
  }),
};

async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    return b && b.size < file.size ? b : file;
  } catch { return file }
}
async function upload(file) {
  if (!token) throw new Error('로그인이 필요해요');
  if (file.size > 20 * 1048576) throw new Error('파일이 너무 커요 (20MB까지)');
  const body = await shrink(file);
  const type = body.type || file.type || 'application/octet-stream';
  const ext = body !== file ? 'jpg' : ((file.name.match(/\.([A-Za-z0-9]{1,5})$/) || [])[1] || 'bin').toLowerCase();
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
  const path = new Date().toISOString().slice(0, 7) + '/' + id + '.' + ext;
  const r = await fetch(BASE + '/storage/v1/object/voca/' + path, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': type, 'x-upsert': 'false' }, body });
  if (!r.ok) throw new Error('파일을 올리지 못했어요');
  return { id: path, url: blobUrl(path), sizeBytes: body.size, contentType: type };
}
const blobUrl = id => BASE + '/storage/v1/object/public/voca/' + String(id).split('/').map(encodeURIComponent).join('/');

window.VOCA = {
  db, api, upload, blobUrl,
  hasToken: () => !!token,
  onLost: f => { lost = f },
  async me() {
    if (!token) return null;
    try { const r = await api([]); return { role: r.role, self: r.self } }
    catch (e) { if (e.code === 'blocked' || e.code === 'nosession') return null; throw e }
  },
  async login(name, d, pin) { const r = d ? await rpc('voca_login3', { p_name: name, p_d: d, p_dev: dev, p_pin: pin || null }) : await rpc('voca_login4', { p_name: name, p_dev: dev, p_pin: pin || null }); if (r.ok) { setToken(r.token); stopped = false } return r },
  async teacherLogin(pw) { const r = await rpc('voca_teacher_login', { p_pw: pw }); if (r.ok) { setToken(r.token); stopped = false } return r },
  async changePw(o, n) { return rpc('voca_teacher_pw', { p_token: token, p_old: o, p_new: n }) },
  app: () => rpc('voca_app', { p_token: token }),
  drop: () => setToken(null),
  top: () => rpc('voca_top', { p_token: token }),
  pinReset: rid => rpc('voca_pin_reset', { p_token: token, p_rid: rid }),
  devReset: rid => rpc('voca_dev_reset', { p_token: token, p_rid: rid }),
  async logout() { try { await rpc('voca_logout', { p_token: token }) } catch {} setToken(null); stop() },
};
})();
