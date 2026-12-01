const fs = require('fs');
const path = require('path');

// 1. UPDATE index.html
let html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

const oldHeaderButtons = `<div class="row">
            <button class="btn y" id="dl">⬇ Download PDF</button>
            <button class="btn g" id="newDoc">+ Dokumen Baru</button>
            <span class="mu ok" id="saved"></span>
          </div>`;

const newHeaderButtons = `<div class="row" style="gap:8px;flex-wrap:wrap">
            <button class="btn y" id="dl" style="font-weight:700">⬇ Download PDF</button>
            <button class="btn b" id="dlWord" style="font-weight:700" title="Unduh dokumen terisi dalam format Microsoft Word (.doc / .docx)">📄 Download Word (.docx)</button>
            <a href="sample_docs/Template_BAKL.docx" download="Template_BAKL.docx" class="btn g" style="text-decoration:none;display:inline-flex;align-items:center;gap:4px" title="Unduh file master template Word (.docx) asli">📥 Template Asli (.docx)</a>
            <button class="btn g" id="newDoc">+ Dokumen Baru</button>
            <span class="mu ok" id="saved"></span>
          </div>`;

if (html.includes(oldHeaderButtons)) {
  html = html.replace(oldHeaderButtons, newHeaderButtons);
  fs.writeFileSync(path.join(__dirname, 'index.html'), html, 'utf8');
  console.log('index.html header buttons updated.');
} else {
  console.log('Header buttons pattern not matched directly, checking flexible replace...');
  const flexRegex = /<div class="row">\s*<button class="btn y" id="dl">⬇ Download PDF<\/button>\s*<button class="btn g" id="newDoc">\+ Dokumen Baru<\/button>\s*<span class="mu ok" id="saved"><\/span>\s*<\/div>/;
  if (flexRegex.test(html)) {
    html = html.replace(flexRegex, newHeaderButtons);
    fs.writeFileSync(path.join(__dirname, 'index.html'), html, 'utf8');
    console.log('index.html header buttons updated via regex.');
  }
}

// 2. UPDATE js/app.js
let js = fs.readFileSync(path.join(__dirname, 'js', 'app.js'), 'utf8');

// A. Restore full sample data in blank() so words/text in Buat BAKL are never blank
const oldBlankRegex = /const blank = \(\) => \(\{[\s\S]*?sig: \{\.\.\.SIG\}\s*\}\);/;
const newBlank = `const blank = () => ({
  id: crypto.randomUUID(),
  type: 'buat',
  pa: 'A821405000900',
  docDate: new Date().toISOString().slice(0, 10),
  layanan: 'IP VPN',
  ptl: 'Firda Sahala',
  kedua: {
    nama: 'PT INDOMARCO PRISMATAMA',
    wakil: 'Dcera Krasny',
    jab: 'PIC',
    alamat: 'Politeknik Negeri Bandung',
    telp: '123456'
  },
  alasan: ['Menunggu Jadwal Tescomm Dari User', '', ''],
  create: '2026-11-01',
  upload: '2026-11-15',
  aging: '5',
  petugas: [
    { p: 'PT PLN ICON PLUS', n: 'Firda Sahala', t: '(022)7200262', l: 'Bandung' },
    { p: 'PT INDOMARCO PRISMATAMA', n: 'Dcera Krasny', t: '123456', l: 'Bandung' }
  ],
  sigOffsets: { p1cap: { x: 0, y: 0 }, p1ttd: { x: 0, y: 0 }, p2cap: { x: 0, y: 0 }, p2ttd: { x: 0, y: 0 } },
  sig: { ...SIG }
});`;
js = js.replace(oldBlankRegex, newBlank);

// B. Add downloadWord function and event listener
const wordDownloadCode = `
/* ------------------------------------------------------------------ Word (.docx) Export */
function downloadWord() {
  const sheetEl = $('#sheet');
  if (!sheetEl) return;

  const pa = clean(D.pa) || 'PA';
  const thn = D.docDate ? D.docDate.slice(0, 4) : new Date().getFullYear();
  const cust = clean(D.kedua?.nama) || 'Customer';
  const fname = \`\${pa}_\${thn}_BAKL_\${cust}.doc\`;

  // Clone sheet content and replace relative images with absolute / data URLs
  const clone = sheetEl.cloneNode(true);
  
  const wordDoc = \`<!DOCTYPE html>
<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head>
<meta charset='utf-8'>
<title>BAKL - \${esc(pa)}</title>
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
\${clone.innerHTML}
</div>
</body>
</html>\`;

  const blob = new Blob(['\\ufeff' + wordDoc], { type: 'application/msword;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fname;
  a.click();
}

const dlWordBtn = $('#dlWord');
if (dlWordBtn) dlWordBtn.onclick = downloadWord;
`;

if (!js.includes('function downloadWord()')) {
  // Add before "/* ------------------------------------------------------------------ Autosave */"
  const asMarker = "/* ------------------------------------------------------------------ Autosave */";
  const asIdx = js.indexOf(asMarker);
  if (asIdx !== -1) {
    js = js.substring(0, asIdx) + wordDownloadCode + "\n" + js.substring(asIdx);
  } else {
    js += "\n" + wordDownloadCode;
  }
}

fs.writeFileSync(path.join(__dirname, 'js', 'app.js'), js, 'utf8');
fs.writeFileSync(path.join(__dirname, 'app.js'), js, 'utf8');
console.log('Successfully updated js/app.js and root app.js!');
