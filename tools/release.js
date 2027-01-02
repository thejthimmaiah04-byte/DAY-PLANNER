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
else {
  fs.writeFileSync(path.join(web, 'index.html'), html2); fs.writeFileSync(path.join(web, 'sw.js'), sw2);
  // update.json: what an installed app downloads. "at" decides which version is newer; "native" is the oldest APK that can run it.
  const sha = b => crypto.createHash('sha256').update(b).digest('hex'), file = path.join(web, 'update.json');
  const old = fs.existsSync(file) ? JSON.parse(read('update.json')) : {};
  const names = ['index.html', 'manifest.json', ...code, ...fs.readdirSync(web).filter(f => /^icon.*\.(svg|png)$/.test(f)), ...fs.readdirSync(path.join(web, 'fonts')).map(f => 'fonts/' + f)];
  const files = Object.fromEntries(names.map(f => [f, sha(/\.(png|woff2|ttf)$/.test(f) ? fs.readFileSync(path.join(web, f)) : read(f))]));
  const java = path.join(__dirname, '..', 'arc-android', 'android', 'app'), src = path.join(java, 'src', 'main', 'java', 'com', 'liana', 'arcweb'), text = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  const apk = sha([...fs.readdirSync(src).sort().map(f => text(path.join(src, f))), text(path.join(java, 'src', 'main', 'AndroidManifest.xml'))].join('\0')).slice(0, 10);
  const same = old.v === v && JSON.stringify(old.files) === JSON.stringify(files);
  const native = old.apk === apk ? old.native : Number(text(path.join(java, 'build.gradle')).match(/versionCode (\d+)/)[1]);
  fs.writeFileSync(file, JSON.stringify({ v, at: same ? old.at : Date.now(), native, apk, files }, null, 1) + '\n');
  console.log('stamped', v, 'needs APK', native);
}
