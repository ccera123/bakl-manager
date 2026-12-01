const fs = require('fs');
const js = fs.readFileSync('js/app.js', 'utf8');

// Find render function
const rIdx = js.indexOf('function render() {');
console.log('render starts at:', rIdx);
console.log(js.substring(rIdx, rIdx + 1200));
