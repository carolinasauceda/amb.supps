#!/usr/bin/env node
/*
 * Puntos de venta. Corre DESPUÉS de build-instagram.js (que crea dist/).
 *  1. Lee content/puntos-venta.json (lo edita el panel /admin).
 *  2. Escribe las tarjetas en dist/puntos-de-venta/index.html, entre <!-- PV:START --> y <!-- PV:END -->.
 *  3. Si hay al menos un punto de venta:
 *     - muestra la sección "Puntos de venta" en dist/index.html, después del catálogo (entre <!-- PV-HOME:START --> y <!-- PV-HOME:END -->),
 *     - permite que Google indexe la página (meta robots),
 *     - agrega la página a dist/sitemap.xml.
 *     Si la lista está vacía, nada de eso aparece y la página queda con noindex.
 *
 * Un punto de venta con datos incompletos se omite con un aviso; nunca detiene la publicación
 * del resto del sitio. Solo falla si el JSON está roto o faltan los marcadores.
 *
 * Uso local:  npm run build      (o  npm run build:rapido  sin optimizar imágenes)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const DATA = process.env.PV_DATA ? path.resolve(process.env.PV_DATA) : path.join(ROOT, 'content', 'puntos-venta.json');
const NO_OPT = process.argv.includes('--no-optimize');
const PAGE_URL = 'https://ambsuplementos.com/puntos-de-venta/';
const WA = '528683627506';
const LOGO_H = 160;               // alto máximo del logo optimizado (px)
const FOTO_W = 800, FOTO_H = 600; // la foto del punto de venta se recorta horizontal (4:3)

const fail = (msg) => { console.error('\n[pv] ERROR: ' + msg + '\n'); process.exit(1); };
const warn = (msg) => console.warn('[pv] aviso: ' + msg);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const txt = (v) => String(v == null ? '' : v).trim();

function httpsUrl(u, hostRe) {
  try {
    const x = new URL(txt(u));
    if (x.protocol === 'https:' && (!hostRe || hostRe.test(x.hostname))) return x.href;
  } catch (e) { /* inválida */ }
  return '';
}

function readPoints() {
  if (!fs.existsSync(DATA)) { warn('no existe ' + path.relative(ROOT, DATA) + '; la lista queda vacía.'); return []; }
  let data;
  try { data = JSON.parse(fs.readFileSync(DATA, 'utf8')); }
  catch (e) { fail('No se pudo leer ' + path.relative(ROOT, DATA) + ': ' + e.message); }
  const list = data && Array.isArray(data.puntos) ? data.puntos : [];
  const out = [];
  list.forEach((p, i) => {
    if (!p || typeof p !== 'object') return;
    const nombre = txt(p.nombre), direccion = txt(p.direccion);
    if (!nombre || !direccion) { warn('el punto de venta #' + (i + 1) + ' no tiene nombre o dirección; se omite.'); return; }
    const mapa = httpsUrl(p.mapa) ||
      'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(nombre + ', ' + direccion + ', Matamoros, Tamaulipas');
    const instagram = httpsUrl(p.instagram, /(^|\.)instagram\.com$/);
    if (txt(p.instagram) && !instagram) warn('el enlace de Instagram de "' + nombre + '" no es válido; se omite el botón.');
    // Teléfono en formato internacional (+52...) para el enlace "tel:" y los datos estructurados
    let tel = txt(p.telefono).replace(/[^\d+]/g, '');
    if (/^\d{10}$/.test(tel)) tel = '+52' + tel;
    else if (/^52\d{10}$/.test(tel)) tel = '+' + tel;
    // El panel pide estos datos para que todas las tarjetas se vean iguales; si faltan, solo se avisa.
    const faltan = ['foto', 'logo', 'horario'].filter(k => !txt(p[k]));
    if (faltan.length) warn('a "' + nombre + '" le falta: ' + faltan.join(', ') + '. Su tarjeta se verá distinta a las demás.');
    out.push({ nombre, direccion, tipo: txt(p.tipo) || 'Punto de venta', horario: txt(p.horario), nota: txt(p.nota), telefono: txt(p.telefono), tel, mapa, instagram, logo: txt(p.logo), foto: txt(p.foto) });
  });
  return out;
}

// kind: 'logo' (se reduce sin recortar) o 'foto' (se recorta a FOTO_W x FOTO_H)
async function prepareImage(img, kind, sharp) {
  if (!img) return '';
  const rel = img.replace(/^\/+/, '');
  const src = path.resolve(ROOT, rel);
  if (!src.startsWith(ROOT + path.sep) || !fs.existsSync(src)) { warn('no se encontró la imagen "' + img + '" (' + kind + '); se omite.'); return ''; }
  const original = '/' + rel.split(path.sep).join('/');
  if (NO_OPT || !sharp) return original;
  try {
    const buf = fs.readFileSync(src);
    const name = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 10) + '-' + kind + '.webp';
    const outDir = path.join(DIST, 'static', 'img', 'puntos', 'web');
    fs.mkdirSync(outDir, { recursive: true });
    const resize = kind === 'foto'
      ? { width: FOTO_W, height: FOTO_H, fit: 'cover' }
      : { height: LOGO_H, width: LOGO_H * 3, fit: 'inside', withoutEnlargement: true };
    await sharp(buf).rotate().resize(resize).webp({ quality: kind === 'foto' ? 78 : 85 }).toFile(path.join(outDir, name));
    return '/static/img/puntos/web/' + name;
  } catch (e) {
    warn('no se pudo optimizar la imagen "' + img + '" (' + e.message + '); se usa la original.');
    return original;
  }
}

function card(p) {
  const lines = [];
  lines.push(`          <article class="card pv-card">`);
  if (p.fotoSrc) lines.push(`            <div class="pv-foto"><img src="${esc(p.fotoSrc)}" alt="Productos de AMB en ${esc(p.nombre)}" width="${FOTO_W}" height="${FOTO_H}" loading="lazy" decoding="async"></div>`);
  if (p.logoSrc) lines.push(`            <div class="pv-logo"><img src="${esc(p.logoSrc)}" alt="Logo de ${esc(p.nombre)}" loading="lazy" decoding="async"></div>`);
  lines.push(`            <span class="k">${esc(p.tipo.toUpperCase())}</span>`);
  lines.push(`            <h3>${esc(p.nombre)}</h3>`);
  if (p.nota) lines.push(`            <p class="pv-nota">${esc(p.nota)}</p>`);
  lines.push(`            <ul class="pv-datos">`);
  lines.push(`              <li><span aria-hidden="true">📍</span> ${esc(p.direccion)}</li>`);
  if (p.horario) lines.push(`              <li><span aria-hidden="true">🕒</span> ${esc(p.horario)}</li>`);
  if (p.tel) lines.push(`              <li><span aria-hidden="true">📞</span> <a href="tel:${esc(p.tel)}">${esc(p.telefono)}</a></li>`);
  lines.push(`            </ul>`);
  lines.push(`            <div class="card-actions">`);
  lines.push(`              <a class="btn" href="${esc(p.mapa)}" target="_blank" rel="noopener">Cómo llegar</a>`);
  if (p.instagram) {
    lines.push(`              <a class="btn ghost" href="${esc(p.instagram)}" target="_blank" rel="noopener noreferrer">Ver Instagram</a>`);
  } else {
    // Sin Instagram: botón de WhatsApp de AMB para que todas las tarjetas tengan dos botones
    const msg = 'Hola, vi su página web y quiero información del punto de venta ' + p.nombre + '.';
    lines.push(`              <a class="btn ghost wa" href="https://wa.me/${WA}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener" data-msg="${esc(msg)}" data-wa="puntos_venta_tarjeta">Pedir por WhatsApp</a>`);
  }
  lines.push(`            </div>`);
  lines.push(`          </article>`);
  return lines.join('\n');
}

function homeSection(n, conNota) {
  return `
      <section id="puntos-de-venta">
        <div class="contact">
          <h2>¿Lo quieres hoy?</h2>
          <p class="sub">Cómpralo en persona en ${n === 1 ? 'nuestro punto de venta' : 'nuestros ' + n + ' puntos de venta'} de Matamoros.${conNota.map((p) => ' ' + esc(p.nombre) + ': ' + esc(p.nota.charAt(0).toLowerCase() + p.nota.slice(1))).join('')}</p>
          <a class="btn" href="/puntos-de-venta/">Ver puntos de venta</a>
        </div>
      </section>
`;
}

// Fecha (AAAA-MM-DD) de la última vez que se guardó la lista en el panel, según git; si no hay git, hoy.
function lastEdited() {
  try {
    const out = require('child_process').execFileSync('git', ['log', '-1', '--format=%cs', '--', path.relative(ROOT, DATA)],
      { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(out)) return out;
  } catch (e) { /* sin git */ }
  return new Date().toISOString().slice(0, 10);
}

// Datos estructurados: lista de los negocios aliados (no son sucursales de AMB).
const SCHEMA_TYPE = { 'Gimnasio': 'ExerciseGym', 'Tienda': 'Store' };
function schema(points) {
  const abs = (u) => (u && u.startsWith('/') ? 'https://ambsuplementos.com' + u : u);
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Puntos de venta de AMB Mind and Body en Matamoros',
    url: PAGE_URL,
    numberOfItems: points.length,
    itemListElement: points.map((p, i) => {
      const biz = {
        '@type': SCHEMA_TYPE[p.tipo] || 'LocalBusiness',
        name: p.nombre,
        address: { '@type': 'PostalAddress', streetAddress: p.direccion, addressLocality: 'Matamoros', addressRegion: 'Tamaulipas', addressCountry: 'MX' },
        hasMap: p.mapa,
      };
      if (p.tel) biz.telephone = p.tel;
      if (p.fotoSrc) biz.image = abs(p.fotoSrc);
      if (p.logoSrc) biz.logo = abs(p.logoSrc);
      if (p.instagram) biz.sameAs = [p.instagram];
      return { '@type': 'ListItem', position: i + 1, item: biz };
    }),
  };
}

function replaceBetween(file, re, value, label) {
  const html = fs.readFileSync(file, 'utf8');
  if (!re.test(html)) fail(path.relative(DIST, file) + ' no tiene los marcadores ' + label + '.');
  fs.writeFileSync(file, html.replace(re, (m, a, b) => a + value + b));
}

(async () => {
  if (!fs.existsSync(DIST)) fail('No existe dist/. Corre primero scripts/build-instagram.js.');
  const points = readPoints();
  let sharp = null;
  if (points.some(p => p.logo || p.foto) && !NO_OPT) {
    try { sharp = require('sharp'); } catch (e) { warn('"sharp" no está instalado; se usarán las imágenes originales.'); }
  }
  for (const p of points) {
    p.logoSrc = await prepareImage(p.logo, 'logo', sharp);
    p.fotoSrc = await prepareImage(p.foto, 'foto', sharp);
  }

  const page = path.join(DIST, 'puntos-de-venta', 'index.html');
  if (!fs.existsSync(page)) fail('No existe puntos-de-venta/index.html.');

  if (points.length) {
    replaceBetween(page, /(<!-- PV:START[^>]*-->)[\s\S]*?(<!-- PV:END -->)/,
      '\n        <div class="grid pv-grid">\n' + points.map(card).join('\n') + '\n        </div>\n        ', 'PV:START / PV:END');
    replaceBetween(page, /(<!-- PV:ROBOTS[^>]*-->)[\s\S]*?(<!-- PV:ROBOTS:END -->)/,
      '\n  <meta name="robots" content="index, follow, max-image-preview:large">\n  ', 'PV:ROBOTS');
    replaceBetween(path.join(DIST, 'index.html'), /(<!-- PV-HOME:START[^>]*-->)[\s\S]*?(<!-- PV-HOME:END -->)/,
      homeSection(points.length, points.filter((p) => p.nota)) + '      ', 'PV-HOME:START / PV-HOME:END');
    replaceBetween(page, /(<!-- PV:SCHEMA[^>]*-->)[\s\S]*?(<!-- PV:SCHEMA:END -->)/,
      '\n  <script type="application/ld+json">\n' + JSON.stringify(schema(points), null, 2).replace(/</g, '\\u003c') + '\n  </script>\n  ', 'PV:SCHEMA');
    const sm = path.join(DIST, 'sitemap.xml');
    if (fs.existsSync(sm)) {
      const xml = fs.readFileSync(sm, 'utf8');
      if (!xml.includes(PAGE_URL)) {
        const nl = xml.includes('\r\n') ? '\r\n' : '\n';
        const entry = ['  <url>', `    <loc>${PAGE_URL}</loc>`, `    <lastmod>${lastEdited()}</lastmod>`, '    <changefreq>monthly</changefreq>', '    <priority>0.7</priority>', '  </url>', ''].join(nl);
        fs.writeFileSync(sm, xml.replace('</urlset>', entry + '</urlset>'));
      }
    }
  }
  updateLlms(points);
  console.log('[pv] listo: ' + points.length + ' punto(s) de venta' + (points.length ? '.' : ' (página oculta: noindex y sin sección en el inicio).'));
})().catch((e) => fail(e.stack || e.message));

// llms.txt (resumen para asistentes de IA): los puntos de venta salen de la misma lista del panel.
// Si faltan los marcadores solo se avisa: este archivo nunca debe detener la publicación.
function updateLlms(points) {
  const file = path.join(DIST, 'llms.txt');
  if (!fs.existsSync(file)) return;
  let s = fs.readFileSync(file, 'utf8');
  const nl = s.includes('\r\n') ? '\r\n' : '\n';
  const frase = (v) => txt(v).replace(/\s+/g, ' ').replace(/[.\s]+$/, '');
  const conCiudad = (d) => (/matamoros/i.test(d) ? d : d + ', Matamoros, Tamaulipas');
  const lista = points.map((p) => '- ' + frase(p.nombre) + ' (' + frase(p.tipo).toLowerCase() + '): ' + conCiudad(frase(p.direccion)) + '.' +
    (p.horario ? ' Horario: ' + frase(p.horario) + '.' : '') + (p.nota ? ' ' + frase(p.nota) + '.' : '') + (p.telefono ? ' Tel. ' + frase(p.telefono) + '.' : ''));
  const bloques = {
    'PV-LLMS-NOTA': points.length ? 'También se puede comprar en persona en los puntos de venta aliados (' + PAGE_URL + ').' : '',
    'PV-LLMS': points.length ? ['Puntos de venta aliados:'].concat(lista).join(nl) : '',
  };
  for (const k of Object.keys(bloques)) {
    const re = new RegExp('(<!-- ' + k + ':START[^>]*-->)[\\s\\S]*?(<!-- ' + k + ':END -->)');
    if (!re.test(s)) { warn('llms.txt no tiene los marcadores ' + k + '; no se actualiza esa parte.'); continue; }
    s = s.replace(re, (m, a, b) => a + nl + (bloques[k] ? bloques[k] + nl : '') + b);
  }
  fs.writeFileSync(file, s);
}
