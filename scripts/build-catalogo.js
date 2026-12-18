#!/usr/bin/env node
/*
 * Catálogo con precios. Corre DESPUÉS de build-instagram.js (que crea dist/).
 *  1. Lee la copia pública del catálogo que publica AMB Control en Firebase (publico/catalogo).
 *  2. Escribe las tarjetas en dist/catalogo/index.html, entre <!-- CAT:START --> y <!-- CAT:END -->,
 *     para que Google y los asistentes de IA vean los productos aunque no ejecuten JavaScript.
 *  3. Agrega los datos estructurados (Product + Offer) entre <!-- CAT:SCHEMA --> y <!-- CAT:SCHEMA:END -->.
 *
 * En el navegador, static/js/catalogo.js reemplaza estas tarjetas por la versión en vivo
 * (con precios al momento, sabores y carrito).
 *
 * NUNCA detiene la publicación del sitio: si Firebase no responde o el documento aún no existe,
 * deja la página como está (con el cargador) y solo muestra un aviso.
 *
 * Uso local:  npm run build      (o  CAT_DATA=archivo.json npm run build  para probar con datos)
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const FUENTE = 'https://firestore.googleapis.com/v1/projects/amb-control/databases/(default)/documents/publico/catalogo';
const PAGE_URL = 'https://ambsuplementos.com/catalogo/';
const ORDEN_ESTADO = { 'Disponible': 0, 'Últimas piezas': 1, 'En tienda': 2, 'Bajo pedido': 3 };
const ORDEN_CAT = ['Proteínas', 'Preentrenos', 'Creatinas', 'Quemadores', 'Aminoácidos', 'Vitaminas', 'Accesorios', 'Otros'];
const DISPONIBILIDAD = {
  'Disponible': 'https://schema.org/InStock',
  'Últimas piezas': 'https://schema.org/LimitedAvailability',
  'En tienda': 'https://schema.org/InStoreOnly',
  'Bajo pedido': 'https://schema.org/BackOrder'
};
const BADGE = { 'Disponible': 'ok', 'Últimas piezas': 'warn', 'En tienda': 'tienda', 'Bajo pedido': 'pedido' };

const warn = (msg) => console.warn('[cat] aviso: ' + msg);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const txt = (v, max) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '').slice(0, max || 120);
const num = (v) => { const n = Number(v); return isFinite(n) && n > 0 ? Math.round(n) : 0; };
const money = (n) => '$' + n.toLocaleString('es-MX');

async function leer() {
  if (process.env.CAT_DATA) return JSON.parse(fs.readFileSync(path.resolve(process.env.CAT_DATA), 'utf8'));
  if (typeof fetch !== 'function') throw new Error('esta versión de Node no tiene fetch');
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(FUENTE, { signal: ctrl.signal });
    if (r.status === 404) throw new Error('AMB Control todavía no publica el catálogo (publico/catalogo no existe)');
    if (r.status === 403) throw new Error('Firebase no permite leer publico/catalogo: revisa las reglas');
    if (!r.ok) throw new Error('Firebase respondió ' + r.status);
    const doc = await r.json();
    const s = doc && doc.fields && doc.fields.json && doc.fields.json.stringValue;
    if (!s) throw new Error('el documento no tiene el campo "json"');
    return JSON.parse(s);
  } finally { clearTimeout(t); }
}

function limpiar(raw) {
  const prods = raw && Array.isArray(raw.productos) ? raw.productos : [];
  const vistos = new Set();
  const out = [];
  for (const p of prods) {
    if (!p || typeof p !== 'object') continue;
    const sku = txt(p.sku, 40), nombre = txt(p.nombre || p.producto);
    if (!sku || !nombre || vistos.has(sku)) continue;
    vistos.add(sku);
    const estado = txt(p.estado, 40);
    const sabor = txt(p.sabor, 60);
    const foto = txt(p.foto, 2048);
    out.push({
      sku, nombre,
      cat: txt(p.cat || p.categoria, 40) || 'Otros',
      marca: txt(p.marca, 60),
      sabor: /^s\/?s$|^sin sabor$/i.test(sabor) ? '' : sabor,
      pres: txt(p.pres || p.presentacion, 40),
      precio: num(p.precio),
      estado: Object.prototype.hasOwnProperty.call(ORDEN_ESTADO, estado) ? estado : 'Bajo pedido',
      foto: /^https:\/\//i.test(foto) ? foto.replace(/^(https:\/\/amb-control\.netlify\.app)(\/fotos\/[^?#]+)/i, (m, a, b) => a + b.toLowerCase()) : ''
    });
  }
  return out;
}

function agrupar(prods) {
  const grupos = new Map();
  for (const p of prods) {
    const k = (p.marca + '|' + p.nombre + '|' + p.pres).toLowerCase();
    if (!grupos.has(k)) grupos.set(k, { cat: p.cat, marca: p.marca, nombre: p.nombre, pres: p.pres, vars: [] });
    grupos.get(k).vars.push(p);
  }
  return [...grupos.values()].map((g) => {
    g.vars.sort((a, b) => ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]);
    g.mejor = g.vars[0];
    const precios = g.vars.map((v) => v.precio).filter(Boolean);
    g.desde = precios.length ? Math.min(...precios) : 0;
    g.varios = new Set(precios).size > 1;
    return g;
  }).sort((a, b) => {
    const ca = ORDEN_CAT.indexOf(a.cat) < 0 ? 99 : ORDEN_CAT.indexOf(a.cat);
    const cb = ORDEN_CAT.indexOf(b.cat) < 0 ? 99 : ORDEN_CAT.indexOf(b.cat);
    return (ORDEN_ESTADO[a.mejor.estado] - ORDEN_ESTADO[b.mejor.estado]) || (ca - cb) || a.marca.localeCompare(b.marca, 'es');
  });
}

function tarjeta(g) {
  const e = g.mejor.estado;
  const sabores = g.vars.map((v) => v.sabor).filter(Boolean);
  return `          <article class="cat-card">
            <div class="cat-foto sin-foto" role="img" aria-label="${esc([g.marca, g.nombre, g.pres].filter(Boolean).join(' '))}"><div class="cat-etiqueta">${g.marca ? `<span class="cat-et-marca">${esc(g.marca)}</span>` : ''}<span class="cat-et-nombre">${esc(g.nombre)}</span>${g.pres ? `<span class="cat-et-pres">${esc(g.pres)}</span>` : ''}</div></div>
            <div class="cat-body">
              <div class="cat-top"><span class="k">${esc((g.marca || g.cat).toUpperCase())}</span><span class="cat-badge ${BADGE[e]}">${esc(e)}</span></div>
              <h3>${esc(g.nombre)}</h3>
              ${g.pres ? `<p class="cat-pres">${esc(g.pres)}</p>` : ''}
              ${sabores.length ? `<p class="cat-donde">${sabores.length > 1 ? 'Sabores' : 'Sabor'}: ${esc(sabores.join(', '))}</p>` : ''}
              <div class="cat-pie"><span class="cat-precio${g.desde ? '' : ' sin-precio'}">${g.desde ? (g.varios ? 'Desde ' : '') + money(g.desde) : 'Precio por WhatsApp'}</span></div>
            </div>
          </article>`;
}

function schema(grupos) {
  const items = [];
  grupos.forEach((g) => g.vars.forEach((v) => {
    if (!v.precio) return;
    const prod = {
      '@type': 'Product',
      name: [v.marca, v.nombre, v.pres].filter(Boolean).join(' ') + (v.sabor ? ' sabor ' + v.sabor : ''),
      sku: v.sku,
      category: v.cat,
      offers: {
        '@type': 'Offer',
        price: String(v.precio),
        priceCurrency: 'MXN',
        availability: DISPONIBILIDAD[v.estado],
        url: PAGE_URL,
        seller: { '@id': 'https://ambsuplementos.com/#negocio' }
      }
    };
    if (v.marca) prod.brand = { '@type': 'Brand', name: v.marca };
    if (v.foto) prod.image = v.foto;
    items.push({ '@type': 'ListItem', position: items.length + 1, item: prod });
  }));
  return { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Catálogo AMB Mind and Body', itemListElement: items };
}

function reemplazar(html, re, valor) {
  if (!re.test(html)) throw new Error('faltan los marcadores ' + re.source.slice(0, 20));
  return html.replace(re, (m, a, b) => a + valor + b);
}

(async () => {
  const page = path.join(DIST, 'catalogo', 'index.html');
  if (!fs.existsSync(page)) { warn('no existe dist/catalogo/index.html; se omite.'); return; }
  let grupos;
  try {
    grupos = agrupar(limpiar(await leer()));
    if (!grupos.length) throw new Error('el catálogo publicado está vacío');
  } catch (e) {
    warn(e.message + '. La página del catálogo se publica sin productos precargados (se cargan en vivo).');
    return;
  }
  let html = fs.readFileSync(page, 'utf8');
  html = reemplazar(html, /(<!-- CAT:START[^>]*-->)[\s\S]*?(<!-- CAT:END -->)/, '\n' + grupos.map(tarjeta).join('\n') + '\n          ');
  html = reemplazar(html, /(<!-- CAT:SCHEMA[^>]*-->)[\s\S]*?(<!-- CAT:SCHEMA:END -->)/,
    '\n  <script type="application/ld+json" id="cat-schema">\n' + JSON.stringify(schema(grupos), null, 2).replace(/</g, '\\u003c') + '\n  </script>\n  ');
  html = html.replace('aria-busy="true"', 'aria-busy="false"');
  fs.writeFileSync(page, html);
  console.log('[cat] listo: ' + grupos.length + ' productos precargados en /catalogo/.');
})().catch((e) => { warn(e.stack || e.message); });
