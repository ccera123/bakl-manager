const fs = require('fs');
const js = fs.readFileSync('js/app.js', 'utf8');

// Mock browser globals
global.window = {
  addEventListener: () => {},
  crypto: { randomUUID: () => '123' },
  localStorage: { getItem: () => null, setItem: () => {} },
  matchMedia: () => ({ matches: false })
};
const mockElem = {
  style: {},
  dataset: {},
  classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
  addEventListener: () => {},
  appendChild: () => {},
  getContext: () => ({
    drawImage: () => {},
    getImageData: () => ({ data: new Uint8ClampedArray(100) }),
    putImageData: () => {},
    measureText: () => ({ width: 50 }),
    beginPath: () => {},
    stroke: () => {},
    fill: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    clearRect: () => {},
    save: () => {},
    restore: () => {},
    translate: () => {},
    rotate: () => {},
    strokeRect: () => {},
    fillRect: () => {},
    fillText: () => {}
  }),
  toDataURL: () => 'data:image/png;base64,123'
};
global.document = {
  getElementById: () => mockElem,
  querySelector: () => mockElem,
  querySelectorAll: () => [mockElem],
  addEventListener: () => {},
  createElement: () => mockElem,
  documentElement: { dataset: {} }
};
global.pdfjsLib = { GlobalWorkerOptions: {} };
global.Tesseract = {};
global.jspdf = { jsPDF: function() { return { addImage: () => {}, output: () => new Blob() }; } };
global.Blob = function() {};
global.URL = { createObjectURL: () => 'blob:test' };
global.Image = function() {
  this.naturalWidth = 100;
  this.naturalHeight = 100;
};

try {
  eval(js);
  console.log('SUCCESS: app.js loaded without error!');
  console.log('D is initialized:', typeof D !== 'undefined');
  if (typeof render === 'function') {
    render();
    console.log('SUCCESS: render() executed without error!');
  }
} catch (err) {
  console.error('RUNTIME ERROR IN app.js:', err);
}
