// Copies the web app into www/ so Capacitor can package it. Run via: npm run sync
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', 'web'), dst = path.join(__dirname, 'www');
fs.rmSync(dst, { recursive: true, force: true }); fs.mkdirSync(dst, { recursive: true });
const keep = ['update.json', 'index.html', 'manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png', 'app.css'];
keep.forEach(f => fs.copyFileSync(path.join(src, f), path.join(dst, f)));
fs.cpSync(path.join(src, 'js'), path.join(dst, 'js'), { recursive: true });
fs.cpSync(path.join(src, 'fonts'), path.join(dst, 'fonts'), { recursive: true });
// Optional private file (never committed): {"link": "https://script.google.com/…/exec"} is built into the app
const priv = path.join(__dirname, 'local.json');
if (fs.existsSync(priv)) {
  const link = JSON.parse(fs.readFileSync(priv, 'utf8')).link, page = path.join(dst, 'index.html');
  const html = fs.readFileSync(page, 'utf8'), at = '<script src="js/core.js';
  if (!html.includes(at)) throw new Error('core.js tag not found');
  fs.writeFileSync(page, html.replace(at, () => '<script>window.ARC_LINK=' + JSON.stringify(link) + '</script>\n' + at));
}
console.log('web copied to www/');
