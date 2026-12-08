'use strict';
const $  = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const BLN  = ['Jan','Feb','Mar','Apr','Mei','Juni','Juli','Agust','Sept','Okt','Nov','Des'];
const BLN_FULL = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const HARI = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const pd   = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); };
const iso  = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

// FIX #4 & #2: Penulisan angka 01-09 untuk tanggal dan durasi hari
const pad0 = n => String(n).padStart(2,'0');
const fday = pad0;
const fd   = d => `${pad0(d.getDate())} ${BLN[d.getMonth()]} ${d.getFullYear()}`;
const esc  = s => String(s||'').replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

// Logo Data URI (kebal CORS / tainted canvas pada file:///)
const LOGO_SRC = (typeof LOGO_PNG !== 'undefined' && LOGO_PNG) ? LOGO_PNG : 'logo.png';

/* ------------------------------------------------------------------ IndexedDB */
const idb = new Promise(r => {
  const q = indexedDB.open('bakl', 1);
  q.onupgradeneeded = () => {
    q.result.createObjectStore('docs', {keyPath:'id'});
    q.result.createObjectStore('kv');
  };
  q.onsuccess = () => r(q.result);
});
const tx     = async(s,m,f) => { const d=await idb; return new Promise((res,rej)=>{ const t=d.transaction(s,m),o=f(t.objectStore(s)); t.oncomplete=()=>res(o.result); t.onerror=rej; }); };
const kvGet  = k     => tx('kv','readonly',  s=>s.get(k));
const kvSet  = (k,v) => tx('kv','readwrite', s=>s.put(v,k));
const idbPut = d     => tx('docs','readwrite',s=>s.put(d));
const idbAll = ()    => tx('docs','readonly', s=>s.getAll());
const idbDel = id    => tx('docs','readwrite',s=>s.delete(id));

/* ------------------------------------------------------------------ Cloud Database Sync (Supabase) */
// Isi URL & Anon Key di sini jika ingin semua perangkat otomatis terhubung tanpa input manual
const CLOUD_DEFAULT = {
  url: 'https://hyhkilsfupagsrhdrmae.supabase.co',
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh5aGtpbHNmdXBhZ3NyaGRybWFlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxOTA2MzEsImV4cCI6MjExMTc2NjYzMX0.0__af7qDauH_fgRskynRfFW9xu-QOPkqDZidPvdg15I'
};

function getCloudCfg() {
  if (CLOUD_DEFAULT.url && CLOUD_DEFAULT.anonKey) return CLOUD_DEFAULT;
  try {
    const saved = JSON.parse(localStorage.getItem('bakl_cloud') || 'null');
    if (saved?.url && saved?.anonKey) return saved;
  } catch (e) {}
  return null;
}

function setCloudBadge(state, text) {
  const b = $('#cloudStatusBadge');
  if (b) {
    b.textContent = text;
    b.className = 'badge ' + (state === 'ok' ? 'badge-edit' : 'badge-buat');
  }
  const dot = $('#sidebarCloudDot');
  const title = $('#sidebarCloudTitle');
  const sub = $('#sidebarCloudSub');
  if (dot) dot.classList.toggle('ok', state === 'ok');
  if (title) title.textContent = state === 'ok' ? 'Terhubung ke Cloud' : 'Penyimpanan Lokal';
  if (sub) sub.textContent = state === 'ok' ? 'Sinkronisasi aktif' : 'Klik Setting untuk Cloud';
}

const toAuthEmail = u => `${String(u||'').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '_')}@bakl.iconplus.app`;
const getAuthToken = () => sessionStorage.getItem('bakl_jwt') || '';
function setAuthTokens(access, refresh) {
  if (access) sessionStorage.setItem('bakl_jwt', access);
  if (refresh) sessionStorage.setItem('bakl_refresh', refresh);
}
function clearAuthTokens() {
  sessionStorage.removeItem('bakl_jwt');
  sessionStorage.removeItem('bakl_refresh');
}

async function supaAuthReq(endpoint, body, bearerToken = null, method = 'POST') {
  const cfg = getCloudCfg();
  if (!cfg) return null;
  const base = cfg.url.replace(/\/+$/, '');
  const res = await fetch(`${base}/auth/v1/${endpoint}`, {
    method,
    headers: {
      'apikey': cfg.anonKey,
      'Authorization': `Bearer ${bearerToken || cfg.anonKey}`,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error_description || data.msg || `Auth HTTP ${res.status}`);
  return data;
}

async function refreshAuthToken() {
  const ref = sessionStorage.getItem('bakl_refresh');
  if (!ref) return false;
  try {
    const data = await supaAuthReq('token?grant_type=refresh_token', { refresh_token: ref });
    if (data?.access_token) {
      setAuthTokens(data.access_token, data.refresh_token);
      return true;
    }
  } catch (e) {}
  return false;
}

async function cloudReq(path, opts = {}, _retried = false) {
  const cfg = getCloudCfg();
  if (!cfg) return null;
  const base = cfg.url.replace(/\/+$/, '');
  const token = getAuthToken() || cfg.anonKey;
  const res = await fetch(`${base}/rest/v1/${path}`, {
    ...opts,
    headers: {
      'apikey': cfg.anonKey,
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {})
    }
  });
  if (res.status === 401 && !_retried && await refreshAuthToken()) {
    return cloudReq(path, opts, true);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (res.status === 204) return null;
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

async function docPut(d) {
  await idbPut(d);
  const cfg = getCloudCfg();
  if (!cfg) return;
  try {
    const payload = { ...d };
    delete payload.pdf;
    await cloudReq('bakl_docs', {
      method: 'POST',
      headers: { 'Prefer': 'resolution=merge-duplicates' },
      body: JSON.stringify({
        id: d.id,
        updated: d.updated || Date.now(),
        data: payload
      })
    });
    setCloudBadge('ok', '☁️ Cloud Tersinkron');
  } catch (err) {
    console.warn('Cloud docPut error:', err);
    setCloudBadge('warn', '⚠️ Tersimpan Lokal (Cloud gagal)');
  }
}

async function docAll() {
  const local = await idbAll();
  const cfg = getCloudCfg();
  if (!cfg) {
    setCloudBadge('local', '💾 Penyimpanan Lokal');
    return local;
  }
  try {
    const rows = await cloudReq('bakl_docs?select=id,updated,data&order=updated.desc');
    const byId = new Map();
    const localMap = new Map(local.map(d => [d.id, d]));
    const cloudIds = new Set();

    for (const r of (rows || [])) {
      if (String(r.id).startsWith('__user__') || String(r.id).startsWith('__sig__')) continue;
      const doc = r.data || {};
      doc.id = r.id;
      doc.updated = r.updated || doc.updated || 0;
      cloudIds.add(doc.id);
      const cur = localMap.get(doc.id);
      if (cur?.pdf && !doc.pdf) doc.pdf = cur.pdf;
      byId.set(doc.id, doc);
      if (!cur || doc.updated > (cur.updated || 0)) {
        await idbPut(doc);
      }
    }

    // Jika dokumen dihapus dari Cloud di perangkat lain, hapus juga dari cache lokal
    for (const l of local) {
      if (!String(l.id).startsWith('__') && !cloudIds.has(l.id)) {
        await idbDel(l.id);
      }
    }

    setCloudBadge('ok', '☁️ Cloud Tersinkron');
    return [...byId.values()];
  } catch (err) {
    console.warn('Cloud docAll error:', err);
    setCloudBadge('warn', '⚠️ Offline (Mode Lokal)');
    return local.filter(d => !String(d.id).startsWith('__'));
  }
}

async function docDel(id) {
  await idbDel(id);
  const cfg = getCloudCfg();
  if (!cfg) return;
  try {
    await cloudReq(`bakl_docs?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (err) {
    console.warn('Cloud docDel error:', err);
    alert('Gagal menghapus dari Cloud: ' + err.message);
  }
}

/* Realtime Cloud Auto-Sync (polling ringan id & updated tiap 4 detik + saat tab aktif) */
let _lastCloudSig = null;
let _cloudSyncBusy = false;
async function syncCloudLive() {
  if (_cloudSyncBusy) return;
  if ($('#app')?.classList.contains('hidden')) return;
  if (document.visibilityState !== 'visible') return;
  if (!getCloudCfg()) return;
  _cloudSyncBusy = true;
  try {
    // Cek live apakah akun non-admin dinonaktifkan oleh admincorpoPDL
    if (!isMainAdminUser() && curUser()) {
      const uCheck = await cloudGetUser(curUser());
      if (uCheck && uCheck.active === false) {
        alert('Akun Anda telah dinonaktifkan oleh Admin.');
        sessionStorage.removeItem('bakl_s');
        sessionStorage.removeItem('bakl_role');
        location.reload();
        return;
      }
    }
    const rows = await cloudReq('bakl_docs?select=id,updated&order=updated.desc');
    const docRows = (rows || []).filter(r => !String(r.id).startsWith('__user__') && !String(r.id).startsWith('__sig__'));
    const sig = docRows.map(r => `${r.id}:${r.updated}`).join('|');
    if (_lastCloudSig !== null && sig !== _lastCloudSig) {
      _lastCloudSig = sig;
      if (!$('#t-db')?.classList.contains('hidden')) await renderDB();
      else if (!$('#t-dash')?.classList.contains('hidden')) await renderDashboard();
      else await docAll();
    } else if (_lastCloudSig === null) {
      _lastCloudSig = sig;
    }
  } catch (e) {
    // Abaikan error sementara saat polling
  } finally {
    _cloudSyncBusy = false;
  }
}
setInterval(syncCloudLive, 4000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') syncCloudLive();
});
window.addEventListener('focus', syncCloudLive);

/* Cloud Settings Modal Handlers */
$('#btnCloudCfg')?.addEventListener('click', () => {
  const cfg = getCloudCfg() || { url: '', anonKey: '' };
  if ($('#cloudUrl')) $('#cloudUrl').value = cfg.url || '';
  if ($('#cloudKey')) $('#cloudKey').value = cfg.anonKey || '';
  if ($('#cloudMsg')) $('#cloudMsg').textContent = '';
  $('#cloudModal')?.classList.remove('hidden');
});
$('#btnCloseCloud')?.addEventListener('click', () => $('#cloudModal')?.classList.add('hidden'));
$('#btnCancelCloud')?.addEventListener('click', () => $('#cloudModal')?.classList.add('hidden'));

$('#btnSaveCloud')?.addEventListener('click', async () => {
  const url = ($('#cloudUrl')?.value || '').trim().replace(/\/+$/, '');
  const anonKey = ($('#cloudKey')?.value || '').trim();
  const msg = $('#cloudMsg');
  if (!url || !anonKey) {
    localStorage.removeItem('bakl_cloud');
    setCloudBadge('local', '💾 Penyimpanan Lokal');
    $('#cloudModal')?.classList.add('hidden');
    renderDB();
    return;
  }
  if (msg) msg.textContent = '⏳ Menguji koneksi ke Supabase…';
  localStorage.setItem('bakl_cloud', JSON.stringify({ url, anonKey }));
  try {
    await cloudReq('bakl_docs?select=id&limit=1');
    if (msg) msg.innerHTML = '<span class="ok">✓ Terhubung ke Supabase!</span>';
    await renderDB();
    await renderDashboard();
    setTimeout(() => $('#cloudModal')?.classList.add('hidden'), 700);
  } catch (err) {
    if (msg) msg.innerHTML = `<span class="err">Gagal terhubung (${esc(err.message)}). Pastikan URL, Key, dan tabel bakl_docs sudah dibuat.</span>`;
  }
});

$('#btnCloudPushLocal')?.addEventListener('click', async () => {
  const cfg = getCloudCfg();
  const msg = $('#cloudMsg');
  if (!cfg) {
    if (msg) msg.innerHTML = '<span class="err">Isi &amp; simpan URL serta Anon Key terlebih dahulu.</span>';
    return;
  }
  if (msg) msg.textContent = '⏳ Mengunggah seluruh data lokal ke Cloud…';
  try {
    const local = await idbAll();
    for (const d of local) {
      const payload = { ...d };
      delete payload.pdf;
      await cloudReq('bakl_docs', {
        method: 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates' },
        body: JSON.stringify({ id: d.id, updated: d.updated || Date.now(), data: payload })
      });
    }
    if (msg) msg.innerHTML = `<span class="ok">✓ ${local.length} dokumen lokal berhasil disinkronkan ke Cloud!</span>`;
    await renderDB();
    await renderDashboard();
  } catch (err) {
    if (msg) msg.innerHTML = `<span class="err">Gagal upload: ${esc(err.message)}</span>`;
  }
});

/* ------------------------------------------------------------------ Auth */
const sha = async s => {
  try {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
  } catch(e) { return btoa(s); }
};
const users = () => JSON.parse(localStorage.getItem('bakl_users')||'[]');
const ADMIN_USER = 'admincorpoPDL';
const ADMIN_HASH = '09bcadd1e8d32c58daa13936374e45646c9ffd298f88cab50330357a388af7ab';
const getAdminHash = () => localStorage.getItem('bakl_admin_hash') || ADMIN_HASH;
const curUser = () => sessionStorage.getItem('bakl_s') || '';
const curRole = () => sessionStorage.getItem('bakl_role') || 'Admin';
const isMainAdminUser = () => curUser() === ADMIN_USER;
const isNeedsApproval = d => ['Magang', 'PKL', 'Anak Magang', 'Anak PKL'].includes(d?.updatedRole || d?.createdRole || '');

function stampDocMeta(doc) {
  const u = curUser() || 'Admin';
  const r = curRole() || 'Admin';
  if (!doc.createdBy) doc.createdBy = u;
  if (!doc.createdRole) doc.createdRole = r;
  if (doc.createdBy && doc.createdBy !== u) {
    const prevList = Array.isArray(doc.editedAlsoBy) ? doc.editedAlsoBy : [];
    if (!prevList.includes(u)) prevList.push(u);
    doc.editedAlsoBy = prevList;
  }
  doc.updatedBy = u;
  doc.updatedRole = r;
  if (['Magang', 'PKL'].includes(r)) {
    doc.approvalStatus = 'pending';
  }
  return doc;
}

async function cloudGetAllUsers() {
  const local = users();
  if (!getCloudCfg()) return local;
  try {
    const rows = await cloudReq('bakl_docs?id=like.__user__*&select=data');
    const byU = new Map();
    local.forEach(x => byU.set(x.u.toLowerCase(), x));
    (rows || []).forEach(r => {
      if (r.data?.u) byU.set(r.data.u.toLowerCase(), r.data);
    });
    const merged = [...byU.values()];
    localStorage.setItem('bakl_users', JSON.stringify(merged));
    return merged;
  } catch (e) { return local; }
}

async function cloudGetUser(u) {
  if (!getCloudCfg()) return null;
  try {
    const id = '__user__' + u.toLowerCase();
    const rows = await cloudReq(`bakl_docs?id=eq.${encodeURIComponent(id)}&select=data`);
    return rows?.[0]?.data || null;
  } catch (e) { return null; }
}

async function cloudSaveUser(uObj) {
  if (!getCloudCfg()) return;
  try {
    const id = '__user__' + uObj.u.toLowerCase();
    await cloudReq('bakl_docs', {
      method: 'POST',
      headers: { 'Prefer': 'resolution=merge-duplicates' },
      body: JSON.stringify({ id, updated: Date.now(), data: uObj })
    });
  } catch (e) { console.warn('cloudSaveUser error:', e); }
}

$('#lf').onsubmit = async e => {
  e.preventDefault();
  const u = $('#lu').value.trim(), p = $('#lp').value, h = await sha(p), L = users();
  let matchedUser = null;

  if (getCloudCfg()) {
    try {
      const authData = await supaAuthReq('token?grant_type=password', { email: toAuthEmail(u), password: p });
      if (authData?.access_token) {
        setAuthTokens(authData.access_token, authData.refresh_token);
      }
    } catch (authErr) {
      // Auto-enroll existing admin or migrated accounts into Supabase Auth on valid password
      const localMatch = L.find(x => x.u === u);
      const canEnroll = (u === ADMIN_USER && h === getAdminHash()) || (localMatch && localMatch.h === h);
      if (canEnroll) {
        try {
          const signData = await supaAuthReq('signup', {
            email: toAuthEmail(u),
            password: p,
            data: { username: u, role: u === ADMIN_USER ? 'Admin' : (localMatch?.role || 'Staff') }
          });
          if (signData?.access_token) setAuthTokens(signData.access_token, signData.refresh_token);
        } catch (se) {
          console.warn('Supabase Auth signup info:', se.message);
        }
      }
    }
  }

  if (u === ADMIN_USER && (h === getAdminHash() || getAuthToken())) {
    if (h === getAdminHash() || getAuthToken()) {
      matchedUser = { u, role: 'Admin', active: true };
    }
  } else {
    const cloudMatch = await cloudGetUser(u);
    const localMatch = L.find(x => x.u === u);
    const candidate = cloudMatch || localMatch;
    if (candidate && candidate.u === u && (candidate.h === h || getAuthToken())) {
      if (candidate.active === false) {
        clearAuthTokens();
        $('#lerr').textContent = 'Akun Anda telah dinonaktifkan oleh Admin.';
        return;
      }
      matchedUser = candidate;
      const idx = L.findIndex(x => x.u === u);
      if (idx >= 0) L[idx] = candidate; else L.push(candidate);
      localStorage.setItem('bakl_users', JSON.stringify(L));
      if (!cloudMatch && getAuthToken()) await cloudSaveUser(candidate);
    } else if (getAuthToken()) {
      matchedUser = { u, role: 'Staff', active: true };
    }
  }

  if (!matchedUser) {
    clearAuthTokens();
    $('#lerr').textContent = 'Username atau password salah.';
    return;
  }
  sessionStorage.setItem('bakl_s', u);
  sessionStorage.setItem('bakl_role', matchedUser.role || 'Staff');
  start();
};

$('#out').onclick = () => {
  sessionStorage.removeItem('bakl_s');
  sessionStorage.removeItem('bakl_role');
  clearAuthTokens();
  location.reload();
};

$('#headerUser')?.addEventListener('click', e => {
  e.stopPropagation();
  $('#profileMenu')?.classList.toggle('hidden');
});
document.addEventListener('click', e => {
  if (!e.target.closest('.profile-menu-wrap')) {
    $('#profileMenu')?.classList.add('hidden');
  }
});

function openNewProfileModal() {
  if (!isMainAdminUser()) { alert('Hanya admincorpoPDL yang dapat menambah akun.'); return; }
  $('#profileMenu')?.classList.add('hidden');
  if ($('#npUser')) $('#npUser').value = '';
  if ($('#npOrg')) $('#npOrg').value = '';
  if ($('#npPass')) $('#npPass').value = '';
  if ($('#npConfirm')) $('#npConfirm').value = '';
  if ($('#npMsg')) $('#npMsg').textContent = '';
  updateNpOrgLabel();
  $('#newProfileModal')?.classList.remove('hidden');
}

function updateNpOrgLabel() {
  const r = $('#npRole')?.value || 'PTL';
  const lbl = $('#npOrgLabel');
  const inp = $('#npOrg');
  if (!lbl || !inp) return;
  if (r === 'Magang') { lbl.textContent = 'Asal Kampus'; inp.placeholder = 'Contoh: Politeknik Negeri Bandung'; }
  else if (r === 'PKL') { lbl.textContent = 'Asal Sekolah (SMK)'; inp.placeholder = 'Contoh: SMKN 1 Bandung'; }
  else { lbl.textContent = 'Keterangan / Divisi'; inp.placeholder = 'Opsional: keterangan'; }
}

$('#npRole')?.addEventListener('change', updateNpOrgLabel);
$('#addUser').onclick = openNewProfileModal;
$('#btnAdminNewProf')?.addEventListener('click', openNewProfileModal);
$('#btnCloseNp')?.addEventListener('click', () => $('#newProfileModal')?.classList.add('hidden'));
$('#btnCancelNp')?.addEventListener('click', () => $('#newProfileModal')?.classList.add('hidden'));

$('#npForm')?.addEventListener('submit', async e => {
  e.preventDefault();
  if (!isMainAdminUser()) return;
  const u = ($('#npUser')?.value || '').trim();
  const role = $('#npRole')?.value || 'PTL';
  const org = ($('#npOrg')?.value || '').trim();
  const p = $('#npPass')?.value || '';
  const cfm = $('#npConfirm')?.value || '';
  const msg = $('#npMsg');

  if (!u || u.startsWith('__')) {
    if (msg) msg.innerHTML = '<span class="err">Username tidak valid.</span>';
    return;
  }
  if (u === ADMIN_USER || users().some(x => x.u.toLowerCase() === u.toLowerCase()) || await cloudGetUser(u)) {
    if (msg) msg.innerHTML = '<span class="err">Username sudah digunakan.</span>';
    return;
  }
  if (p.length < 8 || !/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/[0-9]/.test(p)) {
    if (msg) msg.innerHTML = '<span class="err">Password minimal 8 karakter (huruf besar, huruf kecil &amp; angka).</span>';
    return;
  }
  if (p !== cfm) {
    if (msg) msg.innerHTML = '<span class="err">Konfirmasi password tidak cocok.</span>';
    return;
  }
  const uObj = { u, role, org, active: true, h: await sha(p), createdAt: Date.now() };
  const L = users(); L.push(uObj);
  localStorage.setItem('bakl_users', JSON.stringify(L));
  await cloudSaveUser(uObj);
  if (getCloudCfg()) {
    try {
      await supaAuthReq('signup', { email: toAuthEmail(u), password: p, data: { username: u, role } });
    } catch (se) { console.warn('New profile Auth signup:', se.message); }
  }
  if (msg) msg.innerHTML = `<span class="ok">✓ Profile "${esc(u)}" (${esc(role)}) berhasil dibuat!</span>`;
  setTimeout(() => {
    $('#newProfileModal')?.classList.add('hidden');
    if (!$('#t-profile')?.classList.contains('hidden')) renderProfile();
  }, 800);
});

$('#btnChangePass')?.addEventListener('click', () => {
  $('#profileMenu')?.classList.add('hidden');
  $('#cpOld').value = '';
  $('#cpNew').value = '';
  $('#cpConfirm').value = '';
  if ($('#cpMsg')) $('#cpMsg').textContent = '';
  $('#changePassModal')?.classList.remove('hidden');
});
$('#btnCloseCp')?.addEventListener('click', () => $('#changePassModal')?.classList.add('hidden'));
$('#btnCancelCp')?.addEventListener('click', () => $('#changePassModal')?.classList.add('hidden'));

$('#cpForm')?.addEventListener('submit', async e => {
  e.preventDefault();
  const curUser = sessionStorage.getItem('bakl_s') || '';
  const oldP = $('#cpOld').value;
  const newP = $('#cpNew').value;
  const cfmP = $('#cpConfirm').value;
  const msg = $('#cpMsg');

  const oldH = await sha(oldP);
  const L = users();
  const isMain = curUser === ADMIN_USER;
  const validOld = isMain
    ? (oldH === getAdminHash())
    : Boolean(L.find(x => x.u === curUser && x.h === oldH));

  if (!validOld) {
    if (msg) msg.innerHTML = '<span class="err">Password lama salah!</span>';
    return;
  }
  if (newP.length < 8 || !/[A-Z]/.test(newP) || !/[a-z]/.test(newP) || !/[0-9]/.test(newP)) {
    if (msg) msg.innerHTML = '<span class="err">Password baru minimal 8 karakter dan wajib mengandung huruf besar, huruf kecil, serta angka.</span>';
    return;
  }
  if (newP === oldP) {
    if (msg) msg.innerHTML = '<span class="err">Password baru tidak boleh sama dengan password lama.</span>';
    return;
  }
  if (newP !== cfmP) {
    if (msg) msg.innerHTML = '<span class="err">Konfirmasi password tidak cocok.</span>';
    return;
  }

  const newH = await sha(newP);
  if (getAuthToken()) {
    try {
      await supaAuthReq('user', { password: newP }, getAuthToken(), 'PUT');
    } catch (e) { console.warn('Auth password update:', e.message); }
  }
  if (isMain) {
    localStorage.setItem('bakl_admin_hash', newH);
  } else {
    const idx = L.findIndex(x => x.u === curUser);
    if (idx !== -1) { L[idx].h = newH; localStorage.setItem('bakl_users', JSON.stringify(L)); await cloudSaveUser(L[idx]); }
  }
  if (msg) msg.innerHTML = '<span class="ok">✓ Password berhasil diperbarui!</span>';
  setTimeout(() => $('#changePassModal')?.classList.add('hidden'), 800);
});

if (sessionStorage.getItem('bakl_s')) start();

/* ------------------------------------------------------------------ App Init */
function start() {
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  const user = curUser();
  const role = curRole();
  if ($('#userLabel'))  $('#userLabel').textContent = role && role !== 'Admin' ? `${user} · ${role}` : user;
  const isAdm = isMainAdminUser();
  $('#addUser')?.classList.toggle('hidden', !isAdm);
  $('#adminNotifBtn')?.classList.toggle('hidden', !isAdm);
  init();
}

$('#btnOpenProfile')?.addEventListener('click', () => {
  $('#profileMenu')?.classList.add('hidden');
  switchTab('profile');
});

$('#adminNotifBtn')?.addEventListener('click', () => {
  switchTab('db');
  if ($('#filterRole')) { $('#filterRole').value = '__pending__'; renderDB(); }
});

/* ------------------------------------------------------------------ Sidebar + Navigation */
let sidebarOpen = true;
$('#sidebarToggle').onclick = () => {
  sidebarOpen = !sidebarOpen;
  $('#sidebar').classList.toggle('collapsed', !sidebarOpen);
  $('#app').classList.toggle('sidebar-collapsed', !sidebarOpen);
  setTimeout(() => {
    if (!$('#t-buat')?.classList.contains('hidden')) fitSheetZoom();
    if (!$('#t-scan')?.classList.contains('hidden')) fitScanZoom();
  }, 200);
};

function switchTab(t) {
  $$('.snav-btn').forEach(b => b.classList.toggle('on', b.dataset.t===t));
  ['dash','buat','scan','db','profile'].forEach(id => $('#t-'+id)?.classList.toggle('hidden', id!==t));
  if (t==='dash') renderDashboard();
  if (t==='buat') {
    if (!D || D.type === 'edit') D = blank();
    fill();
    render();
    setTimeout(fitSheetZoom, 60);
  }
  if (t==='scan') {
    setTimeout(fitScanZoom, 60);
  }
  if (t==='db')   renderDB();
  if (t==='profile') renderProfile();
}

$$('.snav-btn').forEach(b => b.onclick = () => switchTab(b.dataset.t));

document.addEventListener('click', e => {
  const qa = e.target.closest('.qa-btn[data-t]');
  if (qa) switchTab(qa.dataset.t);
});

/* ------------------------------------------------------------------ Document State */
let SIG = {}, D;

const getP = (o,p) => p.split('.').reduce((a,k)=>a?.[k],o);
const setP = (o,p,v) => { const k=p.split('.'),l=k.pop(); k.reduce((a,x)=>a[x],o)[l]=v; };

const cleanTemplate = () => ({
  id: crypto.randomUUID(),
  type: 'buat',
  pa: '',
  docDate: '',
  layanan: '',
  ptl: '',
  kedua: { nama: '', wakil: '', jab: '', alamat: '', telp: '' },
  alasan: ['', '', ''],
  create: '',
  upload: '',
  aging: '5',
  petugas: [
    { p: '', n: '', t: '', l: '' },
    { p: '', n: '', t: '', l: '' }
  ],
  sigOffsets: { p1cap: { x: 0, y: 0 }, p1ttd: { x: 0, y: 0 }, p2cap: { x: 0, y: 0 }, p2ttd: { x: 0, y: 0 } },
  sig: {}
});

const blank = () => ({
  ...cleanTemplate(),
  sig: { ...SIG }
});

/* ------------------------------------------------------------------ Per-Account Cloud TTD Sync */
async function loadAccountSigs() {
  const u = curUser();
  if (!u) return { sig: {}, library: [] };
  const sigKey = 'sig_' + u.toLowerCase();
  const libKey = 'sig_library_' + u.toLowerCase();
  let localSig = (await kvGet(sigKey)) || {};
  let localLib = (await kvGet(libKey)) || [];
  if (getCloudCfg()) {
    try {
      const id = '__sig__' + u.toLowerCase();
      const rows = await cloudReq(`bakl_docs?id=eq.${encodeURIComponent(id)}&select=data`);
      const cloudData = rows?.[0]?.data;
      if (cloudData) {
        if (cloudData.sig && Object.keys(cloudData.sig).length) {
          localSig = cloudData.sig;
          await kvSet(sigKey, localSig);
        }
        if (Array.isArray(cloudData.library) && cloudData.library.length) {
          localLib = cloudData.library;
          await kvSet(libKey, localLib);
        }
      }
    } catch (e) { console.warn('loadAccountSigs cloud err:', e); }
  }
  return { sig: localSig, library: localLib };
}

async function saveAccountSigs() {
  const u = curUser();
  if (!u) return;
  const sigKey = 'sig_' + u.toLowerCase();
  const libKey = 'sig_library_' + u.toLowerCase();
  await kvSet(sigKey, SIG || {});
  await kvSet(libKey, foxitSavedSigs || []);
  if (getCloudCfg()) {
    try {
      const id = '__sig__' + u.toLowerCase();
      await cloudReq('bakl_docs', {
        method: 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates' },
        body: JSON.stringify({
          id,
          updated: Date.now(),
          data: { sig: SIG || {}, library: foxitSavedSigs || [] }
        })
      });
    } catch (e) { console.warn('saveAccountSigs cloud err:', e); }
  }
}

async function init() {
  const accSigs = await loadAccountSigs();
  SIG = accSigs.sig || {};
  foxitSavedSigs = accSigs.library || [];
  D = blank();
  fill();
  render();
  renderSavedSigList();
  ptlList();
  renderDashboard();
}

function fill() {
  $$('[data-k]').forEach(i => { i.value = getP(D,i.dataset.k)??''; });
  renderRows();
  updateSigPreviews();
}

function renderRows() {
  $('#pt').innerHTML = D.petugas.map((r,i)=>`
    <div class="r3" style="margin-bottom:8px;gap:8px">
      <input placeholder="Perusahaan"  data-k="petugas.${i}.p" value="${esc(r.p)}">
      <input placeholder="Nama"        data-k="petugas.${i}.n" value="${esc(r.n)}">
      <input placeholder="No. Telp/HP" data-k="petugas.${i}.t" value="${esc(r.t)}">
    </div>
    <div style="margin-bottom:6px">
      <input placeholder="Lokasi kerja" data-k="petugas.${i}.l" value="${esc(r.l)}">
    </div>`).join('');
}

$('#addRow').onclick = () => { D.petugas.push({p:'',n:'',t:'',l:''}); renderRows(); render(); };

document.addEventListener('input', e => {
  const k = e.target.dataset?.k;
  if (!k||!D||D.type==='edit') return;
  setP(D,k,e.target.value);
  render();
  autosave();
});

/* ------------------------------------------------------------------ Signature Upload */
$$('[data-sig]').forEach(inp => {
  inp.onchange = async () => {
    const f = inp.files[0]; if(!f) return;
    const k = inp.dataset.sig;
    D.sig[k] = SIG[k] = await removeBg(f);
    await saveAccountSigs();
    updateSigPreviews();
    render();
    autosave();
  };
});

function updateSigPreviews() {
  ['p1cap','p1ttd','p2cap','p2ttd'].forEach(k => {
    const el = $('#prev-'+k);
    if (!el) return;
    const src = (D && D.sig) ? D.sig[k] : SIG[k];
    el.innerHTML = src
      ? `<div class="sig-prev-wrap"><img src="${src}" alt="${k}"><button type="button" class="btn d sm sig-del-btn" data-delsig="${k}" title="Hapus tanda tangan/cap ini">✕ Hapus</button></div>`
      : '<span class="mu" style="font-size:11px">Belum ada</span>';
  });
}

document.addEventListener('click', async e => {
  const btn = e.target.closest('[data-delsig]');
  if (!btn) return;
  const k = btn.dataset.delsig;
  if (D && D.sig) delete D.sig[k];
  if (D && D.sigOffsets) D.sigOffsets[k] = { x: 0, y: 0 };
  delete SIG[k];
  await saveAccountSigs();
  const inp = document.querySelector(`[data-sig="${k}"]`);
  if (inp) inp.value = '';
  updateSigPreviews();
  render();
  autosave();
});

function removeBg(fileOrDataUrl) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      const maxDim = 900;
      const s = Math.min(1, maxDim / Math.max(im.width || 1, im.height || 1));
      const c = document.createElement('canvas');
      c.width  = Math.max(1, Math.round(im.width  * s));
      c.height = Math.max(1, Math.round(im.height * s));
      const x = c.getContext('2d');

      // IMPORTANT: fill white first so JPEG pixels render on white, not black
      x.fillStyle = '#FFFFFF';
      x.fillRect(0, 0, c.width, c.height);
      x.drawImage(im, 0, 0, c.width, c.height);

      const d = x.getImageData(0, 0, c.width, c.height);
      const p = d.data;
      const w = c.width, h = c.height;

      // Sample corners to auto-detect background tone (handles off-white paper)
      const sampleCorners = (offs) => {
        let rSum = 0, gSum = 0, bSum = 0, n = 0;
        offs.forEach(([px, py]) => {
          const i4 = (py * w + px) * 4;
          rSum += p[i4]; gSum += p[i4+1]; bSum += p[i4+2]; n++;
        });
        return n ? [rSum/n, gSum/n, bSum/n] : [255, 255, 255];
      };
      const margin = Math.max(2, Math.round(Math.min(w, h) * 0.03));
      const cornerPts = [[margin,margin],[w-1-margin,margin],[margin,h-1-margin],[w-1-margin,h-1-margin]];
      const [bgR, bgG, bgB] = sampleCorners(cornerPts);
      const bgLum = 0.299*bgR + 0.587*bgG + 0.114*bgB;

      // Threshold: anything within 35 lum of bg is background, rest is ink
      const bgThresh = Math.max(170, bgLum - 15);
      const inkThresh = bgThresh - 90;

      for (let i = 0; i < p.length; i += 4) {
        const pxi = (i / 4) % w;
        const pyi = Math.floor((i / 4) / w);

        // Clear 1px border artifacts
        if (pxi === 0 || pxi >= w - 1 || pyi === 0 || pyi >= h - 1) {
          p[i + 3] = 0;
          continue;
        }

        const r = p[i], g = p[i+1], b = p[i+2];
        const lum = 0.299*r + 0.587*g + 0.114*b;

        if (lum >= bgThresh) {
          // Background → fully transparent
          p[i + 3] = 0;
        } else if (lum <= inkThresh) {
          // Ink → fully opaque
          p[i + 3] = 255;
        } else {
          // Feather transition zone
          p[i + 3] = Math.round(((bgThresh - lum) / (bgThresh - inkThresh)) * 255);
        }
      }
      x.putImageData(d, 0, 0);
      res(c.toDataURL('image/png'));
    };
    im.onerror = () => {
      // Fallback: return as-is if loading fails
      res(typeof fileOrDataUrl === 'string' ? fileOrDataUrl : '');
    };
    if (typeof fileOrDataUrl === 'string') {
      im.src = fileOrDataUrl;
    } else {
      im.src = URL.createObjectURL(fileOrDataUrl);
    }
  });
}

/* ------------------------------------------------------------------ Aging Calculation */
function calc() {
  if (!D.create||!D.upload) return null;
  const c   = pd(D.create);
  const end = pd(D.upload);
  const st  = new Date(c);
  st.setDate(st.getDate()+Number(D.aging));
  return { st, end, days: Math.round((end-st)/864e5) };
}

/* ------------------------------------------------------------------ Render Document Template */
const B  = t => `<b>${esc(t)}</b>`;
const BD = n => `<b>${fday(n)}</b>`;

function render() {
  if (D.type==='edit') return;
  const dt = D.docDate ? pd(D.docDate) : null;
  const c  = calc();
  const s  = D.sig||{};

  $('#calc').innerHTML = c
    ? `<b>Start Date:</b> ${B(fd(c.st))} &nbsp;·&nbsp; <b>End Date:</b> ${B(fd(c.end))} &nbsp;·&nbsp; <b>Jarak:</b> ${B(pad0(c.days))} hari${c.days<0?' <span class="err">(upload BAI lebih awal dari start date)</span>':''}`
    : 'Isi Create on ICRM &amp; Tgl Upload BAI untuk menghitung otomatis.';

  // Alasan tertunda (format asli: jika kosong tampilkan titik-titik)
  const al = `
  <div style="padding-left:20px; line-height: 1.22; margin: 0 0 10pt;">
    <div>1.&nbsp;&nbsp;&nbsp;${esc((D.alasan[0] || '').trim() || 'Menunggu Jadwal Tescomm Dari User')}</div>
    <div>2.&nbsp;&nbsp;&nbsp;${esc((D.alasan[1] || '').trim() || '……………………….')}</div>
    <div>3.&nbsp;&nbsp;&nbsp;${esc((D.alasan[2] || '').trim() || '………………………..')}</div>
  </div>`;

  // Tabel Petugas Lapangan: opsional, jika kosong tetap tampil 2 baris kosong berbingkai
  const hasRows = D.petugas && D.petugas.some(r => r.p || r.n || r.t || r.l);
  const rows = hasRows
    ? D.petugas.map(r=>`<tr><td>${esc(r.p)}</td><td>${esc(r.n)}</td><td>${esc(r.t)}</td><td>${esc(r.l)}</td><td></td></tr>`).join('')
    : `<tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;

  // FIX #2: TTD & Cap tepat di tengah, sejajar dan berpusat
  const sg = (k,n,w) => {
    const offCap = D.sigOffsets?.[k+'cap'] || {x: 0, y: 0};
    const offTtd = D.sigOffsets?.[k+'ttd'] || {x: 0, y: 0};
    return `<div>
      <b>${esc(n)}</b>
      <div class="box" data-sigbox="${k}">
        ${s[k+'cap'] ? `<img class="cap" data-sigtype="${k}cap" style="transform:translate(calc(-65% + ${offCap.x}px), calc(-50% + ${offCap.y}px)); cursor:grab;" title="Klik & seret untuk mengatur posisi cap" src="${s[k+'cap']}">` : ''}
        ${s[k+'ttd'] ? `<img class="ttd" data-sigtype="${k}ttd" style="transform:translate(calc(-35% + ${offTtd.x}px), calc(-50% + ${offTtd.y}px)); cursor:grab;" title="Klik & seret untuk mengatur posisi TTD" src="${s[k+'ttd']}">` : ''}
      </div>
      <div class="sgname">( ${esc(w)||'……………………………'} )</div>
    </div>`;
  };

  // FIX #3: Template persis, kolom label & nilai sejajar lurus, alamat Bandung 4021
  // FIX #4: Tanggal bold dan 1-9 diawali angka 0
  const custInfo = [D.kedua?.nama, D.kedua?.alamat].filter(Boolean).join(' ');
  $('#sheet').innerHTML = `
<img class="logo" src="${LOGO_SRC}" alt="PLN ICON PLUS">
<h2>BERITA ACARA KENDALA LAPANGAN</h2>
<p>Pada hari ini ${dt?B(HARI[dt.getDay()]):'……'} Tanggal ${dt?BD(pad0(dt.getDate())):'……'} Bulan ${dt?B(BLN_FULL[dt.getMonth()]):'……'} Tahun ${dt?B(dt.getFullYear()):'2026'} telah dilakukan pekerjaan aktivasi layanan <b>${esc(D.layanan || '…………')}${custInfo ? ` [${esc(custInfo)}]` : ''}</b></p>
<p>No PA: ${esc(D.pa)}</p>

<div class="meta-table">
  <div class="meta-row">
    <div class="meta-lbl"><b>PIHAK PERTAMA</b></div>
    <div class="meta-sep">:</div>
    <div class="meta-val"><b>PT PLN ICON PLUS</b></div>
  </div>
  <div class="meta-row">
    <div class="meta-lbl meta-ind">Diwakili Oleh</div>
    <div class="meta-sep">:</div>
    <div class="meta-val">${esc(D.ptl)}</div>
  </div>
  <div class="meta-row">
    <div class="meta-lbl meta-ind">Jabatan</div>
    <div class="meta-sep">:</div>
    <div class="meta-val">Project Team Leader</div>
  </div>
  <div class="meta-row">
    <div class="meta-lbl meta-ind">Alamat Kantor</div>
    <div class="meta-sep">:</div>
    <div class="meta-val">JL. WR Supratman No. 58 Bandung 4021</div>
  </div>
  <div class="meta-row">
    <div class="meta-lbl meta-ind">Nomer Telpon &amp; FAX</div>
    <div class="meta-sep">:</div>
    <div class="meta-val">(022)7200262</div>
  </div>

  <div class="gap"></div>

  <div class="meta-row">
    <div class="meta-lbl"><b>PIHAK KEDUA</b></div>
    <div class="meta-sep">:</div>
    <div class="meta-val"><b>${esc(D.kedua.nama || 'PT INDONESIA DIGITAL INOVASI')}</b></div>
  </div>
  <div class="meta-row">
    <div class="meta-lbl meta-ind">Diwakili Oleh</div>
    <div class="meta-sep">:</div>
    <div class="meta-val">${esc(D.kedua.wakil)}</div>
  </div>
  <div class="meta-row">
    <div class="meta-lbl meta-ind">Jabatan</div>
    <div class="meta-sep">:</div>
    <div class="meta-val">${esc(D.kedua.jab)}</div>
  </div>
  <div class="meta-row">
    <div class="meta-lbl meta-ind">Alamat Kantor</div>
    <div class="meta-sep">:</div>
    <div class="meta-val">${esc(D.kedua.alamat)}</div>
  </div>
  <div class="meta-row">
    <div class="meta-lbl meta-ind">Nomer Telpon &amp; FAX</div>
    <div class="meta-sep">:</div>
    <div class="meta-val">${esc(D.kedua.telp)}</div>
  </div>
</div>

<div class="gap"></div>
<p style="margin: 0;">Bahwa saat ini pekerjaan Instalasi dan Aktivasi tertunda yang disebabkan oleh:</p>
${al}
<p>Yang diperkirakan akan tertunda selama ${c?B(pad0(Math.max(c.days,0))):'…..'} hari, sejak tanggal ${c?B(fd(c.st)):'……………..'} s/d ${c?B(fd(c.end)):'…………….'} Jika kendala tersebut diatas sudah selesai, PIHAK KEDUA akan menginformasikan kepada PIHAK PERTAMA, untuk melanjutkan pekerjaan Instalasi dan Aktivasi yang tertunda.</p>
<div style="line-height:1.22;">Petugas Lapangan:</div>
<table>
  <tr><th>Perusahaan</th><th>Nama</th><th>No. Telp/HP</th><th>Lokasi Kerja</th><th>Paraf</th></tr>
  ${rows}
</table>
<p>Demikian berita acara ini dibuat untuk digunakan sebagaimana mestinya.</p>
<div class="sg">${sg('p2',D.kedua.nama||'PT INDONESIA DIGITAL INOVASI',D.kedua.wakil)}${sg('p1','PT PLN ICON PLUS',D.ptl)}</div>`;
}


/* ------------------------------------------------------------------ Word (.docx) Export */
function downloadWord() {
  const sheetEl = $('#sheet');
  if (!sheetEl) return;

  const pa = clean(D.pa) || 'PA';
  const thn = D.docDate ? D.docDate.slice(0, 4) : new Date().getFullYear();
  const cust = clean(D.kedua?.nama) || 'Customer';
  const fname = `${pa}_${thn}_BAKL_${cust}.doc`;

  // Clone sheet content and replace relative images with absolute / data URLs
  const clone = sheetEl.cloneNode(true);
  
  const wordDoc = `<!DOCTYPE html>
<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head>
<meta charset='utf-8'>
<title>BAKL - ${esc(pa)}</title>
<!--[if gte mso 9]>
<xml>
<w:WordDocument>
<w:View>Print</w:View>
<w:Zoom>100</w:Zoom>
<w:DoNotOptimizeForBrowser/>
</w:WordDocument>
</xml>
<![endif]-->
<style>
  @page Section1 {
    size: 210mm 297mm;
    margin: 25mm 20mm 20mm 20mm;
    mso-header-margin: 36pt;
    mso-footer-margin: 36pt;
    mso-paper-source: 0;
  }
  div.Section1 { page: Section1; }
  body {
    font-family: Tahoma, Arial, sans-serif;
    font-size: 10pt;
    line-height: 1.35;
    color: #000000;
  }
  h2 {
    font-family: Tahoma, Arial, sans-serif;
    font-size: 12.5pt;
    font-weight: bold;
    text-align: center;
    margin: 22pt 0 16pt;
  }
  p {
    margin: 0 0 6pt;
    text-align: justify;
    font-size: 10pt;
    line-height: 1.35;
  }
  table {
    border-collapse: collapse;
    width: 100%;
    margin: 8pt 0;
    font-family: Tahoma, sans-serif;
    font-size: 10pt;
  }
  th, td {
    border: 1px solid #000000;
    padding: 4pt 6pt;
    text-align: left;
  }
  th {
    font-weight: bold;
    text-align: center;
    background-color: #f5f5f5;
  }
  .meta-table { margin: 6pt 0; }
  .meta-row { display: flex; margin-bottom: 2pt; }
  .meta-lbl { width: 150pt; }
  .meta-sep { width: 14pt; }
  .meta-val { flex: 1; }
  .sg { display: flex; justify-content: space-between; margin-top: 24pt; }
  .sg > div { width: 220pt; text-align: center; }
  .box { height: 90pt; position: relative; margin: 4pt auto; }
</style>
</head>
<body>
<div class="Section1">
${clone.innerHTML}
</div>
</body>
</html>`;

  const blob = new Blob(['\ufeff' + wordDoc], { type: 'application/msword;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fname;
  a.click();
}

const dlWordBtn = $('#dlWord');
if (dlWordBtn) dlWordBtn.onclick = downloadWord;

/* ------------------------------------------------------------------ Autosave */
let tm;
function autosave() {
  clearTimeout(tm);
  tm = setTimeout(async()=>{
    if (!D.pa && !D.kedua?.nama && D.type!=='edit') return;
    D.updated = Date.now();
    stampDocMeta(D);
    await docPut(D);
    await ptlRemember();
    $('#saved').textContent = '✓ Tersimpan '+new Date().toLocaleTimeString('id-ID');
  },700);
}

async function ptlRemember() {
  if (!D.ptl) return;
  const l = new Set((await kvGet('ptls'))||[]);
  l.add(D.ptl);
  await kvSet('ptls',[...l]);
  ptlList();
}

async function ptlList() {
  $('#ptls').innerHTML = ((await kvGet('ptls'))||[])
    .map(n=>`<option value="${esc(n)}">`).join('');
}

/* ------------------------------------------------------------------ PDF Download (FIX #1) */
const clean = s => String(s||'').replace(/[\\/:*?"<>|]/g,'').trim();

const makeFname = d => {
  const pa   = clean(d.pa)        ||'PA';
  const thn  = d.docDate ? d.docDate.slice(0,4) : new Date().getFullYear();
  const cust = clean(d.kedua?.nama)||'Customer';
  const mitra= clean(d.petugas?.find(r=>r.p)?.p);
  return `${pa}_${thn}_BAKL_${cust}${mitra?'_'+mitra:''}.pdf`;
};

async function makePDF(d) {
  const btn = $('#dl');
  const origTxt = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Membuat PDF…'; }

  try {
    const prevD = D;
    D = d;
    D.type = 'buat';
    render();
    D = prevD;

    // Tunggu repaint DOM & render gambar
    await new Promise(r => setTimeout(r, 120));

    const sheet = $('#sheet');
    if (!sheet) throw new Error('Elemen sheet dokumen tidak ditemukan.');

    const cv = await html2canvas(sheet, {
      scale: 2.5,
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      logging: false,
      imageTimeout: 15000,
      onclone: (clonedDoc) => {
        const clonedSheet = clonedDoc.querySelector('#sheet');
        if (clonedSheet) {
          clonedSheet.style.transform = 'none';
          clonedSheet.style.margin = '0 auto';
        }
      }
    });

    const imgData = cv.toDataURL('image/jpeg', 0.96);
    const pdf = new jspdf.jsPDF({ unit:'mm', format:'a4', orientation:'portrait' });
    pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297);

    const fname = makeFname(d);
    pdf.save(fname);

    $('#saved').textContent = '✓ PDF berhasil diunduh: ' + fname;
    return pdf;
  } catch(err) {
    alert('Gagal mengunduh PDF: ' + err.message);
    console.error('makePDF error:', err);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = origTxt; }
  }
}

$('#dl').onclick = async () => {
  if (!D.pa && !D.kedua?.nama) {
    alert('Harap isi No PA atau Nama Perusahaan Pihak Kedua sebelum mengunduh PDF.');
    return;
  }
  render();
  await makePDF(D);
  autosave();
};

$('#newDoc').onclick = async () => {
  const hasData = Boolean(
    (D.pa && D.pa.trim()) ||
    (D.layanan && D.layanan.trim()) ||
    (D.ptl && D.ptl.trim()) ||
    (D.kedua?.nama && D.kedua.nama.trim()) ||
    (D.kedua?.wakil && D.kedua.wakil.trim()) ||
    Object.values(D.sig || {}).some(Boolean)
  );
  if (!confirm('Buat dokumen baru?\nSemua data, isian, dan TTD pada dokumen saat ini akan dihapus dan dikembalikan ke template awal.')) {
    return;
  }
  if (hasData && confirm('Apakah Anda ingin menyimpan dokumen saat ini ke Draft (Database) sebelum dihapus?')) {
    D.type = 'buat';
    D.updated = Date.now();
    await docPut(D);
    await ptlRemember();
    renderDashboard();
  }
  D = cleanTemplate();
  $$('[data-sig]').forEach(inp => { inp.value = ''; });
  fill();
  render();
  $('#saved').textContent = '✓ Dokumen baru (template awal) siap diisi.';
};

$('#btnSaveBuat')?.addEventListener('click', async () => {
  if (!D.pa && !D.kedua?.nama) {
    alert('Isi No PA atau nama Pihak Kedua terlebih dahulu.');
    return;
  }
  D.type = 'buat';
  D.updated = Date.now();
  stampDocMeta(D);
  await docPut(D);
  await ptlRemember();
  const saved = $('#saved');
  if (saved) {
    saved.textContent = '✓ Tersimpan ke Database ' + new Date().toLocaleTimeString('id-ID');
    setTimeout(() => { if (saved) saved.textContent = ''; }, 3000);
  }
  renderDashboard();
});

$('#btnSaveScan')?.addEventListener('click', async () => {
  if (!base) {
    alert('Buka dokumen scan terlebih dahulu sebelum menyimpan.');
    return;
  }
  const dataUrl = cv.toDataURL('image/png');
  const fname = `BAKL_EditScan_${Date.now()}.pdf`;
  const editDoc = stampDocMeta({
    id: crypto.randomUUID(),
    type: 'edit',
    pa: (F?.pa?.val || '').trim(),
    kedua: { nama: (F?.nama?.val || '').trim(), wakil: '', jab: '', alamat: '', telp: '' },
    ptl: (F?.ptl?.val || '').trim(),
    updated: Date.now(),
    fname,
    previewDataUrl: dataUrl
  });
  await docPut(editDoc);
  alert('Dokumen hasil edit tersimpan ke Database.');
  renderDashboard();
});

/* ------------------------------------------------------------------ Zoom Controls (FIX #5 & #7) */
let curZoom = 1.0;
function setZoom(z) {
  curZoom = Math.min(1.5, Math.max(0.3, z));
  const sh = $('#sheet');
  if (sh) {
    sh.style.transform       = `scale(${curZoom})`;
    sh.style.transformOrigin = 'top center';
    sh.style.marginBottom    = curZoom < 1 ? `-${Math.round((1-curZoom)*1123)}px` : '0px';
  }
  const zv = $('#zoomVal');
  if (zv) zv.textContent = `${Math.round(curZoom*100)}%`;
}

function fitSheetZoom() {
  const pv = $('#buatPv');
  const sh = $('#sheet');
  if (!pv || !sh) return;
  const availW = pv.clientWidth - 48;
  if (availW > 100) {
    const scale = Math.min(1.0, Math.max(0.35, availW / 794));
    setZoom(scale);
  }
}

if ($('#zoomIn'))  $('#zoomIn').onclick  = () => setZoom(curZoom + 0.1);
if ($('#zoomOut')) $('#zoomOut').onclick = () => setZoom(curZoom - 0.1);
if ($('#zoomFit')) $('#zoomFit').onclick = () => fitSheetZoom();

window.addEventListener('resize', () => {
  if (!$('#t-buat').classList.contains('hidden')) fitSheetZoom();
  if (!$('#t-scan').classList.contains('hidden')) fitScanZoom();
});

// Mobile Segmented View Tabs for Buat BAKL (<860px)
$$('#buatMobileTabs .mview-btn').forEach(btn => {
  btn.onclick = () => {
    $$('#buatMobileTabs .mview-btn').forEach(b => b.classList.remove('on'));
    btn.classList.add('on');
    const v = btn.dataset.view;
    const grid = $('#buatGrid');
    if (grid) {
      grid.classList.toggle('view-preview', v === 'preview');
      grid.classList.toggle('view-form', v === 'form');
    }
    if (v === 'preview') {
      render();
      setTimeout(fitSheetZoom, 60);
    }
  };
});


/* ================================================================
   DASHBOARD
   ================================================================ */
async function renderDashboard() {
  const all  = await docAll();
  const now  = new Date();
  const thisMonth = all.filter(d=>{
    const u=new Date(d.updated||0);
    return u.getMonth()===now.getMonth()&&u.getFullYear()===now.getFullYear();
  });

  $('#dsTot' ).textContent = all.length;
  $('#dsBuat').textContent = all.filter(d=>d.type!=='edit').length;
  $('#dsEdit').textContent = all.filter(d=>d.type==='edit').length;
  $('#dsBulan').textContent = thisMonth.length;

  renderBarChart(all);
  renderRecent(all);
  renderPTLBoard(all);
  updateAdminNotifCount(all);
}

function updateAdminNotifCount(all) {
  if (!isMainAdminUser()) return;
  const pending = (all || []).filter(d => isNeedsApproval(d) && d.approvalStatus !== 'approved' && d.approvalStatus !== 'rejected').length;
  const b = $('#adminNotifCount');
  if (b) {
    b.textContent = pending;
    b.classList.toggle('hidden', pending === 0);
  }
}

$('#dashRefresh').onclick = async () => {
  const btn = $('#dashRefresh');
  btn?.classList.remove('spinning');
  void btn?.offsetWidth;
  btn?.classList.add('spinning');
  const all = await docAll();
  updateAdminNotifCount(all);
  if (!$('#t-dash')?.classList.contains('hidden')) await renderDashboard();
  else if (!$('#t-db')?.classList.contains('hidden')) await renderDB();
  else if (!$('#t-profile')?.classList.contains('hidden')) await renderProfile();
  else if (!$('#t-buat')?.classList.contains('hidden')) {
    const acc = await loadAccountSigs();
    SIG = acc.sig || {};
    render();
  }
};

$('#qaExport').onclick = async () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(await docAll())],{type:'application/json'}));
  a.download = 'database_bakl.json';
  a.click();
};

function renderBarChart(all, targetId = '#barChart', heightPx = 200) {
  const canvas = $(targetId);
  if (!canvas) return;
  const now=new Date(), year=now.getFullYear(), counts=Array(12).fill(0);
  all.forEach(d=>{ const u=new Date(d.updated||0); if(u.getFullYear()===year) counts[u.getMonth()]++; });
  const W=canvas.parentElement.clientWidth||500, H=heightPx;
  canvas.width=W*2; canvas.height=H*2;
  canvas.style.width=W+'px'; canvas.style.height=H+'px';
  const ctx=canvas.getContext('2d');
  ctx.scale(2,2);
  const pad={top:22,right:18,bottom:32,left:34};
  const cw=W-pad.left-pad.right, ch=H-pad.top-pad.bottom, maxV=Math.max(...counts,1);
  const isDark=document.documentElement.dataset.theme==='dark'||(!document.documentElement.dataset.theme&&matchMedia('(prefers-color-scheme:dark)').matches);
  const colorText=isDark?'#94A3B8':'#64748B', colorGrid=isDark?'rgba(255,255,255,.07)':'rgba(0,0,0,.06)';
  const lineCol=isDark?'#38BDF8':'#1E75F0';
  const thisM=now.getMonth();

  ctx.strokeStyle=colorGrid; ctx.lineWidth=1;
  for(let i=0;i<=4;i++){
    const y=pad.top+ch-(i/4)*ch;
    ctx.beginPath();ctx.moveTo(pad.left,y);ctx.lineTo(pad.left+cw,y);ctx.stroke();
    ctx.fillStyle=colorText;ctx.font='10px Segoe UI,sans-serif';ctx.textAlign='right';
    ctx.fillText(Math.round(maxV*i/4),pad.left-6,y+3);
  }

  const pts = counts.map((v,i)=>({
    x: pad.left + (i/11)*cw,
    y: pad.top + ch - (v/maxV)*ch,
    v
  }));

  // Smooth area fill
  const areaGrad = ctx.createLinearGradient(0, pad.top, 0, pad.top+ch);
  areaGrad.addColorStop(0, isDark?'rgba(56,189,248,0.28)':'rgba(30,117,240,0.22)');
  areaGrad.addColorStop(1, 'rgba(30,117,240,0.0)');
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pad.top+ch);
  pts.forEach((p,i)=>{
    if(i===0) ctx.lineTo(p.x,p.y);
    else {
      const prev=pts[i-1], cx=(prev.x+p.x)/2;
      ctx.bezierCurveTo(cx, prev.y, cx, p.y, p.x, p.y);
    }
  });
  ctx.lineTo(pts[pts.length-1].x, pad.top+ch);
  ctx.closePath();
  ctx.fillStyle=areaGrad;
  ctx.fill();

  // Smooth line stroke
  ctx.beginPath();
  pts.forEach((p,i)=>{
    if(i===0) ctx.moveTo(p.x,p.y);
    else {
      const prev=pts[i-1], cx=(prev.x+p.x)/2;
      ctx.bezierCurveTo(cx, prev.y, cx, p.y, p.x, p.y);
    }
  });
  ctx.strokeStyle=lineCol;
  ctx.lineWidth=2.5;
  ctx.stroke();

  // Dots & labels
  pts.forEach((p,i)=>{
    ctx.beginPath();
    ctx.arc(p.x, p.y, i===thisM?4.5:3, 0, Math.PI*2);
    ctx.fillStyle = i===thisM ? '#FFC926' : '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 2;
    ctx.stroke();

    if(p.v>0){
      ctx.fillStyle=isDark?'#E2E8F0':'#1E293B';
      ctx.font='bold 10px Segoe UI,sans-serif';
      ctx.textAlign='center';
      ctx.fillText(p.v, p.x, p.y-8);
    }
    ctx.fillStyle=i===thisM?lineCol:colorText;
    ctx.font=(i===thisM?'bold ':'')+'10px Segoe UI,sans-serif';
    ctx.textAlign='center';
    ctx.fillText(BLN[i].slice(0,3), p.x, H-pad.bottom+14);
  });
}

// Interactive Auto-Sliding Guide on Dashboard
const GUIDE_STEPS = [
  {
    badge: 'Panduan Penggunaan · Langkah 1 / 4',
    title: '1. New Document',
    desc: 'Isi formulir BAKL, hitung aging otomatis, lalu bubuhkan TTD/Cap transparan dan unduh PDF/Word atau simpan ke Archive.',
    cta: 'Buka New Document →',
    tab: 'buat'
  },
  {
    badge: 'Panduan Penggunaan · Langkah 2 / 4',
    title: '2. Document Editor',
    desc: 'Unggah file PDF/foto scan, seret area kosong untuk langsung Whiteout, klik 2x untuk ketik teks (Ctrl+B/I/U, Ctrl+[/]), lalu unduh PDF.',
    cta: 'Buka Document Editor →',
    tab: 'scan'
  },
  {
    badge: 'Panduan Penggunaan · Langkah 3 / 4',
    title: '3. Archive (Cloud Sync)',
    desc: 'Seluruh dokumen yang disimpan otomatis masuk ke Archive & tersinkron real-time ke Cloud Supabase agar bisa dibuka dari perangkat mana saja.',
    cta: 'Buka Archive →',
    tab: 'db'
  },
  {
    badge: 'Panduan Penggunaan · Langkah 4 / 4',
    title: '4. Setting & Pengguna',
    desc: 'Atur koneksi database Cloud di menu Setting atau tambah akun tim melalui tombol + Pengguna di bilah atas.',
    cta: 'Buka Setting →',
    tab: 'settings'
  }
];
let guideIdx = 0;
let guideTimer = null;

function showGuideStep(idx) {
  guideIdx = (idx + GUIDE_STEPS.length) % GUIDE_STEPS.length;
  const s = GUIDE_STEPS[guideIdx];
  if ($('#guideStepBadge')) $('#guideStepBadge').textContent = s.badge;
  if ($('#guideTitle')) $('#guideTitle').textContent = s.title;
  if ($('#guideDesc')) $('#guideDesc').textContent = s.desc;
  const cta = $('#guideCta');
  if (cta) {
    cta.textContent = s.cta;
    cta.dataset.t = s.tab;
  }
  $$('.guide-dot').forEach((d, i) => d.classList.toggle('on', i === guideIdx));
}

function startGuideAuto() {
  clearInterval(guideTimer);
  guideTimer = setInterval(() => {
    if (!$('#t-dash')?.classList.contains('hidden')) {
      showGuideStep(guideIdx + 1);
    }
  }, 4500);
}

$('#guideDots')?.addEventListener('click', e => {
  const dot = e.target.closest('.guide-dot');
  if (!dot) return;
  showGuideStep(Number(dot.dataset.step));
  startGuideAuto();
});
$('#guidePrev')?.addEventListener('click', () => { showGuideStep(guideIdx - 1); startGuideAuto(); });
$('#guideNext')?.addEventListener('click', () => { showGuideStep(guideIdx + 1); startGuideAuto(); });
$('#guideCta')?.addEventListener('click', () => {
  const t = $('#guideCta')?.dataset.t;
  if (t === 'settings') {
    switchTab('db');
    setTimeout(() => $('#btnCloudCfg')?.click(), 60);
  } else if (t) {
    switchTab(t);
  }
});
showGuideStep(0);
startGuideAuto();

$('#sidebarCloudPill')?.addEventListener('click', () => {
  switchTab('db');
  setTimeout(() => $('#btnCloudCfg')?.click(), 60);
});

document.addEventListener('click', e => {
  const sw = e.target.closest('.color-swatch');
  if (!sw) return;
  const col = sw.dataset.col;
  const inp = $('#propTextColor');
  if (inp && col) {
    inp.value = col;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  }
});

// Sidebar Settings & Panduan + Global Search
$('#btnSidebarSettings')?.addEventListener('click', () => {
  switchTab('db');
  setTimeout(() => $('#btnCloudCfg')?.click(), 60);
});
$('#btnSidebarHelp')?.addEventListener('click', () => {
  $('#helpModal')?.classList.remove('hidden');
});
$('#btnCloseHelp')?.addEventListener('click', () => $('#helpModal')?.classList.add('hidden'));
$('#btnCloseHelpFoot')?.addEventListener('click', () => $('#helpModal')?.classList.add('hidden'));
$('#globalSearch')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    const val = e.target.value || '';
    switchTab('db');
    if ($('#q')) { $('#q').value = val; renderDB(); }
  }
});

function renderRecent(all) {
  const el=$('#dashRecent'); if(!el) return;
  const sorted=[...all].sort((a,b)=>(b.updated||0)-(a.updated||0)).slice(0,6);
  if(!sorted.length){el.innerHTML='<div class="mu" style="padding:16px 0;text-align:center">Belum ada dokumen tersimpan.</div>';return;}
  el.innerHTML=sorted.map(d=>{
    const isEdit=d.type==='edit', ago=timeAgo(d.updated||0);
    return `<div class="recent-item">
      <div class="recent-dot ${isEdit?'edit':''}"></div>
      <div class="recent-info">
        <div class="recent-pa">${esc(d.pa||'(No PA kosong)')}</div>
        <div class="recent-meta">${esc(d.kedua?.nama||'—')} · PTL: ${esc(d.ptl||'—')}</div>
      </div>
      <div class="recent-time">${ago}</div>
    </div>`;
  }).join('');
}

function renderPTLBoard(all) {
  const el=$('#dashPTL'); if(!el) return;
  const counts={};
  all.forEach(d=>{if(d.ptl)counts[d.ptl]=(counts[d.ptl]||0)+1;});
  const sorted=Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,6);
  if(!sorted.length){el.innerHTML='<div class="mu" style="padding:12px 0;text-align:center">Belum ada data PTL.</div>';return;}
  const medalSvg = n => `<svg class="ico" style="width:16px;height:16px;color:${n===1?'#D97706':n===2?'#64748B':'#B45309'}" viewBox="0 0 24 24"><path d="M7 2h10l-3 6h-4L7 2Z"/><circle cx="12" cy="15" r="6"/><text x="12" y="18" text-anchor="middle" font-size="8" font-weight="800" fill="currentColor" stroke="none">${n}</text></svg>`;
  el.innerHTML=sorted.map(([name,cnt],i)=>`
    <div class="ptl-row">
      <div class="ptl-rank">${i<3 ? medalSvg(i+1) : (i+1)}</div>
      <div class="ptl-name">${esc(name)}</div>
      <div class="ptl-count">${cnt} dok</div>
    </div>`).join('');
}

function timeAgo(ts) {
  const s=Math.floor((Date.now()-ts)/1000);
  if(s<60)   return 'Baru saja';
  if(s<3600) return Math.floor(s/60)+' mnt lalu';
  if(s<86400)return Math.floor(s/3600)+' jam lalu';
  return Math.floor(s/86400)+' hari lalu';
}

/* ================================================================
   DATABASE TAB
   ================================================================ */
async function renderDB() {
  const q  = $('#q')?.value.toLowerCase()||'';
  const roleFilter = $('#filterRole')?.value || '';
  const A  = await docAll();
  updateAdminNotifCount(A);
  const L  = A.sort((a,b)=>(b.updated||0)-(a.updated||0))
              .filter(d => {
                const matchText = JSON.stringify([d.pa, d.kedua?.nama, d.ptl, d.updatedBy, d.createdBy, d.updatedRole, d.createdRole]).toLowerCase().includes(q);
                if (roleFilter === '__pending__') {
                  return matchText && isNeedsApproval(d) && d.approvalStatus !== 'approved' && d.approvalStatus !== 'rejected';
                }
                const matchRole = !roleFilter || d.updatedRole === roleFilter || d.createdRole === roleFilter;
                return matchText && matchRole;
              });
  const buatList = L.filter(d => d.type !== 'edit');
  const editList = L.filter(d => d.type === 'edit');

  const stats=$('#stats');
  if(stats){
    const statItems = [
      ['Total Dokumen',   A.length, '<svg class="ico" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h6"/></svg>'],
      ['Dibuat di Sini',  A.filter(d=>d.type!=='edit').length, '<svg class="ico" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12" stroke-width="2.6"/></svg>'],
      ['Hasil Edit Scan', A.filter(d=>d.type==='edit').length, '<svg class="ico" viewBox="0 0 24 24"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z"/></svg>'],
    ];
    stats.innerHTML=statItems.map(([label,val,ico])=>`<div class="stat"><div class="stat-top"><div><b>${val}</b><span>${label}</span></div><span class="stat-ico">${ico}</span></div></div>`).join('');
  }

  const renderAuthor = d => {
    const owner = d.createdBy || d.updatedBy || '—';
    const r = d.createdRole || d.updatedRole || '';
    const extraEditors = Array.isArray(d.editedAlsoBy) && d.editedAlsoBy.length
      ? `<div class="mu" style="font-size:11px;margin-top:2px">Diedit lagi oleh: <b>${esc(d.editedAlsoBy.join(', '))}</b></div>`
      : '';
    let apv = '';
    if (isNeedsApproval(d)) {
      if (d.approvalStatus === 'approved') apv = ' <span class="approval-badge approved">✓ Approved</span>';
      else if (d.approvalStatus === 'rejected') apv = ' <span class="approval-badge rejected">✕ Ditolak</span>';
      else apv = ' <span class="approval-badge pending">⏳ Pending</span>';
    }
    return `<div><b>${esc(owner)}</b>${r ? ` <span class="badge badge-buat" style="font-size:10px;padding:1px 6px">${esc(r)}</span>` : ''}${apv}${extraEditors}</div>`;
  };

  const isAdm = isMainAdminUser();
  const canDeleteDoc = d => isAdm || (d.createdBy === curUser()) || (!d.createdBy && d.updatedBy === curUser());
  const renderRows = (list, isEdit) => list.map(d => {
    const editAct = isEdit ? 'open-edit' : 'open';
    const isRejected = d.approvalStatus === 'rejected';
    return `
    <tr data-rowid="${d.id}" style="cursor:pointer" title="Klik 2x untuk Review Dokumen">
      <td>${new Date(d.updated||0).toLocaleString('id-ID')}</td>
      <td><b>${esc(d.pa||'—')}</b></td>
      <td>${esc(d.kedua?.nama||'—')}</td>
      <td>${esc(d.ptl||'—')}</td>
      <td>${renderAuthor(d)}</td>
      <td class="row" style="gap:6px">
        ${isRejected ? `<button class="btn warn sm" style="background:var(--warn);color:#fff" data-a="${editAct}" data-id="${d.id}" title="Perbaiki dokumen yang ditolak"><svg class="ico" style="width:13px;height:13px" viewBox="0 0 24 24"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/></svg> Perbaiki</button>` : ''}
        <button class="btn g sm" data-a="pdf" data-id="${d.id}" title="Download PDF"><svg class="ico" style="width:13px;height:13px" viewBox="0 0 24 24"><path d="M12 4v11m0 0-4-4m4 4 4-4"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg> PDF</button>
        ${isAdm && isNeedsApproval(d) ? `<button class="btn ok sm" data-a="approve" data-id="${d.id}" title="Approve"><svg class="ico" style="width:13px;height:13px" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12" stroke-width="2.6"/></svg></button><button class="btn g sm" data-a="reject" data-id="${d.id}" title="Tolak">✕</button>` : ''}
        ${canDeleteDoc(d) ? `<button class="btn d sm" data-a="del" data-id="${d.id}" title="Hapus (Verifikasi 2 Langkah)"><svg class="ico" style="width:13px;height:13px" viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/><path d="M10 11v5M14 11v5"/></svg></button>` : ''}
      </td>
    </tr>`;
  }).join('') ||
    '<tr><td colspan="6" class="mu" style="text-align:center;padding:16px">Belum ada data.</td></tr>';

  $('#dbb').innerHTML = `
    <tr class="db-section-header"><th colspan="6" style="background:var(--pr-light);color:var(--pr);font-size:12px;padding:8px 12px;text-align:left;"><span style="display:inline-flex;align-items:center;gap:6px"><svg class="ico" style="width:14px;height:14px" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h6"/></svg> BAKL Dibuat (${buatList.length})</span></th></tr>
    <tr><th>Waktu Simpan</th><th>No PA</th><th>Pihak Kedua</th><th>PTL</th><th>Akun / Pengedit</th><th>Aksi</th></tr>
    ${renderRows(buatList, false)}
    <tr class="db-section-header"><th colspan="6" style="background:var(--ok-light);color:var(--ok);font-size:12px;padding:8px 12px;text-align:left;"><span style="display:inline-flex;align-items:center;gap:6px"><svg class="ico" style="width:14px;height:14px" viewBox="0 0 24 24"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z"/></svg> BAKL Hasil Edit Scan (${editList.length})</span></th></tr>
    <tr><th>Waktu Simpan</th><th>No PA</th><th>Pihak Kedua</th><th>PTL</th><th>Akun / Pengedit</th><th>Aksi</th></tr>
    ${renderRows(editList, true)}
  `;
}

/* ================================================================
   PROFILE TAB & ADMIN MANAGEMENT
   ================================================================ */
async function renderProfile() {
  const u = curUser();
  const r = curRole();
  if ($('#profName')) $('#profName').textContent = u || '—';
  if ($('#profRole')) $('#profRole').textContent = r || '—';

  const lbl = $('#profOrgLabel');
  const inp = $('#profOrgInput');
  if (lbl) {
    if (r === 'Magang') lbl.textContent = 'Asal Kampus';
    else if (r === 'PKL') lbl.textContent = 'Asal Sekolah (SMK)';
    else lbl.textContent = 'Keterangan / Divisi';
  }

  let curOrg = localStorage.getItem('bakl_org_' + u) || '';
  let isActive = true;
  if (u !== ADMIN_USER) {
    const cloudU = await cloudGetUser(u);
    const localU = users().find(x => x.u === u);
    const uData = cloudU || localU;
    if (uData) {
      if (uData.org !== undefined) curOrg = uData.org;
      isActive = uData.active !== false;
    }
  }
  if (inp) inp.value = curOrg;
  const st = $('#profStatus');
  if (st) {
    st.textContent = isActive ? 'Aktif' : 'Nonaktif';
    st.className = 'status-pill ' + (isActive ? 'active' : 'inactive');
  }

  const all = await docAll();
  const myDocs = all.filter(d => d.updatedBy === u || d.createdBy === u);
  if ($('#profTot'))  $('#profTot').textContent = myDocs.length;
  if ($('#profBuat')) $('#profBuat').textContent = myDocs.filter(d => d.type !== 'edit').length;
  if ($('#profEdit')) $('#profEdit').textContent = myDocs.filter(d => d.type === 'edit').length;
  renderBarChart(myDocs, '#profChart', 170);

  const admPanel = $('#adminPanel');
  if (admPanel) admPanel.classList.toggle('hidden', !isMainAdminUser());
  if (isMainAdminUser()) await renderAdminPanel(all);
}

$('#btnSaveProfOrg')?.addEventListener('click', async () => {
  const u = curUser();
  const org = ($('#profOrgInput')?.value || '').trim();
  const msg = $('#profOrgMsg');
  localStorage.setItem('bakl_org_' + u, org);
  if (u !== ADMIN_USER) {
    const L = users();
    const uData = (await cloudGetUser(u)) || L.find(x => x.u === u);
    if (uData) {
      uData.org = org;
      const idx = L.findIndex(x => x.u === u);
      if (idx >= 0) L[idx] = uData; else L.push(uData);
      localStorage.setItem('bakl_users', JSON.stringify(L));
      await cloudSaveUser(uData);
    }
  }
  if (msg) {
    msg.innerHTML = '<span class="ok">✓ Informasi profile tersimpan!</span>';
    setTimeout(() => { if (msg) msg.textContent = ''; }, 2500);
  }
});

async function renderAdminPanel(allDocs) {
  const docs = allDocs || await docAll();
  const uList = await cloudGetAllUsers();
  // Also include any account names seen in docs (e.g. Dcera) that aren't in uList yet
  const knownNames = new Set([ADMIN_USER.toLowerCase(), ...uList.map(x => x.u.toLowerCase())]);
  docs.forEach(d => {
    [d.createdBy, d.updatedBy].forEach(name => {
      if (name && !knownNames.has(name.toLowerCase())) {
        knownNames.add(name.toLowerCase());
        uList.push({ u: name, role: d.createdRole || d.updatedRole || 'Magang', org: '', active: true, discovered: true });
      }
    });
  });

  const tbody = $('#adminUserList');
  if (tbody) {
    const allAccounts = [{ u: ADMIN_USER, role: 'Admin', org: localStorage.getItem('bakl_org_' + ADMIN_USER) || 'PT PLN ICON PLUS', active: true, isMain: true }, ...uList];
    tbody.innerHTML = allAccounts.map(acc => {
      const totalByUser = docs.filter(d => (d.createdBy || d.updatedBy) === acc.u || d.updatedBy === acc.u).length;
      return `
      <tr>
        <td><b>${esc(acc.u)}</b></td>
        <td><span class="badge badge-buat">${esc(acc.role || 'Staff')}</span></td>
        <td>${esc(acc.org || '—')}</td>
        <td><b>${totalByUser}</b> dok</td>
        <td><span class="status-pill ${acc.active === false ? 'inactive' : 'active'}">${acc.active === false ? 'Nonaktif' : 'Aktif'}</span></td>
        <td>${acc.isMain ? '<span class="mu">Admin Utama</span>' : `<button type="button" class="btn ${acc.active === false ? 'ok' : 'd'} sm" data-toggle-user="${esc(acc.u)}">${acc.active === false ? 'Aktifkan' : 'Nonaktifkan'}</button>`}</td>
      </tr>`;
    }).join('');
  }

  const apvBody = $('#adminApprovalList');
  if (apvBody) {
    const docs = (allDocs || await docAll()).filter(isNeedsApproval).sort((a,b) => (b.updated||0)-(a.updated||0));
    apvBody.innerHTML = docs.map(d => {
      const stBadge = d.approvalStatus === 'approved'
        ? '<span class="approval-badge approved">✓ Approved</span>'
        : d.approvalStatus === 'rejected'
          ? '<span class="approval-badge rejected">✕ Ditolak</span>'
          : '<span class="approval-badge pending">⏳ Pending</span>';
      return `<tr>
        <td>${new Date(d.updated||0).toLocaleString('id-ID')}</td>
        <td><b>${esc(d.pa||'—')}</b></td>
        <td>${esc(d.kedua?.nama||'—')}</td>
        <td>${esc(d.updatedBy||d.createdBy||'—')} <span class="badge badge-buat">${esc(d.updatedRole||d.createdRole||'')}</span></td>
        <td>${stBadge}</td>
        <td class="row" style="gap:6px">
          <button class="btn ok sm" data-apv-doc="${d.id}" data-apv-val="approved">✓ Approve</button>
          <button class="btn d sm" data-apv-doc="${d.id}" data-apv-val="rejected">✕ Tolak</button>
        </td>
      </tr>`;
    }).join('') || '<tr><td colspan="6" class="mu" style="text-align:center;padding:14px">Belum ada dokumen dari Magang / PKL.</td></tr>';
  }
}

$('#adminUserList')?.addEventListener('click', async e => {
  const btn = e.target.closest('[data-toggle-user]');
  if (!btn || !isMainAdminUser()) return;
  const targetU = btn.dataset.toggleUser;
  const L = users();
  let uData = (await cloudGetUser(targetU)) || L.find(x => x.u === targetU);
  if (!uData) {
    uData = { u: targetU, role: 'Magang', org: '', active: true, h: '' };
  }
  const willActivate = (uData.active === false);
  const actionLabel = willActivate ? 'mengaktifkan' : 'menonaktifkan';
  if (!confirm(`Langkah 1/2: Yakin ingin ${actionLabel} akun "${targetU}"?`)) return;
  const step2 = prompt(`Verifikasi 2 Langkah:\nKetik KONFIRMASI (huruf besar) untuk ${actionLabel} akun "${targetU}":`);
  if (step2 !== 'KONFIRMASI') { alert('Perubahan status akun dibatalkan.'); return; }

  uData.active = willActivate;
  const idx = L.findIndex(x => x.u === targetU);
  if (idx >= 0) L[idx] = uData; else L.push(uData);
  localStorage.setItem('bakl_users', JSON.stringify(L));
  await cloudSaveUser(uData);
  await renderAdminPanel();
});

$('#adminApprovalList')?.addEventListener('click', async e => {
  const btn = e.target.closest('[data-apv-doc]');
  if (!btn || !isMainAdminUser()) return;
  const all = await docAll();
  const d = all.find(x => x.id === btn.dataset.apvDoc);
  if (!d) return;
  d.approvalStatus = btn.dataset.apvVal;
  d.approvedBy = curUser();
  d.approvedAt = Date.now();
  await docPut(d);
  const fresh = await docAll();
  updateAdminNotifCount(fresh);
  await renderAdminPanel(fresh);
});

$('#q').oninput = renderDB;
$('#filterRole')?.addEventListener('change', renderDB);
$('#exp').onclick = async () => {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(await docAll())],{type:'application/json'}));
  a.download='database_bakl.json'; a.click();
};

$('#dbb').onclick = async e => {
  const b=e.target.closest('button'); if(!b) return;
  const all=await docAll(), d=all.find(x=>x.id===b.dataset.id);
  if(!d) return;
  if(b.dataset.a==='del'){
    const allowed = isMainAdminUser() || (d.createdBy === curUser()) || (!d.createdBy && d.updatedBy === curUser());
    if (!allowed) { alert('Anda hanya dapat menghapus dokumen yang dibuat oleh akun Anda sendiri.'); return; }
    if (!confirm(`Langkah 1/2: Yakin ingin menghapus dokumen "${d.pa || 'Tanpa No PA'}"?`)) return;
    const step2 = prompt('Verifikasi 2 Langkah:\nKetik HAPUS (huruf besar) untuk menghapus permanen:');
    if (step2 !== 'HAPUS') { alert('Penghapusan dibatalkan.'); return; }
    await docDel(d.id); renderDB(); renderDashboard();
  } else if(b.dataset.a==='approve' || b.dataset.a==='reject'){
    if (!isMainAdminUser()) return;
    d.approvalStatus = b.dataset.a === 'approve' ? 'approved' : 'rejected';
    d.approvedBy = curUser();
    d.approvedAt = Date.now();
    await docPut(d);
    await renderDB();
    await renderDashboard();
  } else if(b.dataset.a==='open'){
    D=d; D.sig={...SIG,...d.sig}; fill(); render(); switchTab('buat');
  } else if(b.dataset.a==='open-edit'){
    if (d.previewDataUrl) {
      const im = new Image();
      im.onload = () => {
        base = document.createElement('canvas');
        base.width = im.width; base.height = im.height;
        base.getContext('2d').drawImage(im, 0, 0);
        foxitElements = []; foxitUndoStack = []; foxitRedoStack = []; selectedEl = null;
        setupFoxitCanvasSize(im.width, im.height);
        switchTab('scan');
        $('#ocrMsg').textContent = 'Dokumen tersimpan dimuat kembali ke editor.';
      };
      im.src = d.previewDataUrl;
    } else {
      alert('Pratinjau gambar tidak tersimpan untuk dokumen ini.');
    }
  } else if(d.type==='edit'){
    if(d.pdf){
      const a=document.createElement('a');
      a.href=URL.createObjectURL(d.pdf);
      a.download=d.fname; a.click();
    } else if (d.previewDataUrl) {
      const pdf = new jspdf.jsPDF({ unit:'mm', format:'a4', orientation:'portrait' });
      pdf.addImage(d.previewDataUrl, 'PNG', 0, 0, 210, 297);
      pdf.save(d.fname || 'BAKL_EditScan.pdf');
    } else {
      alert('File PDF tidak tersimpan. Unduh ulang dari halaman Scan & Edit.');
    }
  } else {
    const prevD=D; D=d; D.sig={...SIG,...d.sig};
    fill(); render();
    await new Promise(r=>setTimeout(r,100));
    await makePDF(d);
    D=prevD; fill(); render();
  }
};

/* Double-click row (or tap on mobile) -> Document Review Modal */
let _reviewDoc = null;
async function openReviewModal(docId) {
  const all = await docAll();
  const d = all.find(x => x.id === docId);
  if (!d) return;
  _reviewDoc = d;
  if ($('#reviewTitle')) $('#reviewTitle').textContent = `📄 Review: ${d.pa || 'Dokumen BAKL'}`;
  if ($('#reviewMeta')) {
    const owner = d.createdBy || d.updatedBy || '—';
    const extra = Array.isArray(d.editedAlsoBy) && d.editedAlsoBy.length ? ` · Diedit lagi oleh: ${d.editedAlsoBy.join(', ')}` : '';
    $('#reviewMeta').textContent = `Dibuat oleh: ${owner} (${d.createdRole || d.updatedRole || 'Staff'})${extra} · Terakhir disimpan: ${new Date(d.updated||0).toLocaleString('id-ID')}`;
  }
  const body = $('#reviewBody');
  if (body) {
    if (d.type === 'edit') {
      body.innerHTML = d.previewDataUrl
        ? `<img src="${d.previewDataUrl}" alt="Preview BAKL">`
        : '<div class="mu" style="color:#fff;padding:24px">Pratinjau gambar tidak tersedia.</div>';
    } else {
      const prevD = D; D = d; D.sig = { ...SIG, ...d.sig };
      render();
      const sheetHtml = $('#sheet')?.innerHTML || '';
      D = prevD; fill(); render();
      body.innerHTML = `<div class="sheet" style="transform:scale(0.82);transform-origin:top center;margin-bottom:-180px;text-align:left">${sheetHtml}</div>`;
    }
  }
  if ($('#btnReviewEdit')) {
    $('#btnReviewEdit').classList.toggle('hidden', window.innerWidth <= 768 && d.type === 'edit');
  }
  $('#docReviewModal')?.classList.remove('hidden');
}

$('#btnReviewEdit')?.addEventListener('click', () => {
  if (!_reviewDoc) return;
  const d = _reviewDoc;
  $('#docReviewModal')?.classList.add('hidden');
  if (d.type === 'edit') {
    if (d.previewDataUrl) {
      const im = new Image();
      im.onload = () => {
        base = document.createElement('canvas');
        base.width = im.width; base.height = im.height;
        base.getContext('2d').drawImage(im, 0, 0);
        foxitElements = []; foxitUndoStack = []; foxitRedoStack = []; selectedEl = null;
        setupFoxitCanvasSize(im.width, im.height);
        switchTab('scan');
        $('#ocrMsg').textContent = 'Dokumen tersimpan dimuat kembali ke editor.';
      };
      im.src = d.previewDataUrl;
    }
  } else {
    D = d; D.sig = { ...SIG, ...d.sig };
    fill(); render(); switchTab('buat');
  }
});

$('#dbb')?.addEventListener('dblclick', e => {
  if (e.target.closest('button')) return;
  const tr = e.target.closest('tr[data-rowid]');
  if (tr) openReviewModal(tr.dataset.rowid);
});
$('#dbb')?.addEventListener('click', e => {
  if (window.innerWidth > 768 || e.target.closest('button')) return;
  const tr = e.target.closest('tr[data-rowid]');
  if (tr) openReviewModal(tr.dataset.rowid);
});
$('#btnCloseReview')?.addEventListener('click', () => $('#docReviewModal')?.classList.add('hidden'));
$('#btnCloseReviewFoot')?.addEventListener('click', () => $('#docReviewModal')?.classList.add('hidden'));
$('#btnReviewPdf')?.addEventListener('click', async () => {
  if (!_reviewDoc) return;
  const d = _reviewDoc;
  if (d.type === 'edit') {
    if (d.previewDataUrl) {
      const pdf = new jspdf.jsPDF({ unit:'mm', format:'a4', orientation:'portrait' });
      pdf.addImage(d.previewDataUrl, 'PNG', 0, 0, 210, 297);
      pdf.save(d.fname || 'BAKL_EditScan.pdf');
    }
  } else {
    const prevD = D; D = d; D.sig = { ...SIG, ...d.sig };
    fill(); render();
    await new Promise(r => setTimeout(r, 100));
    await makePDF(d);
    D = prevD; fill(); render();
  }
});


/* ------------------------------------------------------------------ Draggable Cap & TTD in Preview Sheet */
{
  let dragSig = null;
  let dragStart = { x: 0, y: 0 };
  let initialOffset = { x: 0, y: 0 };

  const onDragStart = (clientX, clientY, target) => {
    const img = target.closest('#sheet img[data-sigtype]');
    if (!img) return;
    dragSig = img;
    const type = img.dataset.sigtype;
    D.sigOffsets = D.sigOffsets || {};
    D.sigOffsets[type] = D.sigOffsets[type] || { x: 0, y: 0 };
    initialOffset = { ...D.sigOffsets[type] };
    dragStart = { x: clientX, y: clientY };
  };

  const onDragMove = (clientX, clientY) => {
    if (!dragSig) return;
    const type = dragSig.dataset.sigtype;
    const z = typeof curZoom !== 'undefined' ? curZoom : 1;
    const dx = Math.round((clientX - dragStart.x) / z);
    const dy = Math.round((clientY - dragStart.y) / z);
    D.sigOffsets[type].x = initialOffset.x + dx;
    D.sigOffsets[type].y = initialOffset.y + dy;
    const baseTranslate = type.endsWith('cap') ? '-65%' : '-35%';
    dragSig.style.transform = `translate(calc(${baseTranslate} + ${D.sigOffsets[type].x}px), calc(-50% + ${D.sigOffsets[type].y}px))`;
  };

  const onDragEnd = () => {
    if (dragSig) {
      dragSig = null;
      if (typeof autosave === 'function') autosave();
    }
  };

  document.addEventListener('mousedown', e => onDragStart(e.clientX, e.clientY, e.target));
  document.addEventListener('mousemove', e => { if (dragSig) { e.preventDefault(); onDragMove(e.clientX, e.clientY); } });
  document.addEventListener('mouseup', onDragEnd);

  document.addEventListener('touchstart', e => {
    if (e.touches[0]) onDragStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (dragSig && e.touches[0]) { onDragMove(e.touches[0].clientX, e.touches[0].clientY); }
  }, { passive: true });
  document.addEventListener('touchend', onDragEnd);
}

/* ------------------------------------------------------------------ Signature Pad Modal (Tulis Tangan Manual) */
{
  const modal = $('#sigPadModal');
  const scv = $('#sigCanvas');
  let sctx = scv ? scv.getContext('2d') : null;
  let isDrawing = false;
  let targetSigKey = 'p1ttd';
  let hasStrokes = false;

  const getPos = e => {
    const r = scv.getBoundingClientRect();
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: (cx - r.left) * (scv.width / r.width),
      y: (cy - r.top) * (scv.height / r.height)
    };
  };

  const startDraw = e => {
    isDrawing = true;
    hasStrokes = true;
    const p = getPos(e);
    sctx.beginPath();
    sctx.moveTo(p.x, p.y);
  };

  const moveDraw = e => {
    if (!isDrawing) return;
    const p = getPos(e);
    sctx.lineWidth = 3;
    sctx.lineCap = 'round';
    sctx.lineJoin = 'round';
    sctx.strokeStyle = '#000000';
    sctx.lineTo(p.x, p.y);
    sctx.stroke();
  };

  const stopDraw = () => { isDrawing = false; };

  if (scv) {
    scv.addEventListener('mousedown', startDraw);
    scv.addEventListener('mousemove', moveDraw);
    window.addEventListener('mouseup', stopDraw);

    scv.addEventListener('touchstart', e => { e.preventDefault(); startDraw(e); }, { passive: false });
    scv.addEventListener('touchmove', e => { e.preventDefault(); moveDraw(e); }, { passive: false });
    scv.addEventListener('touchend', stopDraw);
  }

  const clearCanvas = () => {
    if (!sctx) return;
    // Fill white so toDataURL captures white background (not transparent black)
    sctx.fillStyle = '#FFFFFF';
    sctx.fillRect(0, 0, scv.width, scv.height);
    hasStrokes = false;
  };

  $('#btnClearSigCanvas')?.addEventListener('click', clearCanvas);
  $('#btnCloseSigPad')?.addEventListener('click', () => modal?.classList.add('hidden'));
  $('#btnCancelSigPad')?.addEventListener('click', () => modal?.classList.add('hidden'));

  // Open modal from buttons (Buat BAKL)
  document.addEventListener('click', e => {
    const btn = e.target.closest('.btn-draw-sig');
    if (!btn) return;
    targetSigKey = btn.dataset.draw || 'p1ttd';
    const title = $('#sigModalTitle');
    if (title) {
      const labels = { p1cap:'Cap PLN', p1ttd:'TTD PTL (Pihak Pertama)', p2cap:'Cap Pihak Kedua', p2ttd:'TTD Pihak Kedua' };
      title.textContent = 'Gambar ' + (labels[targetSigKey] || 'Tanda Tangan');
    }
    clearCanvas();
    modal?.classList.remove('hidden');
  });

  // Open modal from Foxit Editor (Edit BAKL)
  $('#btnFoxitDrawSig')?.addEventListener('click', () => {
    targetSigKey = 'foxit_canvas';
    const title = $('#sigModalTitle');
    if (title) title.textContent = '✍️ Tulis Tanda Tangan Manual';
    clearCanvas();
    modal?.classList.remove('hidden');
  });

  // Apply drawn signature
  $('#btnApplySigPad')?.addEventListener('click', async () => {
    if (!hasStrokes) {
      alert('Tulis tanda tangan terlebih dahulu pada kotak putih.');
      return;
    }
    // Export canvas as PNG — white background already set by clearCanvas
    // Then removeBg will detect the white background and make it transparent
    const croppedUrl = scv.toDataURL('image/png');
    const cleaned = await removeBg(croppedUrl);

    if (targetSigKey === 'foxit_canvas') {
      placeSignElement(cleaned, 'TTD Manual');
    } else {
      SIG[targetSigKey] = cleaned;
      D.sig[targetSigKey] = cleaned;
      await saveAccountSigs();
      updateSigPreviews();
      render();
      autosave();
    }
    modal?.classList.add('hidden');
  });
}


/* ================================================================
   SCAN & EDIT: MINI FOXIT PDF EDITOR ENGINE
   Features:
   - Whiteout (Auto Paper Color, Pipette, Pure White)
   - Clone Paper Texture (Sample clean patch & paste over old text)
   - Pipette / Eyedropper (Sample paper color from scan)
   - Text Tool (Tahoma/Arial/Times, Rotatable -15°..+15°, Opacity 30%..100%, Blur/Aging 0..2px)
   - Fill & Sign (Cap & TTD placement, scaling, rotation)
   - Interactive Move / Drag, Selection Handles, Keyboard Nudge & Delete
   - Undo (Ctrl+Z) & Redo (Ctrl+Y)
   - OCR Drawer with One-Click "Tempel Teks" and Auto-Whiteout
   - Export to A4 PDF with standard naming & IndexedDB sync
   ================================================================ */
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

let base = null;           // Source scan canvas
let scanName = '';         // Uploaded file name
let foxitElements = [];    // Element stack: whiteout, clone, text, sign
let selectedEl = null;     // Currently selected element
let currentTool = 'select';// 'select' | 'whiteout' | 'clone' | 'pipette' | 'text' | 'sign'
let currentPipetteColor = '#FFFFFF';
let cachedPatchCanvas = null; // Canvas storing sampled paper texture
let clonePhase = 'sample'; // 'sample' | 'apply'
let scanZoom = 1.0;
let isDraggingEl = false;
let dragStartPos = { x: 0, y: 0 };
let elStartPos = { x: 0, y: 0 };
let toolDragBox = null;    // { x0, y0, x1, y1 } for drawing rubberband
let F = {};                // OCR detected fields

// History Stack for Undo / Redo
const historyStack = [];
let historyIndex = -1;

function copyCanvas(src) {
  if (!src) return null;
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}

function cloneElements(els) {
  return els.map(el => {
    const copy = { ...el };
    if (el.patchCanvas) copy.patchCanvas = copyCanvas(el.patchCanvas);
    return copy;
  });
}

function pushHistory() {
  if (historyIndex < historyStack.length - 1) {
    historyStack.splice(historyIndex + 1);
  }
  historyStack.push(cloneElements(foxitElements));
  if (historyStack.length > 40) historyStack.shift();
  else historyIndex++;
  updateUndoRedoUI();
}

function updateUndoRedoUI() {
  const uBtn = $('#btnUndo');
  const rBtn = $('#btnRedo');
  if (uBtn) uBtn.disabled = historyIndex <= 0;
  if (rBtn) rBtn.disabled = historyIndex >= historyStack.length - 1;
}

function undo() {
  if (historyIndex > 0) {
    historyIndex--;
    foxitElements = cloneElements(historyStack[historyIndex]);
    selectedEl = null;
    syncPropsUI();
    renderFoxitDoc();
    renderFoxitOverlay();
    updateUndoRedoUI();
  }
}

function redo() {
  if (historyIndex < historyStack.length - 1) {
    historyIndex++;
    foxitElements = cloneElements(historyStack[historyIndex]);
    selectedEl = null;
    syncPropsUI();
    renderFoxitDoc();
    renderFoxitOverlay();
    updateUndoRedoUI();
  }
}

function genElId() {
  return 'fx_' + Math.random().toString(36).substr(2, 9);
}

/* ------------------------------------------------------------------ Canvas & Document Geometry */
const cv = $('#cv');
const ov = $('#ov');
const desk = $('#foxitDesk');

function getDocStandardFs() {
  if (!cv || !cv.width) return 25;
  // A4 = 595.28 pt. Standar BAKL 10pt Tahoma = (10 / 595.28) * cv.width
  return Math.max(14, Math.round((10 / 595.28) * cv.width));
}

function getCanvasPos(e) {
  const r = ov.getBoundingClientRect();
  const scaleX = ov.width / r.width;
  const scaleY = ov.height / r.height;
  return {
    x: Math.round((e.clientX - r.left) * scaleX),
    y: Math.round((e.clientY - r.top) * scaleY)
  };
}

function setScanZoom(z) {
  scanZoom = Math.max(0.2, Math.min(3.0, z));
  if (cv && cv.width) {
    const w = Math.round(cv.width * scanZoom);
    const h = Math.round(cv.height * scanZoom);
    cv.style.width = ov.style.width = w + 'px';
    cv.style.height = ov.style.height = h + 'px';
  }
  const zv = $('#zoomVal2');
  if (zv) zv.textContent = Math.round(scanZoom * 100) + '%';
}

function fitScanZoom() {
  if (!desk || !cv || !cv.width) return;
  const availW = desk.clientWidth - 48;
  const availH = desk.clientHeight - 48;
  if (availW > 100 && cv.width > 0) {
    const z = Math.min(availW / cv.width, (availH > 200 ? availH / cv.height : 1.0));
    setScanZoom(Math.min(1.0, Math.max(0.3, z)));
  }
}

/* ------------------------------------------------------------------ File Upload & Loader */
async function handleScanFile(f) {
  scanName = f.name;
  const m = $('#ocrMsg');
  if (m) m.textContent = 'Memuat dokumen scan…';

  base = document.createElement('canvas');

  if (f.type === 'application/pdf') {
    try {
      const pdfDoc = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
      const pg = await pdfDoc.getPage(1);
      const vp = pg.getViewport({ scale: 2.5 }); // High DPI rendering
      base.width = vp.width; base.height = vp.height;
      await pg.render({ canvasContext: base.getContext('2d'), viewport: vp }).promise;
    } catch(err) {
      alert('Gagal membaca PDF: ' + err.message);
      return;
    }
  } else {
    try {
      const im = await createImageBitmap(f);
      base.width = im.width; base.height = im.height;
      base.getContext('2d').drawImage(im, 0, 0);
    } catch(err) {
      alert('Gagal membaca gambar: ' + err.message);
      return;
    }
  }

  cv.width = ov.width = base.width;
  cv.height = ov.height = base.height;

  // Show editor stage, hide empty state
  $('#foxitEmptyState')?.classList.add('hidden');
  $('#cvwWrapper')?.classList.remove('hidden');

  foxitElements = [];
  selectedEl = null;
  cachedPatchCanvas = null;
  clonePhase = 'sample';
  historyStack.length = 0;
  historyIndex = -1;
  pushHistory();

  // Initial font size
  const defFs = getDocStandardFs();
  const fsInput = $('#propFontSize');
  if (fsInput) fsInput.value = defFs;

  setTimeout(fitScanZoom, 80);

  if (m) m.textContent = 'Dokumen siap diedit. Gunakan ribbon di atas untuk Whiteout, Klon Kertas, Teks, atau Cap & TTD.';
  renderFoxitDoc();
  renderFoxitOverlay();
}

$('#pdfIn').onchange = e => { const f = e.target.files[0]; if (f) handleScanFile(f); };
const pdfDrop = $('#pdfInDrop');
if (pdfDrop) pdfDrop.onchange = e => { const f = e.target.files[0]; if (f) handleScanFile(f); };

const zone = $('#uploadZone');
if (zone) {
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.style.borderColor = 'var(--bd-focus)'; });
  zone.addEventListener('dragleave', () => { zone.style.borderColor = ''; });
  zone.addEventListener('drop', e => {
    e.preventDefault(); zone.style.borderColor = '';
    const f = e.dataTransfer.files[0]; if (f) handleScanFile(f);
  });
}

/* ------------------------------------------------------------------ Background Paper Sampling */
function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(x => {
    const h = Math.max(0, Math.min(255, Math.round(x))).toString(16);
    return h.length === 1 ? '0' + h : h;
  }).join('');
}

function bgColor(ctx, b) {
  const p = [];
  const g = (x, y, w, h) => {
    x = Math.max(0, x | 0); y = Math.max(0, y | 0);
    if (w < 1 || h < 1) return;
    const d = ctx.getImageData(x, y, w | 0, h | 0).data;
    for (let i = 0; i < d.length; i += 4) p.push([d[i], d[i + 1], d[i + 2]]);
  };
  const w = b.x1 - b.x0, hh = b.y1 - b.y0;
  g(b.x0, b.y0 - 6, w, 5);
  g(b.x0, b.y1 + 1, w, 5);
  g(b.x0 - 8, b.y0, 6, hh);
  g(b.x1 + 2, b.y0, 6, hh);
  if (!p.length) return '#ffffff';
  p.sort((a, c) => (c[0] + c[1] + c[2]) - (a[0] + a[1] + a[2]));
  const t = p.slice(0, Math.ceil(p.length / 2));
  const m = i => t.map(x => x[i]).sort((a, c) => a - c)[t.length >> 1];
  return rgbToHex(m(0), m(1), m(2));
}

/* ------------------------------------------------------------------ Element Measurement & Hit Testing */
function getTextMetrics(el, ctx) {
  ctx.save();
  ctx.font = (el.italic ? 'italic ' : '') + (el.bold ? 'bold ' : '') + el.fontSize + 'px ' + el.fontFamily;
  const m = ctx.measureText(el.text || ' ');
  ctx.restore();
  return {
    w: Math.max(20, m.width),
    h: Math.max(16, el.fontSize * 1.25)
  };
}

function hitTest(x, y) {
  const ctx = ov.getContext('2d');
  // Check from topmost element to bottom
  for (let i = foxitElements.length - 1; i >= 0; i--) {
    const el = foxitElements[i];
    if (el.type === 'whiteout' || el.type === 'clone') {
      if (x >= el.x && x <= el.x + el.w && y >= el.y && y <= el.y + el.h) return el;
    } else if (el.type === 'text') {
      const dims = getTextMetrics(el, ctx);
      // Transform test point into local un-rotated coordinates
      const rad = -((el.rotate || 0) * Math.PI) / 180;
      const dx = x - el.x;
      const dy = y - el.y;
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
      if (lx >= -4 && lx <= dims.w + 6 && ly >= -4 && ly <= dims.h + 4) return el;
    } else if (el.type === 'sign') {
      const sc = el.scale || 1.0;
      const w = el.w * sc;
      const h = el.h * sc;
      const cx = el.x + w / 2;
      const cy = el.y + h / 2;
      const rad = -((el.rotate || 0) * Math.PI) / 180;
      const dx = x - cx;
      const dy = y - cy;
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
      if (lx >= -w / 2 && lx <= w / 2 && ly >= -h / 2 && ly <= h / 2) return el;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ Foxit Rendering Pipeline */
function renderFoxitDoc() {
  if (!base || !cv) return;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.drawImage(base, 0, 0);

  for (const el of foxitElements) {
    if (el.type === 'whiteout') {
      ctx.fillStyle = el.color || '#FFFFFF';
      ctx.fillRect(el.x, el.y, el.w, el.h);
    } else if (el.type === 'clone') {
      if (el.patchCanvas) {
        ctx.drawImage(el.patchCanvas, el.x, el.y, el.w, el.h);
      }
    } else if (el.type === 'text') {
      ctx.save();
      ctx.translate(el.x, el.y);
      if (el.rotate) ctx.rotate((el.rotate * Math.PI) / 180);
      ctx.globalAlpha = el.opacity !== undefined ? el.opacity : 1.0;
      if (el.blur > 0) ctx.filter = 'blur(' + el.blur + 'px)';
      ctx.font = (el.italic ? 'italic ' : '') + (el.bold ? 'bold ' : '') + el.fontSize + 'px ' + el.fontFamily;
      ctx.fillStyle = el.color || '#000000';
      ctx.textBaseline = 'top';
      ctx.fillText(el.text, 0, 0);

      if (el.underline) {
        const m = ctx.measureText(el.text);
        const lineY = el.fontSize * 1.08;
        ctx.lineWidth = Math.max(1, Math.round(el.fontSize / 14));
        ctx.strokeStyle = el.color || '#000000';
        ctx.beginPath();
        ctx.moveTo(0, lineY);
        ctx.lineTo(m.width, lineY);
        ctx.stroke();
      }
      ctx.restore();
    } else if (el.type === 'sign') {
      if (el.img) {
        ctx.save();
        const sc = el.scale || 1.0;
        const w = el.w * sc;
        const h = el.h * sc;
        ctx.translate(el.x + w / 2, el.y + h / 2);
        if (el.rotate) ctx.rotate((el.rotate * Math.PI) / 180);
        ctx.globalAlpha = el.opacity !== undefined ? el.opacity : 1.0;
        ctx.drawImage(el.img, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
    }
  }
}

// Geometry helpers for On-Canvas Transform Handles
function getElCenter(el) {
  const ctx = ov.getContext('2d');
  let w = 100, h = 30;
  if (el.type === 'whiteout' || el.type === 'clone') {
    w = el.w; h = el.h;
    return { cx: el.x + w / 2, cy: el.y + h / 2, w, h };
  } else if (el.type === 'text') {
    const dims = getTextMetrics(el, ctx);
    w = dims.w; h = dims.h;
    return { cx: el.x + w / 2, cy: el.y + h / 2, w, h };
  } else if (el.type === 'sign') {
    const sc = el.scale || 1.0;
    w = el.w * sc; h = el.h * sc;
    return { cx: el.x + w / 2, cy: el.y + h / 2, w, h };
  }
  return { cx: el.x + w / 2, cy: el.y + h / 2, w, h };
}

function renderFoxitOverlay() {
  if (!ov) return;
  const ctx = ov.getContext('2d');
  ctx.clearRect(0, 0, ov.width, ov.height);

  // 1. Draw Active Drag Box (Rubberband)
  if (toolDragBox) {
    const bx = Math.min(toolDragBox.x0, toolDragBox.x1);
    const by = Math.min(toolDragBox.y0, toolDragBox.y1);
    const bw = Math.abs(toolDragBox.x1 - toolDragBox.x0);
    const bh = Math.abs(toolDragBox.y1 - toolDragBox.y0);

    ctx.save();
    if (currentTool === 'whiteout') {
      ctx.strokeStyle = '#0A6FB7';
      ctx.fillStyle = 'rgba(10, 111, 183, 0.18)';
    } else if (currentTool === 'clone') {
      ctx.strokeStyle = clonePhase === 'sample' ? '#059669' : '#D97706';
      ctx.fillStyle = clonePhase === 'sample' ? 'rgba(5, 150, 105, 0.2)' : 'rgba(217, 119, 6, 0.2)';
    } else {
      ctx.strokeStyle = '#E30613';
      ctx.fillStyle = 'rgba(227, 6, 19, 0.15)';
    }
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 3]);
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeRect(bx, by, bw, bh);
    ctx.restore();
  }

  // 2. Draw Selected Element Bounding Box, Corner Handles & Direct Rotation Stem
  if (selectedEl) {
    const info = getElCenter(selectedEl);
    const rad = ((selectedEl.rotate || 0) * Math.PI) / 180;
    const hw = info.w / 2;
    const hh = info.h / 2;

    ctx.save();
    ctx.translate(info.cx, info.cy);
    ctx.rotate(rad);

    // Bounding Rectangle
    ctx.strokeStyle = '#0A6FB7';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(-hw - 3, -hh - 3, info.w + 6, info.h + 6);

    // Corner Resize Handles (NW, NE, SE, SW)
    drawHandle(ctx, -hw - 3, -hh - 3);
    drawHandle(ctx, hw + 3, -hh - 3);
    drawHandle(ctx, hw + 3, hh + 3);
    drawHandle(ctx, -hw - 3, hh + 3);

    // Direct Rotation Stem & Handle (Circle with rotation symbol)
    const stemY = -hh - 26;
    ctx.beginPath();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#0A6FB7';
    ctx.lineWidth = 1.5;
    ctx.moveTo(0, -hh - 3);
    ctx.lineTo(0, stemY);
    ctx.stroke();

    // Circle handle
    ctx.beginPath();
    ctx.arc(0, stemY, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#0A6FB7';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Small rotate symbol inside
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('↻', 0, stemY);

    // If rotating, show live angle badge
    if (isRotatingEl) {
      const degText = (selectedEl.rotate || 0) + '°';
      ctx.fillStyle = 'rgba(0,0,0,0.8)';
      ctx.fillRect(-22, stemY - 24, 44, 18);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(degText, 0, stemY - 15);
    }

    ctx.restore();
  }
}

function drawHandle(ctx, x, y) {
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#0A6FB7';
  ctx.setLineDash([]);
  ctx.lineWidth = 1.5;
  ctx.fillRect(x - 4, y - 4, 8, 8);
  ctx.strokeRect(x - 4, y - 4, 8, 8);
  ctx.restore();
}

/* ------------------------------------------------------------------ Properties Bar Sync */
function syncPropsUI() {
  const pText = $('#propGroupText');
  const pWo = $('#propGroupWhiteout');
  const pCl = $('#propGroupClone');
  const pSg = $('#propGroupSign');

  pText?.classList.add('hidden');
  pWo?.classList.add('hidden');
  pCl?.classList.add('hidden');
  pSg?.classList.add('hidden');

  if (selectedEl) {
    if (selectedEl.type === 'text') {
      pText?.classList.remove('hidden');
      $('#propTextInput').value = selectedEl.text || '';
      $('#propFontFamily').value = selectedEl.fontFamily || 'Tahoma, sans-serif';
      $('#propFontSize').value = selectedEl.fontSize || getDocStandardFs();
      $('#propBold')?.classList.toggle('on', !!selectedEl.bold);
      $('#propItalic')?.classList.toggle('on', !!selectedEl.italic);
      $('#propUnderline')?.classList.toggle('on', !!selectedEl.underline);
      $('#propTextColor').value = selectedEl.color || '#000000';
      $('#propRotate').value = selectedEl.rotate || 0;
      $('#propRotateVal').textContent = (selectedEl.rotate || 0) + '°';
      const op = Math.round((selectedEl.opacity !== undefined ? selectedEl.opacity : 1.0) * 100);
      $('#propOpacity').value = op;
      $('#propOpacityVal').textContent = op + '%';
      $('#propBlur').value = selectedEl.blur || 0;
      $('#propBlurVal').textContent = (selectedEl.blur || 0) + 'px';
    } else if (selectedEl.type === 'whiteout') {
      pWo?.classList.remove('hidden');
      if (selectedEl.color) {
        $('#propWoColor').value = selectedEl.color;
        $('#propWoColorPreview').style.background = selectedEl.color;
        $('#propWoColorCode').textContent = selectedEl.color;
      }
    } else if (selectedEl.type === 'clone') {
      pCl?.classList.remove('hidden');
    } else if (selectedEl.type === 'sign') {
      pSg?.classList.remove('hidden');
      const sc = Math.round((selectedEl.scale || 1.0) * 100);
      $('#propSignScale').value = sc;
      $('#propSignScaleVal').textContent = sc + '%';
      $('#propSignRotate').value = selectedEl.rotate || 0;
      $('#propSignRotateVal').textContent = (selectedEl.rotate || 0) + '°';
    }
  } else {
    // Show controls matching active tool
    if (currentTool === 'text') pText?.classList.remove('hidden');
    else if (currentTool === 'whiteout' || currentTool === 'pipette') pWo?.classList.remove('hidden');
    else if (currentTool === 'clone') pCl?.classList.remove('hidden');
    else if (currentTool === 'sign') pSg?.classList.remove('hidden');
  }
}

function switchFoxitTool(t) {
  currentTool = t;
  $$('.ftool-btn').forEach(btn => btn.classList.toggle('on', btn.dataset.tool === t));

  if (ov) {
    if (t === 'select') ov.style.cursor = 'default';
    else if (t === 'whiteout' || t === 'clone') ov.style.cursor = 'crosshair';
    else if (t === 'pipette') ov.style.cursor = 'crosshair';
    else if (t === 'text') ov.style.cursor = 'text';
    else if (t === 'sign') ov.style.cursor = 'copy';
  }

  const m = $('#ocrMsg');
  if (t === 'whiteout') {
    if (m) m.textContent = 'Alat Whiteout: Seret mouse di atas teks lama untuk menutupnya.';
  } else if (t === 'clone') {
    if (m) m.textContent = clonePhase === 'sample'
      ? 'Alat Klon Kertas: Seret mouse di area kertas kosong untuk menyalin tekstur.'
      : 'Tekstur tersalin! Seret mouse di atas teks lama untuk menempelkan tekstur kertas.';
  } else if (t === 'pipette') {
    if (m) m.textContent = 'Alat Pipet: Klik di area latar dokumen untuk menyalin warna kertas.';
  } else if (t === 'text') {
    if (m) m.textContent = 'Alat Teks: Klik di dokumen untuk meletakkan teks baru.';
  } else if (t === 'sign') {
    if (m) m.textContent = 'Alat Cap & TTD: Klik tombol Cap/TTD untuk membubuhkan ke dokumen.';
  } else {
    if (m) m.textContent = 'Alat Pilih: Klik elemen untuk memilih, seret untuk memindahkan, tekan Delete untuk menghapus.';
  }

  syncPropsUI();
  if (base) requestAnimationFrame(() => renderFoxitOverlay());
}

$$('.ftool-btn').forEach(btn => {
  btn.onclick = () => switchFoxitTool(btn.dataset.tool);
});

/* ------------------------------------------------------------------ Live Property Bar Controls */
// Text Properties
const bindInputProp = (id, fn) => {
  const el = $(id);
  if (el) el.oninput = fn;
};

bindInputProp('#propTextInput', e => {
  if (selectedEl && selectedEl.type === 'text') {
    selectedEl.text = e.target.value;
    renderFoxitDoc(); renderFoxitOverlay();
  }
});
const propFontFamily = $('#propFontFamily');
if (propFontFamily) propFontFamily.onchange = e => {
  if (selectedEl && selectedEl.type === 'text') {
    selectedEl.fontFamily = e.target.value;
    pushHistory(); renderFoxitDoc(); renderFoxitOverlay();
  }
};
const propFontSize = $('#propFontSize');
if (propFontSize) propFontSize.onchange = e => {
  if (selectedEl && selectedEl.type === 'text') {
    selectedEl.fontSize = Math.max(8, parseInt(e.target.value, 10) || 20);
    pushHistory(); renderFoxitDoc(); renderFoxitOverlay();
  }
};
$('#propFsDown').onclick = () => {
  const fsInput = $('#propFontSize');
  const cur = parseInt(fsInput.value, 10) || getDocStandardFs();
  const nxt = Math.max(8, cur - 1);
  fsInput.value = nxt;
  if (selectedEl && selectedEl.type === 'text') {
    selectedEl.fontSize = nxt;
    pushHistory(); renderFoxitDoc(); renderFoxitOverlay();
  }
};
$('#propFsUp').onclick = () => {
  const fsInput = $('#propFontSize');
  const cur = parseInt(fsInput.value, 10) || getDocStandardFs();
  const nxt = Math.min(90, cur + 1);
  fsInput.value = nxt;
  if (selectedEl && selectedEl.type === 'text') {
    selectedEl.fontSize = nxt;
    pushHistory(); renderFoxitDoc(); renderFoxitOverlay();
  }
};
$('#propBold').onclick = function() {
  this.classList.toggle('on');
  if (selectedEl && selectedEl.type === 'text') {
    selectedEl.bold = this.classList.contains('on');
    pushHistory(); renderFoxitDoc(); renderFoxitOverlay();
  }
};
$('#propItalic').onclick = function() {
  this.classList.toggle('on');
  if (selectedEl && selectedEl.type === 'text') {
    selectedEl.italic = this.classList.contains('on');
    pushHistory(); renderFoxitDoc(); renderFoxitOverlay();
  }
};
$('#propUnderline').onclick = function() {
  this.classList.toggle('on');
  if (selectedEl && selectedEl.type === 'text') {
    selectedEl.underline = this.classList.contains('on');
    pushHistory(); renderFoxitDoc(); renderFoxitOverlay();
  }
};
bindInputProp('#propTextColor', e => {
  if (selectedEl && selectedEl.type === 'text') {
    selectedEl.color = e.target.value;
    renderFoxitDoc(); renderFoxitOverlay();
  }
});
bindInputProp('#propRotate', e => {
  const val = parseFloat(e.target.value) || 0;
  $('#propRotateVal').textContent = val + '°';
  if (selectedEl && selectedEl.type === 'text') {
    selectedEl.rotate = val;
    renderFoxitDoc(); renderFoxitOverlay();
  }
});
bindInputProp('#propOpacity', e => {
  const val = parseInt(e.target.value, 10) || 100;
  $('#propOpacityVal').textContent = val + '%';
  if (selectedEl && (selectedEl.type === 'text' || selectedEl.type === 'sign')) {
    selectedEl.opacity = val / 100;
    renderFoxitDoc(); renderFoxitOverlay();
  }
});
bindInputProp('#propBlur', e => {
  const val = parseFloat(e.target.value) || 0;
  $('#propBlurVal').textContent = val.toFixed(1) + 'px';
  if (selectedEl && selectedEl.type === 'text') {
    selectedEl.blur = val;
    renderFoxitDoc(); renderFoxitOverlay();
  }
});

// Whiteout Properties
bindInputProp('#propWoColor', e => {
  const c = e.target.value;
  $('#propWoColorPreview').style.background = c;
  $('#propWoColorCode').textContent = c;
  currentPipetteColor = c;
  if (selectedEl && selectedEl.type === 'whiteout') {
    selectedEl.color = c;
    renderFoxitDoc(); renderFoxitOverlay();
  }
});

// Clone Properties
$('#btnResamplePatch').onclick = () => {
  clonePhase = 'sample';
  $('#cloneStepStatus').textContent = 'Langkah 1: Seret mouse di area kertas kosong untuk menyalin tekstur latar';
  switchFoxitTool('clone');
};

// Sign Properties
bindInputProp('#propSignScale', e => {
  const sc = (parseInt(e.target.value, 10) || 100) / 100;
  $('#propSignScaleVal').textContent = Math.round(sc * 100) + '%';
  if (selectedEl && selectedEl.type === 'sign') {
    selectedEl.scale = sc;
    renderFoxitDoc(); renderFoxitOverlay();
  }
});
bindInputProp('#propSignRotate', e => {
  const val = parseFloat(e.target.value) || 0;
  $('#propSignRotateVal').textContent = val + '°';
  if (selectedEl && selectedEl.type === 'sign') {
    selectedEl.rotate = val;
    renderFoxitDoc(); renderFoxitOverlay();
  }
});

/* ------------------------------------------------------------------ Direct On-Canvas Transform & Mouse Events */
let isRotatingEl = false;
let isResizingEl = false;
let resizeCorner = null; // 'nw' | 'ne' | 'se' | 'sw'
let resizeStart = { w: 0, h: 0, fs: 20, sc: 1.0, mouseX: 0, mouseY: 0 };
let activeInlineEditor = null;

function getHandleUnderMouse(p, el) {
  if (!el) return null;
  const info = getElCenter(el);
  const rad = -((el.rotate || 0) * Math.PI) / 180;
  const dx = p.x - info.cx;
  const dy = p.y - info.cy;
  // Local unrotated coordinates relative to element center
  const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ly = dx * Math.sin(rad) + dy * Math.cos(rad);

  const hw = info.w / 2 + 3;
  const hh = info.h / 2 + 3;
  const stemY = -info.h / 2 - 26;

  // 1. Rotation handle circle check (radius 10px)
  if (Math.hypot(lx, ly - stemY) <= 12) return 'rotate';

  // 2. Corner handles check (radius 9px)
  if (Math.hypot(lx - (-hw), ly - (-hh)) <= 9) return 'nw';
  if (Math.hypot(lx - hw, ly - (-hh)) <= 9) return 'ne';
  if (Math.hypot(lx - hw, ly - hh) <= 9) return 'se';
  if (Math.hypot(lx - (-hw), ly - hh) <= 9) return 'sw';

  return null;
}

// Inline Text Editor Directly on Document
function openInlineTextEditor(posX, posY, existingEl = null) {
  if (activeInlineEditor) {
    activeInlineEditor.blur();
  }

  const desk = $('#foxitDesk');
  if (!desk) return;

  const area = document.createElement('textarea');
  area.className = 'foxit-inline-text-editor';
  activeInlineEditor = area;

  const fs = existingEl ? existingEl.fontSize : (parseInt($('#propFontSize').value, 10) || getDocStandardFs());
  const fam = existingEl ? existingEl.fontFamily : ($('#propFontFamily').value || 'Tahoma, sans-serif');
  const col = existingEl ? existingEl.color : ($('#propTextColor').value || '#000000');
  const rot = existingEl ? existingEl.rotate : (parseFloat($('#propRotate').value) || 0);
  const bold = existingEl ? existingEl.bold : ($('#propBold')?.classList.contains('on') || false);
  const italic = existingEl ? existingEl.italic : ($('#propItalic')?.classList.contains('on') || false);

  const scale = typeof scanZoom !== 'undefined' ? scanZoom : 1.0;
  const screenLeft = Math.round(posX * scale);
  const screenTop = Math.round(posY * scale);

  area.style.left = screenLeft + 'px';
  area.style.top = screenTop + 'px';
  area.style.fontFamily = fam;
  area.style.fontSize = Math.round(fs * scale) + 'px';
  area.style.fontWeight = bold ? 'bold' : 'normal';
  area.style.fontStyle = italic ? 'italic' : 'normal';
  area.style.color = col;
  area.style.transform = 'rotate(' + rot + 'deg)';
  area.style.transformOrigin = 'top left';
  area.value = existingEl ? existingEl.text : '';
  area.placeholder = 'Ketik teks di sini…';

  desk.appendChild(area);
  setTimeout(() => { area.focus(); if (existingEl) area.select(); }, 10);

  const finalize = () => {
    if (!area.parentNode) return;
    const val = area.value.trim();
    area.remove();
    activeInlineEditor = null;

    if (existingEl) {
      if (val.length === 0) {
        // If emptied, remove element
        foxitElements = foxitElements.filter(el => el.id !== existingEl.id);
        selectedEl = null;
      } else {
        existingEl.text = val;
      }
      pushHistory();
      renderFoxitDoc();
      renderFoxitOverlay();
      syncPropsUI();
    } else {
      // If user typed nothing, do NOT create dummy text (Requirement #6)
      if (val.length === 0) {
        renderFoxitOverlay();
        return;
      }
      const newEl = {
        id: genElId(),
        type: 'text',
        x: posX,
        y: posY,
        text: val,
        fontFamily: fam,
        fontSize: fs,
        bold: bold,
        italic: italic,
        underline: false,
        color: col,
        rotate: rot,
        opacity: (parseInt($('#propOpacity').value, 10) || 100) / 100,
        blur: parseFloat($('#propBlur').value) || 0
      };
      foxitElements.push(newEl);
      selectedEl = newEl;
      pushHistory();
      renderFoxitDoc();
      renderFoxitOverlay();
      syncPropsUI();
      switchFoxitTool('select');
    }
  };

  area.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      $('#propBold')?.click();
      area.style.fontWeight = $('#propBold')?.classList.contains('on') ? 'bold' : 'normal';
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      $('#propItalic')?.click();
      area.style.fontStyle = $('#propItalic')?.classList.contains('on') ? 'italic' : 'normal';
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'u') {
      e.preventDefault();
      $('#propUnderline')?.click();
      area.style.textDecoration = $('#propUnderline')?.classList.contains('on') ? 'underline' : 'none';
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === ']' || e.key === '=' || e.key === '>')) {
      e.preventDefault();
      $('#propFsUp')?.click();
      const newFs = parseInt($('#propFontSize')?.value, 10) || fs;
      area.style.fontSize = (newFs * scale) + 'px';
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === '[' || e.key === '-' || e.key === '<')) {
      e.preventDefault();
      $('#propFsDown')?.click();
      const newFs = parseInt($('#propFontSize')?.value, 10) || fs;
      area.style.fontSize = (newFs * scale) + 'px';
      return;
    }
    if (e.key === 'Escape') {
      area.value = existingEl ? existingEl.text : '';
      area.remove();
      activeInlineEditor = null;
      renderFoxitOverlay();
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      finalize();
    }
  });
  area.addEventListener('blur', finalize);
}

ov.addEventListener('dblclick', e => {
  if (!base) return;
  const p = getCanvasPos(e);
  const hit = hitTest(p.x, p.y);
  if (hit && hit.type === 'text') {
    openInlineTextEditor(hit.x, hit.y, hit);
  } else if (!hit) {
    openInlineTextEditor(p.x, p.y);
  }
});

let rafRenderScheduled = false;
function scheduleFoxitRender() {
  if (rafRenderScheduled) return;
  rafRenderScheduled = true;
  requestAnimationFrame(() => {
    rafRenderScheduled = false;
    renderFoxitDoc();
    renderFoxitOverlay();
  });
}

ov.addEventListener('mousemove', e => {
  const p = getCanvasPos(e);
  const coord = $('#foxitStatusCoord');
  if (coord) coord.textContent = 'Posisi: ' + p.x + ', ' + p.y + ' px';

  // 1. Direct Rotation Handling
  if (isRotatingEl && selectedEl) {
    const info = getElCenter(selectedEl);
    const angleRad = Math.atan2(p.y - info.cy, p.x - info.cx);
    let deg = (angleRad * 180 / Math.PI) + 90;
    while (deg > 180) deg -= 360;
    while (deg < -180) deg += 360;
    selectedEl.rotate = Math.round(deg * 2) / 2; // step 0.5°
    scheduleFoxitRender();
    return;
  }

  // 2. Direct Corner Resize Handling
  if (isResizingEl && selectedEl) {
    const info = getElCenter(selectedEl);
    const currentDist = Math.hypot(p.x - info.cx, p.y - info.cy);
    const startDist = Math.max(15, Math.hypot(resizeStart.mouseX - info.cx, resizeStart.mouseY - info.cy));
    const factor = currentDist / startDist;

    if (selectedEl.type === 'text') {
      selectedEl.fontSize = Math.max(8, Math.min(90, Math.round(resizeStart.fs * factor)));
    } else if (selectedEl.type === 'sign') {
      selectedEl.scale = Math.max(0.2, Math.min(3.0, Math.round(resizeStart.sc * factor * 100) / 100));
    } else if (selectedEl.type === 'whiteout' || selectedEl.type === 'clone') {
      selectedEl.w = Math.max(10, Math.round(resizeStart.w * factor));
      selectedEl.h = Math.max(8, Math.round(resizeStart.h * factor));
    }
    scheduleFoxitRender();
    return;
  }

  // 3. Move Handling
  if (isDraggingEl && selectedEl) {
    selectedEl.x = elStartPos.x + (p.x - dragStartPos.x);
    selectedEl.y = elStartPos.y + (p.y - dragStartPos.y);
    scheduleFoxitRender();
    return;
  }

  // 4. Rubberband Drag Box Handling
  if (toolDragBox) {
    toolDragBox.x1 = p.x;
    toolDragBox.y1 = p.y;
    renderFoxitOverlay();
    return;
  }

  // 5. Dynamic Cursor Updates based on handles
  if (selectedEl) {
    const handle = getHandleUnderMouse(p, selectedEl);
    if (handle === 'rotate') {
      ov.style.cursor = 'grab';
      return;
    } else if (handle === 'nw' || handle === 'se') {
      ov.style.cursor = 'nwse-resize';
      return;
    } else if (handle === 'ne' || handle === 'sw') {
      ov.style.cursor = 'nesw-resize';
      return;
    }
  }

  if (currentTool === 'select') ov.style.cursor = 'default';
});

window.addEventListener('mouseup', () => {
  if (isRotatingEl || isResizingEl || isDraggingEl) {
    isRotatingEl = false;
    isResizingEl = false;
    isDraggingEl = false;
    resizeCorner = null;
    pushHistory();
    renderFoxitDoc();
    renderFoxitOverlay();
    syncPropsUI();
  }
});

ov.addEventListener('mousedown', e => {
  if (!base) return;
  const p = getCanvasPos(e);

  // Check if clicked on rotation or resize handles first
  if (selectedEl) {
    const handle = getHandleUnderMouse(p, selectedEl);
    if (handle === 'rotate') {
      isRotatingEl = true;
      e.preventDefault();
      renderFoxitOverlay();
      return;
    } else if (handle) {
      isResizingEl = true;
      resizeCorner = handle;
      resizeStart = {
        w: selectedEl.w || 100,
        h: selectedEl.h || 30,
        fs: selectedEl.fontSize || 20,
        sc: selectedEl.scale || 1.0,
        mouseX: p.x,
        mouseY: p.y
      };
      e.preventDefault();
      renderFoxitOverlay();
      return;
    }
  }

  // 1. Tool: Pipette
  if (currentTool === 'pipette') {
    const px = base.getContext('2d').getImageData(Math.max(0, p.x), Math.max(0, p.y), 1, 1).data;
    const hex = rgbToHex(px[0], px[1], px[2]);
    currentPipetteColor = hex;
    $('#propWoColor').value = hex;
    $('#propWoColorPreview').style.background = hex;
    $('#propWoColorCode').textContent = hex;
    $('#propWoMode').value = 'pipette';
    switchFoxitTool('whiteout');
    const m = $('#ocrMsg');
    if (m) m.textContent = '✓ Pipet berhasil: warna latar ' + hex + ' tersalin. Mode Whiteout aktif.';
    return;
  }

  // 2. Tool: Select / Move (drag empty paper = instant Whiteout!)
  if (currentTool === 'select') {
    const hit = hitTest(p.x, p.y);
    selectedEl = hit;
    if (hit) {
      isDraggingEl = true;
      dragStartPos = { x: p.x, y: p.y };
      elStartPos = { x: hit.x, y: hit.y };
    } else {
      toolDragBox = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, quickWhiteout: true };
    }
    syncPropsUI();
    renderFoxitOverlay();
    return;
  }

  // 3. Tool: Whiteout
  if (currentTool === 'whiteout') {
    toolDragBox = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    return;
  }

  // 4. Tool: Clone Paper Texture
  if (currentTool === 'clone') {
    toolDragBox = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    return;
  }

  // 5. Tool: Add Text -> DIRECT INLINE TYPING (Fix Requirement #6)
  if (currentTool === 'text') {
    openInlineTextEditor(p.x, p.y);
    return;
  }
});

ov.addEventListener('mouseup', e => {
  const p = getCanvasPos(e);

  if (isRotatingEl) {
    isRotatingEl = false;
    pushHistory();
    renderFoxitOverlay();
    return;
  }

  if (isResizingEl) {
    isResizingEl = false;
    resizeCorner = null;
    pushHistory();
    renderFoxitOverlay();
    return;
  }

  if (isDraggingEl) {
    isDraggingEl = false;
    pushHistory();
    renderFoxitOverlay();
    return;
  }

  if (toolDragBox) {
    const isQuickWo = !!toolDragBox.quickWhiteout;
    const bx = Math.min(toolDragBox.x0, toolDragBox.x1);
    const by = Math.min(toolDragBox.y0, toolDragBox.y1);
    const bw = Math.abs(toolDragBox.x1 - toolDragBox.x0);
    const bh = Math.abs(toolDragBox.y1 - toolDragBox.y0);
    toolDragBox = null;

    if (bw > 3 && bh > 3) {
      if (currentTool === 'whiteout' || isQuickWo) {
        const mode = $('#propWoMode').value;
        let color = '#FFFFFF';
        if (mode === 'pipette') color = currentPipetteColor;
        else if (mode === 'auto') color = bgColor(base.getContext('2d'), { x0: bx, y0: by, x1: bx + bw, y1: by + bh });

        const newEl = { id: genElId(), type: 'whiteout', x: bx, y: by, w: bw, h: bh, color: color };
        foxitElements.push(newEl);
        selectedEl = newEl;
        pushHistory();
        renderFoxitDoc();
        renderFoxitOverlay();
        syncPropsUI();
      } else if (currentTool === 'clone') {
        if (clonePhase === 'sample') {
          cachedPatchCanvas = document.createElement('canvas');
          cachedPatchCanvas.width = bw;
          cachedPatchCanvas.height = bh;
          cachedPatchCanvas.getContext('2d').drawImage(base, bx, by, bw, bh, 0, 0, bw, bh);

          const pv = $('#patchPreviewCv');
          if (pv) {
            pv.width = Math.min(48, bw);
            pv.height = Math.min(24, bh);
            pv.getContext('2d').drawImage(cachedPatchCanvas, 0, 0, pv.width, pv.height);
          }

          clonePhase = 'apply';
          $('#cloneStepStatus').textContent = 'Langkah 2: Tekstur tersalin! Seret mouse di atas teks lama untuk menempelkan tekstur kertas.';
          const m = $('#ocrMsg');
          if (m) m.textContent = '✓ Tekstur kertas tersalin. Sekarang seret mouse di atas teks yang ingin ditutup!';
          renderFoxitOverlay();
        } else {
          if (cachedPatchCanvas) {
            const patch = copyCanvas(cachedPatchCanvas);
            const newEl = { id: genElId(), type: 'clone', x: bx, y: by, w: bw, h: bh, patchCanvas: patch };
            foxitElements.push(newEl);
            selectedEl = newEl;
            pushHistory();
            renderFoxitDoc();
            renderFoxitOverlay();
            syncPropsUI();
            const m = $('#ocrMsg');
            if (m) m.textContent = '✓ Tekstur kertas berhasil ditempelkan menutupi teks lama!';
          }
        }
      }
    } else {
      renderFoxitOverlay();
    }
  }
});
/* ------------------------------------------------------------------ Saved Cap & TTD Library */
let foxitSavedSigs = [];

async function loadSavedSigs() {
  foxitSavedSigs = (await kvGet('sig_library')) || [];
  // Also include any SIG slots from New Document if not yet in library
  Object.values(SIG || {}).forEach(src => {
    if (src && !foxitSavedSigs.some(x => x.src === src)) {
      foxitSavedSigs.push({ id: 'sig_' + Date.now() + Math.random().toString(36).slice(2,5), src, name: 'Cap/TTD' });
    }
  });
  renderSavedSigList();
}

async function saveToSigLibrary(src, name) {
  if (!src) return;
  if (!foxitSavedSigs.some(x => x.src === src)) {
    foxitSavedSigs.unshift({ id: 'sig_' + Date.now(), src, name: name || 'Cap/TTD' });
    if (foxitSavedSigs.length > 16) foxitSavedSigs.length = 16;
    await saveAccountSigs();
  }
  renderSavedSigList();
}

function renderSavedSigList() {
  const wrap = $('#foxitSavedSigList');
  if (!wrap) return;
  if (!foxitSavedSigs.length) {
    wrap.innerHTML = '<span class="mu" style="font-size:11px;grid-column:1/-1">Belum ada tersimpan.</span>';
    return;
  }
  wrap.innerHTML = foxitSavedSigs.map(item => `
    <div class="saved-sig-item" data-use-sig="${item.id}" title="Klik untuk langsung tempel ${esc(item.name)}">
      <img src="${item.src}" alt="${esc(item.name)}">
      <button type="button" class="saved-sig-del" data-del-lib="${item.id}" title="Hapus dari koleksi">✕</button>
    </div>
  `).join('');
}

$('#foxitSavedSigList')?.addEventListener('click', async e => {
  const delBtn = e.target.closest('[data-del-lib]');
  if (delBtn) {
    e.stopPropagation();
    foxitSavedSigs = foxitSavedSigs.filter(x => x.id !== delBtn.dataset.delLib);
    await saveAccountSigs();
    renderSavedSigList();
    return;
  }
  const card = e.target.closest('[data-use-sig]');
  if (card) {
    const item = foxitSavedSigs.find(x => x.id === card.dataset.useSig);
    if (item) placeSignElement(item.src, item.name, true);
  }
});

$('#btnLoadSavedSigBuat')?.addEventListener('click', async () => {
  const acc = await loadAccountSigs();
  const saved = acc.sig || SIG || {};
  if (!Object.values(saved).some(Boolean)) {
    alert('Belum ada Cap/TTD tersimpan untuk akun ini.');
    return;
  }
  D.sig = { ...saved, ...D.sig };
  Object.keys(saved).forEach(k => { if (!D.sig[k] && saved[k]) D.sig[k] = saved[k]; });
  updateSigPreviews();
  render();
  autosave();
});

loadSavedSigs();

/* ------------------------------------------------------------------ Fill & Sign Handlers */
async function placeSignElement(dataUrl, label, alreadyClean = false) {
  label = label || 'Tanda Tangan';
  if (!base) {
    alert('Buka dokumen scan terlebih dahulu.');
    return;
  }
  // Auto-clean background to pure transparent PNG & save to reusable library
  const cleanDataUrl = alreadyClean ? dataUrl : await removeBg(dataUrl);
  await saveToSigLibrary(cleanDataUrl, label);
  const img = new Image();
  img.onload = () => {
    let w = img.naturalWidth || 160;
    let h = img.naturalHeight || 80;
    if (w > 220) { const r = 220 / w; w = 220; h = h * r; }

    const sc = 1.0;
    const rot = 0;
    const cx = Math.round((cv.width / 2) - (w / 2));
    const cy = Math.round((cv.height / 2) - (h / 2));

    const newEl = {
      id: genElId(),
      type: 'sign',
      x: cx,
      y: cy,
      w: w,
      h: h,
      img: img,
      label: label,
      scale: sc,
      rotate: rot,
      opacity: 1.0
    };
    foxitElements.push(newEl);
    selectedEl = newEl;
    pushHistory();
    renderFoxitDoc();
    renderFoxitOverlay();
    switchFoxitTool('select');
  };
  img.src = cleanDataUrl;
}

$('#signUploadCustom')?.addEventListener('change', async e => {
  const f = e.target.files[0];
  if (f) {
    const rd = new FileReader();
    rd.onload = async ev => {
      try {
        const cleaned = await removeBg(ev.target.result);
        placeSignElement(cleaned, f.name);
      } catch (err) {
        placeSignElement(ev.target.result, f.name);
      }
    };
    rd.readAsDataURL(f);
    e.target.value = '';
  }
});

/* ------------------------------------------------------------------ Delete, Undo, Redo, Zoom */
$('#btnDeleteSelected').onclick = () => {
  if (selectedEl) {
    foxitElements = foxitElements.filter(el => el.id !== selectedEl.id);
    selectedEl = null;
    pushHistory();
    renderFoxitDoc();
    renderFoxitOverlay();
    syncPropsUI();
  }
};

$('#btnClearAll').onclick = () => {
  if (foxitElements.length === 0) return;
  if (confirm('Bersihkan semua perubahan di dokumen ini?')) {
    foxitElements = [];
    selectedEl = null;
    pushHistory();
    renderFoxitDoc();
    renderFoxitOverlay();
    syncPropsUI();
  }
};

$('#btnUndo').onclick = undo;
$('#btnRedo').onclick = redo;

$('#zoomIn2').onclick = () => setScanZoom(scanZoom + 0.15);
$('#zoomOut2').onclick = () => setScanZoom(scanZoom - 0.15);
$('#zoomFit2').onclick = fitScanZoom;

// Keyboard Shortcuts: Bold (Ctrl+B), Italic (Ctrl+I), Underline (Ctrl+U), Font Size (Ctrl+[ / ]), Delete, Undo (Ctrl+Z), Redo (Ctrl+Y), Nudge Arrows
document.addEventListener('keydown', e => {
  // Tab Scan must be active
  if ($('#t-scan')?.classList.contains('hidden')) return;

  const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
  const isTyping = (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select');

  // Text formatting shortcuts work even when editing in #propTextInput (and inline editor handles its own)
  if ((e.ctrlKey || e.metaKey) && !activeInlineEditor) {
    const kLow = e.key.toLowerCase();
    if (kLow === 'b') { e.preventDefault(); $('#propBold')?.click(); return; }
    if (kLow === 'i') { e.preventDefault(); $('#propItalic')?.click(); return; }
    if (kLow === 'u') { e.preventDefault(); $('#propUnderline')?.click(); return; }
    if (e.key === ']' || e.key === '=' || e.key === '>') { e.preventDefault(); $('#propFsUp')?.click(); return; }
    if (e.key === '[' || e.key === '-' || e.key === '<') { e.preventDefault(); $('#propFsDown')?.click(); return; }
  }

  // If user is currently typing in an input or textarea, skip single-key tool shortcuts
  if (isTyping) return;

  if (e.key === 'Escape') {
    selectedEl = null;
    switchFoxitTool('select');
    renderFoxitOverlay();
    syncPropsUI();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    if (selectedEl) {
      e.preventDefault();
      foxitElements = foxitElements.filter(el => el.id !== selectedEl.id);
      selectedEl = null;
      pushHistory();
      renderFoxitDoc();
      renderFoxitOverlay();
      syncPropsUI();
    }
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redo();
  } else if (e.key === 'v' || e.key === 'V') {
    switchFoxitTool('select');
  } else if (e.key === 'w' || e.key === 'W') {
    switchFoxitTool('whiteout');
  } else if (e.key === 'c' || e.key === 'C') {
    switchFoxitTool('clone');
  } else if (e.key === 'i' || e.key === 'I') {
    switchFoxitTool('pipette');
  } else if (e.key === 't' || e.key === 'T') {
    switchFoxitTool('text');
  } else if (e.key === 's' || e.key === 'S') {
    switchFoxitTool('sign');
  } else if (selectedEl && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    const step = e.shiftKey ? 5 : 1;
    if (e.key === 'ArrowUp') selectedEl.y -= step;
    if (e.key === 'ArrowDown') selectedEl.y += step;
    if (e.key === 'ArrowLeft') selectedEl.x -= step;
    if (e.key === 'ArrowRight') selectedEl.x += step;
    renderFoxitDoc();
    renderFoxitOverlay();
  }
});

/* ------------------------------------------------------------------ OCR Parser & Collapsible Drawer */
const MON = BLN.map(b => b.toLowerCase());
const WD  = ['senin','selasa','rabu','kamis','jumat','sabtu','minggu'];
const N = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const U = ws => ws.length ? {
  x0: Math.min(...ws.map(w => w.b.x0)), y0: Math.min(...ws.map(w => w.b.y0)),
  x1: Math.max(...ws.map(w => w.b.x1)), y1: Math.max(...ws.map(w => w.b.y1))
} : null;

function parseOCR(data) {
  const L = (data.lines || []).map(l => ({
    t: l.text, b: l.bbox,
    w: (l.words || []).map(w => ({ t: w.text, b: w.bbox }))
  }));
  const flat = L.flatMap(l => l.w);
  const R = {};

  const put = (k, ws, lab, bold) => {
    const v = ws.map(w => w.t).join(' ').replace(/^[:\s-]+/, '').replace(/[….]{2,}/g, '').trim();
    R[k] = { lab, val: v, orig: v, box: U(ws), bold: !!bold };
  };

  const ix = (re, from) => {
    from = from || 0;
    for (let i = from; i < flat.length; i++) if (re.test(N(flat[i].t))) return i;
    return -1;
  };

  // Hari, Tanggal, Bulan, Tahun
  const hariIdx = ix(/^hari$/);
  if (hariIdx >= 0) {
    const seg = flat.slice(hariIdx, hariIdx + 22);
    const hariWord = seg.find(w => WD.includes(N(w.t)));
    put('hari', hariWord ? [hariWord] : [], 'Hari', 1);

    const tanggalIdx = seg.findIndex(w => /^tanggal$/i.test(N(w.t)));
    let tglWord = null;
    if (tanggalIdx >= 0) {
      for (let i = tanggalIdx + 1; i < Math.min(seg.length, tanggalIdx + 5); i++) {
        if (/^\d{1,2}$/.test(seg[i].t.replace(/[^0-9]/g, ''))) { tglWord = seg[i]; break; }
      }
    }
    put('tgl', tglWord ? [tglWord] : [], 'Tanggal', 1);
    if (R.tgl.val && /^\d$/.test(R.tgl.val)) { R.tgl.val = '0' + R.tgl.val; R.tgl.orig = R.tgl.val; }

    const blnWord = seg.find(w => MON.includes(N(w.t)));
    put('bln', blnWord ? [blnWord] : [], 'Bulan', 1);

    const thnWord = seg.find(w => /^20\d{2}$/.test(w.t.replace(/[^0-9]/g, '')));
    put('thn', thnWord ? [thnWord] : [], 'Tahun', 1);
  } else {
    const thnWord = flat.find(w => /^20\d{2}$/.test(w.t));
    put('hari', [], 'Hari', 1);
    put('tgl', [], 'Tanggal', 1);
    put('bln', [], 'Bulan', 1);
    put('thn', thnWord ? [thnWord] : [], 'Tahun', 1);
  }

  // No PA
  const paWord = flat.find(w => /^A[0-9OIl]{9,13}$/i.test(w.t.replace(/[^A-Za-z0-9]/g, '')));
  const nopaIdx = ix(/(nopa|nopa|nopa)/);
  let paFinal = paWord;
  if (!paFinal && nopaIdx >= 0) {
    for (let i = nopaIdx + 1; i < Math.min(flat.length, nopaIdx + 6); i++) {
      if (/^[A-Z]\d{5,}/i.test(flat[i].t)) { paFinal = flat[i]; break; }
    }
  }
  put('pa', paFinal ? [paFinal] : [], 'No PA');

  // Helper line parsing
  const lineAfterColon = lineObj => {
    const w = lineObj.w;
    const colonIdx = w.findIndex(x => x.t.includes(':'));
    if (colonIdx < 0) return { ws: [], line: lineObj };
    let vs = w.slice(colonIdx + 1);
    if (w[colonIdx].t.startsWith(':') && w[colonIdx].t.length > 1) {
      vs = [{ t: w[colonIdx].t.slice(1), b: w[colonIdx].b }, ...vs];
    }
    return { ws: vs, line: lineObj, k: w[colonIdx] };
  };

  const findVal = (keyword, fromLine, toLast) => {
    fromLine = fromLine || 0;
    toLast = toLast || L.length;
    for (let i = fromLine; i < toLast && i < L.length; i++) {
      if (keyword.test(N(L[i].t))) return Object.assign({}, lineAfterColon(L[i]), { lineIdx: i });
    }
    return { ws: [], lineIdx: -1 };
  };

  const i1 = L.findIndex(l => /pihakpertama/.test(N(l.t)));
  const i2 = L.findIndex(l => /pihakkedua/.test(N(l.t)));

  const lf = (key, lab, fromLine, toLine, re, bold) => {
    bold = bold || false;
    const r = findVal(re, fromLine, toLine);
    put(key, r.ws, lab, bold);
    if (!R[key].box && r.line && r.k) {
      R[key].box = { x0: r.k.b.x1 + 6, y0: r.line.b.y0, x1: r.k.b.x1 + 480, y1: r.line.b.y1 };
    } else if (!R[key].box && r.line) {
      R[key].box = { x0: r.line.b.x0, y0: r.line.b.y0, x1: r.line.b.x1, y1: r.line.b.y1 };
    }
  };

  if (i1 >= 0) {
    const r1 = lineAfterColon(L[i1]);
    put('p1nama', r1.ws, 'Pihak Pertama', 1);
    lf('ptl', 'PTL (Wakil Pertama)', i1 + 1, i2 >= 0 ? i2 : L.length, /diwakili/, false);
    lf('p1jab', 'Jabatan Pertama', i1 + 1, i2 >= 0 ? i2 : L.length, /jabatan/, false);
  } else {
    put('p1nama', [], 'Pihak Pertama', 1);
    put('ptl', [], 'PTL (Wakil Pertama)', false);
    put('p1jab', [], 'Jabatan Pertama', false);
  }

  if (i2 >= 0) {
    const r2 = lineAfterColon(L[i2]);
    put('nama', r2.ws, 'Pihak Kedua (Perusahaan)', 1);
    lf('wakil', 'Wakil Kedua', i2 + 1, L.length, /diwakili/, false);
    lf('jab', 'Jabatan Kedua', i2 + 1, L.length, /jabatan/, false);
    lf('alamat', 'Alamat', i2 + 1, L.length, /alamat/, false);
    lf('telp', 'No Telp/Fax', i2 + 1, L.length, /(nomer|nomor|telp)/, false);
  } else {
    put('nama', [], 'Pihak Kedua (Perusahaan)', 1);
    put('wakil', [], 'Wakil Kedua', false);
    put('jab', [], 'Jabatan Kedua', false);
    put('alamat', [], 'Alamat', false);
    put('telp', [], 'No Telp/Fax', false);
  }

  // Alasan tertunda
  const disebabkanIdx = L.findIndex(l => /disebabkan/.test(N(l.t)));
  let nAlasan = 0;
  if (disebabkanIdx >= 0) {
    for (let i = disebabkanIdx + 1; i < L.length && nAlasan < 3; i++) {
      if (/diperkirakan/.test(N(L[i].t))) break;
      const lineText = L[i].t.trim();
      if (lineText.length > 2) {
        const ws = L[i].w;
        const startW = ws[0] && /^\d\.?$/.test(ws[0].t) ? ws.slice(1) : ws;
        put('al' + nAlasan, startW, 'Alasan ' + (nAlasan + 1), false);
        nAlasan++;
      }
    }
  }
  for (let i = nAlasan; i < 3; i++) {
    if (!R['al' + i]) R['al' + i] = { lab: 'Alasan ' + (i + 1), val: '', orig: '', box: null, bold: false };
  }

  // Perkiraan durasi
  const diperkirakan = ix(/diperkirakan/);
  if (diperkirakan >= 0) {
    const selama = ix(/^selama$/, diperkirakan);
    put('dur', (selama >= 0 && flat[selama + 1]) ? [flat[selama + 1]] : [], 'Lama Tunda (hari)', 1);
    const sejak = ix(/^sejak$/, diperkirakan);
    const sdRe = new RegExp('^s/d$|^sd$');
    const sd = ix(sdRe, sejak > 0 ? sejak : diperkirakan);
    const jika = ix(/^jika$/, sd > 0 ? sd : diperkirakan);
    put('st', (sejak >= 0 && sd > 0) ? flat.slice(sejak + 2, sd) : [], 'Sejak Tanggal', 1);
    put('en', sd >= 0 ? flat.slice(sd + 1, jika > 0 ? jika : sd + 8).slice(0, 5) : [], 'S/d Tanggal', 1);
  } else {
    put('dur', [], 'Lama Tunda (hari)', 1);
    put('st', [], 'Sejak Tanggal', 1);
    put('en', [], 'S/d Tanggal', 1);
  }

  return R;
}

const OCR_FIELD_ORDER = [
  'hari','tgl','bln','thn',
  'pa',
  'p1nama','ptl','p1jab',
  'nama','wakil','jab','alamat','telp',
  'al0','al1','al2',
  'dur','st','en'
];

function syncDrawersCol() {
  const ocrHidden = $('#foxitOcrDrawer')?.classList.contains('hidden');
  const agHidden = $('#foxitAgingDrawer')?.classList.contains('hidden');
  $('#foxitDrawersCol')?.classList.toggle('hidden', ocrHidden && agHidden);
}

function renderOcrDrawer() {
  const drawer = $('#foxitOcrDrawer');
  const flds = $('#flds');
  if (!drawer || !flds) return;

  const ordered = OCR_FIELD_ORDER.filter(k => k in F).concat(Object.keys(F).filter(k => !OCR_FIELD_ORDER.includes(k)));
  flds.innerHTML = ordered.map(k => {
    const f = F[k]; if (!f) return '';
    return '<div class="foxit-fld-row">' +
      '<div class="mu" style="font-size:11px;font-weight:700" title="' + f.lab + '">' + f.lab + '</div>' +
      '<input data-f="' + k + '" value="' + esc(f.val) + '" placeholder="—" style="padding:4px 6px;font-size:12px">' +
      '<button class="btn g sm" data-paste-ocr="' + k + '" title="Otomatis Whiteout &amp; Tempel teks ini ke dokumen">Tempel Teks</button>' +
    '</div>';
  }).join('');

  drawer.classList.remove('hidden');
  syncDrawersCol();
}

$('#btnCloseOcrDrawer')?.addEventListener('click', () => {
  $('#foxitOcrDrawer')?.classList.add('hidden');
  syncDrawersCol();
});

/* ------------------------------------------------------------------ Edit BAKL Automatic Aging Calculator */
let editAgingCalcData = null;

function updateEditAging() {
  const cVal = $('#editAgingCreate')?.value;
  const uVal = $('#editAgingUpload')?.value;
  const dVal = Number($('#editAgingDays')?.value || 5);
  const resEl = $('#editAgingResult');
  const btns = $$('[data-aging-paste]');

  if (!cVal || !uVal) {
    editAgingCalcData = null;
    if (resEl) resEl.innerHTML = 'Isi Create on ICRM &amp; Tgl Upload BAI untuk menghitung otomatis.';
    btns.forEach(b => b.disabled = true);
    return;
  }

  const c = pd(cVal);
  const end = pd(uVal);
  const st = new Date(c);
  st.setDate(st.getDate() + dVal);
  const days = Math.round((end - st) / 864e5);

  editAgingCalcData = {
    days: pad0(Math.max(days, 0)),
    start: fd(st),
    end: fd(end)
  };

  if (resEl) {
    resEl.innerHTML = `<b>Start Date:</b> ${B(editAgingCalcData.start)} &nbsp;·&nbsp; <b>End Date:</b> ${B(editAgingCalcData.end)} &nbsp;·&nbsp; <b>Jarak:</b> ${B(editAgingCalcData.days)} hari${days < 0 ? ' <span class="err">(upload BAI lebih awal dari start date)</span>' : ''}`;
  }
  btns.forEach(b => b.disabled = false);
}

$('#btnEditAgingToggle')?.addEventListener('click', () => {
  $('#foxitAgingDrawer')?.classList.toggle('hidden');
  syncDrawersCol();
});
$('#btnCloseAgingDrawer')?.addEventListener('click', () => {
  $('#foxitAgingDrawer')?.classList.add('hidden');
  syncDrawersCol();
});

/* ------------------------------------------------------------------ Batch Generator (Banyak BAKL Beda No PA di New Document) */
$('#btnBatchBuat')?.addEventListener('click', () => {
  if ($('#batchProgress')) $('#batchProgress').textContent = '';
  $('#batchModal')?.classList.remove('hidden');
});
$('#btnCloseBatch')?.addEventListener('click', () => $('#batchModal')?.classList.add('hidden'));
$('#btnCancelBatch')?.addEventListener('click', () => $('#batchModal')?.classList.add('hidden'));
$('#btnRunBatch')?.addEventListener('click', async () => {
  const lines = ($('#batchPaList')?.value || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) { alert('Masukkan minimal 1 No PA.'); return; }

  const origPa = D.pa;
  const prog = $('#batchProgress');
  const btn = $('#btnRunBatch');
  if (btn) btn.disabled = true;
  try {
    for (let i = 0; i < lines.length; i++) {
      const pa = lines[i];
      if (prog) prog.textContent = `⏳ Membuat PDF ${i + 1} / ${lines.length}: ${pa}…`;
      D.pa = pa;
      render();
      await new Promise(r => setTimeout(r, 120));
      await makePDF({ ...D, pa });
      await new Promise(r => setTimeout(r, 250));
    }
    if (prog) prog.innerHTML = `<span class="ok">✓ Selesai mengunduh ${lines.length} dokumen BAKL!</span>`;
  } finally {
    D.pa = origPa;
    fill();
    render();
    if (btn) btn.disabled = false;
  }
});
$('#editAgingCreate')?.addEventListener('input', updateEditAging);
$('#editAgingUpload')?.addEventListener('input', updateEditAging);
$('#editAgingDays')?.addEventListener('change', updateEditAging);

$('#editAgingActions')?.addEventListener('click', e => {
  const btn = e.target.closest('[data-aging-paste]');
  if (!btn || !editAgingCalcData) return;
  if (!base) { alert('Buka dokumen scan terlebih dahulu.'); return; }
  const mode = btn.dataset.agingPaste;
  const text = editAgingCalcData[mode];
  if (!text) return;

  const docFs = getDocStandardFs();
  const txtEl = {
    id: genElId(),
    type: 'text',
    x: Math.round(cv.width / 3),
    y: Math.round(cv.height / 2),
    text,
    fontFamily: 'Tahoma, sans-serif',
    fontSize: docFs,
    bold: true,
    italic: false,
    underline: false,
    color: '#000000',
    rotate: parseFloat($('#propRotate')?.value) || 0,
    opacity: (parseInt($('#propOpacity')?.value, 10) || 100) / 100,
    blur: parseFloat($('#propBlur')?.value) || 0
  };
  foxitElements.push(txtEl);
  pushFoxitHistory();
  setFoxitTool('select');
  selectedEl = txtEl;
  renderFoxit();
  updatePropsBar();
});

$('#flds')?.addEventListener('input', e => {
  const k = e.target.dataset.f;
  if (k && F[k]) F[k].val = e.target.value;
});

$('#flds')?.addEventListener('click', e => {
  const pasteKey = e.target.dataset.pasteOcr;
  if (pasteKey && F[pasteKey]) {
    const f = F[pasteKey];
    const val = f.val.trim();
    if (!val) { alert('Teks kosong.'); return; }

    const docFs = getDocStandardFs();
    const rot = parseFloat($('#propRotate').value) || 0;
    const op = (parseInt($('#propOpacity').value, 10) || 100) / 100;
    const bl = parseFloat($('#propBlur').value) || 0;

    // 1. If box exists, add whiteout element over old text
    if (f.box) {
      const b = f.box;
      const col = bgColor(base.getContext('2d'), b);
      foxitElements.push({
        id: genElId(),
        type: 'whiteout',
        x: b.x0 - 2,
        y: b.y0 - 2,
        w: Math.max(b.x1 - b.x0 + 4, 30),
        h: Math.max(b.y1 - b.y0 + 4, Math.round(docFs * 1.15)),
        color: col
      });
    }

    // 2. Add text element
    const posX = f.box ? f.box.x0 : Math.round(cv.width / 3);
    const posY = f.box ? f.box.y0 : Math.round(cv.height / 3);

    const txtEl = {
      id: genElId(),
      type: 'text',
      x: posX,
      y: posY,
      text: val,
      fontFamily: 'Tahoma, sans-serif',
      fontSize: docFs,
      bold: !!f.bold,
      italic: false,
      underline: false,
      color: '#000000',
      rotate: rot,
      opacity: op,
      blur: bl
    };

    foxitElements.push(txtEl);
    selectedEl = txtEl;
    pushHistory();
    renderFoxitDoc();
    renderFoxitOverlay();
    syncPropsUI();
    switchFoxitTool('select');

    const m = $('#ocrMsg');
    if (m) m.textContent = '✓ Teks "' + f.lab + '" berhasil ditempelkan ke dokumen!';
  }
});

// Run OCR
$('#btnOcrHelper').onclick = async () => {
  if (!base) { alert('Buka dokumen scan terlebih dahulu.'); return; }
  const m = $('#ocrMsg');
  if (m) m.textContent = 'Membaca teks dokumen (OCR)…';

  try {
    const r = await Tesseract.recognize(base, 'ind', {
      logger: x => {
        if (x.status === 'recognizing text' && m) {
          m.textContent = 'Membaca OCR ' + Math.round(x.progress * 100) + '%…';
        }
      }
    });
    F = parseOCR(r.data);
    renderOcrDrawer();
    if (m) m.textContent = '✓ OCR selesai dibaca. Klik "Tempel Teks" pada drawer untuk menerapkan ke dokumen.';
  } catch(err) {
    if (m) m.textContent = '⚠ OCR gagal: ' + err.message;
    F = parseOCR({ lines: [], words: [] });
    renderOcrDrawer();
  }
};

// Copy OCR data to Buat BAKL Form
$('#copyToCreate').onclick = () => {
  if (!F.pa?.val && !F.nama?.val) {
    alert('Belum ada data scan yang terdeteksi. Jalankan "⚡ Baca OCR" terlebih dahulu.');
    return;
  }
  D.pa = F.pa?.val || D.pa;
  D.ptl = F.ptl?.val || D.ptl;
  D.kedua.nama = F.nama?.val || D.kedua.nama;
  D.kedua.wakil = F.wakil?.val || D.kedua.wakil;
  D.kedua.jab = F.jab?.val || D.kedua.jab;
  D.kedua.alamat = F.alamat?.val || D.kedua.alamat;
  D.kedua.telp = F.telp?.val || D.kedua.telp;

  if (F.al0?.val) D.alasan[0] = F.al0.val;
  if (F.al1?.val) D.alasan[1] = F.al1.val;
  if (F.al2?.val) D.alasan[2] = F.al2.val;

  fill();
  render();
  switchTab('buat');
  alert('Data berhasil disalin ke formulir Buat BAKL!');
};

/* ------------------------------------------------------------------ Export & Download PDF */
$('#dl2').onclick = async () => {
  if (!base || !cv) {
    alert('Belum ada dokumen yang dimuat.');
    return;
  }

  // Ensure canvas is rendered fresh
  renderFoxitDoc();

  const pdf = new jspdf.jsPDF({ unit: 'mm', format: 'a4' });
  pdf.addImage(cv.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 210, 297);

  const pa = clean(F.pa?.val || D?.pa || 'PA');
  const thn = clean(F.thn?.val || D?.thn || new Date().getFullYear());
  const cust = clean(F.nama?.val || D?.kedua?.nama || 'Customer');
  const name = pa + '_' + thn + '_BAKL_' + cust + '.pdf';

  const blob = pdf.output('blob');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();

  await docPut({
    id: crypto.randomUUID(),
    type: 'edit',
    updated: Date.now(),
    pa: F.pa?.val || D?.pa || '',
    kedua: { nama: F.nama?.val || D?.kedua?.nama || '' },
    ptl: F.ptl?.val || D?.ptl || '',
    fname: name,
    src: scanName,
    fields: Object.fromEntries(Object.entries(F).map(([k, f]) => [k, f.val])),
    pdf: blob
  });
  renderDashboard();
};

/* ================================================================
   THEME TOGGLE
   ================================================================ */
{
  const r=document.documentElement;
  const t=localStorage.getItem('bakl_theme');
  if(t) r.dataset.theme=t;
  const updateThemeIcon=()=>{ const btn=$('#theme'); if(btn) btn.classList.toggle('is-dark', r.dataset.theme==='dark'); };
  updateThemeIcon();
  $('#theme').onclick=()=>{
    const cur=r.dataset.theme||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');
    const nxt=cur==='dark'?'light':'dark';
    r.dataset.theme=nxt; localStorage.setItem('bakl_theme',nxt);
    updateThemeIcon();
    setTimeout(()=>{docAll().then(renderBarChart);},50);
  };
}
