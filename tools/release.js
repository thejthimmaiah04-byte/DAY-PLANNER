// Stamps a version, computed from the files' content, into index.html and sw.js.
// Run after any change in web/:  node tools/release.js      (--check only verifies)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const web = path.join(__dirname, '..', 'web'), read = f => fs.readFileSync(path.join(web, f), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html'), sw = read('sw.js');
const code = [...html.matchAll(/(?:src|href)="((?:js\/[\w-]+|app)\.(?:js|css))\?v=\w+"/g)].map(m => m[1]);
const missing = code.filter(f => !sw.includes("'" + f + "'"));
if (missing.length) { console.error('Not listed in sw.js: ' + missing.join(', ')); process.exit(1); }
const strip = html.replace(/\?v=\w+"/g, '?v="'), swStrip = sw.replace(/const VERSION = '\w+'/, '');
const v = crypto.createHash('sha1').update([strip, swStrip, ...code.map(read)].join('\0')).digest('hex').slice(0, 10);
const html2 = html.replace(/\?v=\w+"/g, '?v=' + v + '"'), sw2 = sw.replace(/const VERSION = '\w+'/, "const VERSION = '" + v + "'");
if (process.argv.includes('--check')) { if (html2 !== html || sw2 !== sw) { console.error('Out of date. Run: node tools/release.js'); process.exit(1); } console.log('version ok', v); }
else { fs.writeFileSync(path.join(web, 'index.html'), html2); fs.writeFileSync(path.join(web, 'sw.js'), sw2); console.log('stamped', v); }
