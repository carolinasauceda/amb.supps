#!/usr/bin/env node
/*
 * Genera la carpeta "dist" que Cloudflare publica.
 *  1. Copia el sitio a dist/ (sin scripts, contenido ni archivos de configuración).
 *  2. Lee content/instagram.json (lo edita el panel /admin).
 *  3. Optimiza cada imagen (cuadrada 600x600, WebP) y la guarda en dist/static/img/ig/web/.
 *  4. Escribe la sección de Instagram en dist/index.html, entre <!-- IG:START --> e <!-- IG:END -->.
 *
 * Si algo está mal (JSON inválido, faltan los marcadores, ninguna imagen válida) el proceso
 * termina con error: Cloudflare NO publica y el sitio anterior se queda como está.
 *
 * Uso local:  npm install && npm run build      (o  npm run build:rapido  sin optimizar imágenes)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const DATA = path.join(ROOT, 'content', 'instagram.json');
const NO_OPT = process.argv.includes('--no-optimize');
const SIZE = 600;
const PROFILE_URL = 'https://www.instagram.com/amb.supps/';
const FALLBACK_ALT = 'Publicación de AMB Mind and Body en Instagram';
const EXCLUDE = new Set([
  '.git', '.github', '.gitignore', '.DS_Store', 'node_modules', 'dist',
  'scripts', 'content', 'package.json', 'package-lock.json', 'LEEME.md', 'LEEME.txt',
  'cloudflare', 'wrangler.jsonc', '.wrangler'
]);

const fail = (msg) => { console.error('\n[ig] ERROR: ' + msg + '\n'); process.exit(1); };
const warn = (msg) => console.warn('[ig] aviso: ' + msg);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function readPosts() {
  let data;
  try { data = JSON.parse(fs.readFileSync(DATA, 'utf8')); }
  catch (e) { fail('No se pudo leer content/instagram.json: ' + e.message); }
  if (!data || !Array.isArray(data.posts)) fail('content/instagram.json debe tener una lista "posts".');
  return data.posts;
}

function cleanUrl(u) {
  try {
    const x = new URL(String(u || '').trim());
    if (x.protocol === 'https:' && /(^|\.)instagram\.com$/.test(x.hostname)) return x.href;
  } catch (e) { /* se usa el perfil */ }
  return PROFILE_URL;
}

function copySite() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });
  for (const name of fs.readdirSync(ROOT)) {
    if (EXCLUDE.has(name)) continue;
    fs.cpSync(path.join(ROOT, name), path.join(DIST, name), { recursive: true });
  }
}

async function prepareImage(post, sharp) {
  const rel = String(post.image || '').replace(/^\/+/, '');
  const src = path.resolve(ROOT, rel);
  if (!rel || !src.startsWith(ROOT + path.sep) || !fs.existsSync(src)) {
    warn('no se encontró la imagen "' + post.image + '", se omite esa publicación.');
    return null;
  }
  const original = '/' + rel.split(path.sep).join('/');
  if (NO_OPT || !sharp) return original;
  try {
    const buf = fs.readFileSync(src);
    const name = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 10) + '.webp';
    const outDir = path.join(DIST, 'static', 'img', 'ig', 'web');
    fs.mkdirSync(outDir, { recursive: true });
    await sharp(buf).rotate().resize(SIZE, SIZE, { fit: 'cover' }).webp({ quality: 80 }).toFile(path.join(outDir, name));
    return '/static/img/ig/web/' + name;
  } catch (e) {
    warn('no se pudo optimizar "' + post.image + '" (' + e.message + '); se usa la original.');
    return original;
  }
}

function render(items) {
  return items.map((it, i) =>
`          <li><a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" aria-label="Ver publicación ${i + 1} en Instagram">
              <img src="${esc(it.src)}" alt="${esc(it.alt)}" width="${SIZE}" height="${SIZE}" loading="lazy" decoding="async"></a></li>`
  ).join('\n');
}

(async () => {
  const posts = readPosts();
  let sharp = null;
  if (!NO_OPT) {
    try { sharp = require('sharp'); }
    catch (e) { warn('"sharp" no está instalado; se usarán las imágenes originales (corre "npm install").'); }
  }

  copySite();

  const items = [];
  for (const p of posts) {
    if (!p || typeof p !== 'object') continue;
    const src = await prepareImage(p, sharp);
    if (!src) continue;
    items.push({ src, url: cleanUrl(p.url), alt: (p.alt || '').trim() || FALLBACK_ALT });
  }
  if (!items.length) fail('Ninguna publicación tiene una imagen válida. No se publica nada nuevo.');

  const file = path.join(DIST, 'index.html');
  if (!fs.existsSync(file)) fail('No existe index.html en la raíz del proyecto.');
  const html = fs.readFileSync(file, 'utf8');
  const re = /(<!-- IG:START[^>]*-->)[\s\S]*?(<!-- IG:END -->)/;
  if (!re.test(html)) fail('index.html no tiene los marcadores <!-- IG:START --> e <!-- IG:END -->.');
  fs.writeFileSync(file, html.replace(re, (m, a, b) => a + '\n        <ul class="insta">\n' + render(items) + '\n        </ul>\n        ' + b));

  console.log('[ig] listo: ' + items.length + ' publicaciones' + (NO_OPT || !sharp ? ' (sin optimizar)' : ' (optimizadas)') + '. Salida en dist/');
})().catch((e) => fail(e.stack || e.message));
