const fs = require('fs');

// Test what render() produces
const esc = s => String(s||'').replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const HARI = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const BLN = ['Jan','Feb','Mar','Apr','Mei','Juni','Juli','Agt','Sept','Okt','Nov','Des'];
const fday = n => String(n).padStart(2,'0');
const pad0 = n => { const v = parseInt(n, 10); return isNaN(v) ? (n||'') : (v >= 0 && v < 10 ? '0' + v : '' + v); };
const B = t => `<b>${esc(t)}</b>`;
const BD = n => `<b>${fday(n)}</b>`;
const pd = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y,m-1,d); };
const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const fd = d => `${fday(d.getDate())} ${BLN[d.getMonth()]} ${d.getFullYear()}`;

const D = {
  id: '123',
  type: 'buat',
  pa: 'A821405000900',
  docDate: '2026-11-24',
  layanan: 'IP VPN',
  ptl: 'Firda Sahala',
  kedua: { nama: 'PT INDOMARCO PRISMATAMA', wakil: 'Dcera Krasny', jab: 'PIC', alamat: 'Politeknik Negeri Bandung', telp: '123456' },
  alasan: ['Menunggu Jadwal Tescomm Dari User', '', ''],
  create: '2026-11-01',
  upload: '2026-11-15',
  aging: '5',
  petugas: [{ p: '', n: '', t: '', l: '' }, { p: '', n: '', t: '', l: '' }],
  sig: {}
};

function calc() {
  if (!D.create || !D.upload) return null;
  const c = pd(D.create);
  const end = pd(D.upload);
  const st = new Date(c);
  st.setDate(st.getDate() + Number(D.aging));
  return { st, end, days: Math.round((end - st) / 864e5) };
}

const dt = D.docDate ? pd(D.docDate) : null;
const c = calc();
console.log('dt is:', dt);
console.log('c is:', c);

const text1 = `Pada hari ini ${dt?B(HARI[dt.getDay()]):'……'} Tanggal ${dt?BD(pad0(dt.getDate())):'……'} Bulan ${dt?B(BLN[dt.getMonth()]):'……'} Tahun ${dt?B(dt.getFullYear()):'2026'} telah dilakukan pekerjaan aktivasi layanan <b>${esc(D.layanan || '…………')}</b>`;
console.log('text1:', text1);

const text2 = `Yang diperkirakan akan tertunda selama ${c?B(pad0(Math.max(c.days,0))):'…..'} hari, sejak tanggal ${c?B(fd(c.st)):'……………..'} s/d ${c?B(fd(c.end)):'…………….'} Jika kendala tersebut diatas sudah selesai, PIHAK KEDUA akan menginformasikan kepada PIHAK PERTAMA, untuk melanjutkan pekerjaan Instalasi dan Aktivasi yang tertunda.`;
console.log('text2:', text2);
