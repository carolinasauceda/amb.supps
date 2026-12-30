#!/usr/bin/env node
/*
 * Catálogo con precios. Corre DESPUÉS de build-instagram.js (que crea dist/).
 *  1. Lee la lista del proveedor que publica AMB Control en Firebase (publico/proveedor y sus partes).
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
// Mismo interruptor que MOSTRAR_OUTLET en static/js/catalogo.js
const MOSTRAR_OUTLET = /var MOSTRAR_OUTLET = true/.test(require('fs').readFileSync(require('path').join(__dirname, '..', 'static/js/catalogo.js'), 'utf8'));
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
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

const BASE = 'https://firestore.googleapis.com/v1/projects/amb-control/databases/(default)/documents/publico/';
const MAX_PRECARGA = 150; // tarjetas escritas en el HTML; el resto se carga en vivo

// "Destacados" del inicio y de las páginas de producto (entre <!-- DEST:START <página> --> y <!-- DEST:END -->).
// Mismo criterio que la pestaña Destacados del catálogo: productos con foto, primero las marcas de MARCAS_TOP
// (se lee de static/js/catalogo.js para que no se desfasen). Se toma una marca por turno para que no salgan
// cinco de la misma, y dentro de cada marca la categoría que menos se ha usado.
// static/js/destacados.js actualiza el precio en vivo al abrir la página.
const MARCAS_TOP = (() => {
  try {
    const m = /var MARCAS_TOP = (\[[^\]]*\]);/.exec(fs.readFileSync(path.join(ROOT, 'static', 'js', 'catalogo.js'), 'utf8'));
    return m ? JSON.parse(m[1]) : [];
  } catch (e) { return []; }
})();
// Categorías corregidas: las mismas de CAT_FIJA en static/js/catalogo.js
const CAT_FIJA = (() => {
  try {
    const m = /var CAT_FIJA = (\{[\s\S]*?\});/.exec(fs.readFileSync(path.join(ROOT, 'static', 'js', 'catalogo.js'), 'utf8'));
    return m ? JSON.parse(m[1]) : {};
  } catch (e) { return {}; }
})();
const catDe = (f) => (!/^outlet$/i.test(String(f[3] || '').trim()) && CAT_FIJA[(String(f[1] || '').trim() + '|' + String(f[2] || '').trim()).toLowerCase()]) || f[3];
const ORDEN_CAT_DEST = ['Proteínas', 'Creatinas', 'Preentrenos', 'Aminoácidos', 'Quemadores', 'Vitaminas', 'Vitaminas y salud', 'Snacks y bebidas', 'Accesorios', 'Otros'];
const MAX_DEST = 5;
const MAX_OFERTAS = 12; // el inicio las muestra en carrusel, como los combos
const ES_MUJER = /she fit|wom[ae]n|mujer|inositol/i;
const DEST_PAGINAS = {
  inicio: { archivo: 'index.html', ofertas: true, filtro: () => true },
  proteina: { archivo: 'productos/proteina/index.html', filtro: (g) => g.cat === 'Proteínas' },
  creatina: { archivo: 'productos/creatina/index.html', filtro: (g) => g.cat === 'Creatinas' },
  preentreno: { archivo: 'productos/pre-entreno/index.html', filtro: (g) => g.cat === 'Preentrenos' },
  mujer: { archivo: 'productos/suplementos-mujer/index.html', filtro: (g) => ES_MUJER.test(g.nombre) }
};

async function getDoc(nombre) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(BASE + nombre, { signal: ctrl.signal });
    if (r.status === 404) throw new Error('AMB Control todavía no publica ' + nombre);
    if (r.status === 403) throw new Error('Firebase no permite leer ' + nombre + ': revisa las reglas');
    if (!r.ok) throw new Error('Firebase respondió ' + r.status);
    return (await r.json()).fields || {};
  } finally { clearTimeout(t); }
}
const campo = (f, k) => { const v = f[k]; return !v ? '' : v.stringValue != null ? v.stringValue : v.integerValue != null ? v.integerValue : ''; };

// Fotos subidas a GitHub en static/img/productos/<código>.webp → índice para la página (dist/static/img/productos/index.json)
function fotosLocales() {
  const dir = path.join(ROOT, 'static', 'img', 'productos');
  const mapa = {};
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      const m = /^([\w-]+)\.(webp|jpe?g|png)$/i.exec(f);
      if (m && !m[1].startsWith('linea-')) mapa[m[1]] = '/static/img/productos/' + f;
    }
  }
  // Links de imagen del Excel de fotos (content/fotos-links.json):
  //   "productos": código → link (foto de ese sabor/tamaño)
  //   "lineas":    "marca|producto" → link (foto general, para los sabores que no tienen la suya)
  // Una foto subida a GitHub gana sobre el link.
  const archivo = path.join(ROOT, 'content', 'fotos-links.json');
  const ok = (u) => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(u);
  // Las líneas también aceptan una foto guardada en el sitio: /static/img/productos/linea-<marca>-<producto>.webp
  const okLocal = (u) => typeof u === 'string' && /^\/static\/img\/productos\/[\w.-]+\.(webp|jpe?g|png)$/i.test(u) && fs.existsSync(path.join(ROOT, u));
  const lineas = {};
  let n = 0;
  if (fs.existsSync(archivo)) {
    try {
      const l = JSON.parse(fs.readFileSync(archivo, 'utf8'));
      const prod = l.productos || (l.lineas ? {} : l); // también acepta el formato anterior (solo códigos)
      for (const [cod, url] of Object.entries(prod)) if (!mapa[cod] && ok(url)) { mapa[cod] = url; n++; }
      for (const [k, url] of Object.entries(l.lineas || {})) if (ok(url) || okLocal(url)) lineas[k.toLowerCase()] = url;
    } catch (e) { console.warn('[cat] aviso: content/fotos-links.json no se pudo leer: ' + e.message); }
  }
  console.log('[cat] fotos por link: ' + n + ' sabores/tamaños y ' + Object.keys(lineas).length + ' líneas');
  LINEAS = lineas;
  const out = path.join(DIST, 'static', 'img', 'productos');
  fs.mkdirSync(out, { recursive: true });
  // Productos elegidos para la página (content/catalogo-curado.json → "Sí" del Excel). Vacío = se muestra todo.
  const curado = path.join(ROOT, 'content', 'catalogo-curado.json');
  MOSTRAR = [];
  if (fs.existsSync(curado)) {
    try {
      const c = JSON.parse(fs.readFileSync(curado, 'utf8'));
      MOSTRAR = (Array.isArray(c) ? c : c.mostrar || []).filter((k) => typeof k === 'string' && k.includes('|')).map((k) => k.toLowerCase());
    } catch (e) { console.warn('[cat] aviso: content/catalogo-curado.json no se pudo leer: ' + e.message); }
  }
  console.log('[cat] productos elegidos para la página: ' + (MOSTRAR.length || 'todos'));
  // Combos de una marca (content/combos.json)
  COMBOS = [];
  const cf = path.join(ROOT, 'content', 'combos.json');
  if (fs.existsSync(cf)) {
    try {
      const j = JSON.parse(fs.readFileSync(cf, 'utf8'));
      COMBOS = (Array.isArray(j) ? j : j.combos || []).filter((k) => k && k.nombre && Number(k.precio) > 0);
    } catch (e) { console.warn('[cat] aviso: content/combos.json no se pudo leer: ' + e.message); }
  }
  console.log('[cat] combos: ' + COMBOS.length);
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ productos: mapa, lineas: LINEAS, mostrar: MOSTRAR, combos: COMBOS }));
  console.log('[cat] fotos de productos en GitHub: ' + Object.keys(mapa).length);
  return mapa;
}

// Lee la lista del proveedor (publico/proveedor + partes) y la deja con el formato de limpiar()
let FOTOS = {};
let COMBOS = [];
let LINEAS = {};
let MOSTRAR = [];
async function leer() {
  if (process.env.CAT_DATA) return JSON.parse(fs.readFileSync(path.resolve(process.env.CAT_DATA), 'utf8'));
  if (typeof fetch !== 'function') throw new Error('esta versión de Node no tiene fetch');
  const idx = await getDoc('proveedor');
  const partes = Number(campo(idx, 'partes')) || 0;
  if (!partes || partes > 20) throw new Error('el índice del catálogo no trae partes');
  let filas = [];
  for (let i = 1; i <= partes; i++) filas = filas.concat(JSON.parse(campo(await getDoc('proveedor_' + i), 'json') || '[]'));
  return {
    actualizado: campo(idx, 'actualizado'),
    // Sin las categorías ocultas (Outlet: producto dañado o con detalle). Misma lista que CATS_OCULTAS en static/js/catalogo.js.
    productos: filas.filter((f) => !/quemad|abiert|s\/cad|sell?o int\b|bolsa (poco )?rota/i.test(String(f[6] || '')) && (MOSTRAR_OUTLET || !/^outlet$/i.test(String(f[3] || '').trim()))).map((f) => ({ sku: 'p:' + f[0], marca: f[1], nombre: f[2], cat: catDe(f), precio: f[4], pres: f[5], sabor: f[6], nota: f[7], antes: f[9], foto: FOTOS[f[0]] || f[8] || '', estado: 'Bajo pedido' }))
  };
}

// <lastmod> del catálogo en dist/sitemap.xml = cuándo AMB Control actualizó la lista (campo "actualizado").
// Si la fecha no es válida se deja la del sitemap.xml del repositorio.
function fechaSitemap(actualizado) {
  const d = new Date(actualizado);
  if (!actualizado || isNaN(d) || d > Date.now() + 864e5) return;
  const sm = path.join(DIST, 'sitemap.xml');
  if (!fs.existsSync(sm)) return;
  const xml = fs.readFileSync(sm, 'utf8');
  const re = new RegExp('(<loc>' + PAGE_URL.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '</loc>\\s*<lastmod>)[^<]*(</lastmod>)');
  if (!re.test(xml)) { warn('el sitemap no tiene <lastmod> para el catálogo; no se actualiza la fecha.'); return; }
  fs.writeFileSync(sm, xml.replace(re, (m, a, b) => a + d.toISOString().replace(/\.\d{3}Z$/, '+00:00') + b));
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
      nota: txt(p.nota, 120),
      antesFila: num(p.antes),
      estado: Object.prototype.hasOwnProperty.call(ORDEN_ESTADO, estado) ? estado : 'Bajo pedido',
      foto: /^\/static\/img\/productos\//.test(foto) ? foto : /^https:\/\//i.test(foto) ? foto.replace(/^(https:\/\/amb-control\.netlify\.app)(\/fotos\/[^?#]+)/i, (m, a, b) => a + b.toLowerCase()) : ''
    });
  }
  return out;
}

function agrupar(prods) {
  // Sin foto propia: la del mismo sabor, luego la del mismo tamaño, luego la general de la línea
  const porSabor = {}, porPres = {}, porLinea = {};
  const lin = (p) => (p.marca + '|' + p.nombre).toLowerCase();
  for (const p of prods) if (p.foto) {
    const k = lin(p);
    if (p.sabor && !porSabor[k + '|' + p.sabor.toLowerCase()]) porSabor[k + '|' + p.sabor.toLowerCase()] = p.foto;
    if (p.pres && !porPres[k + '|' + p.pres.toLowerCase()]) porPres[k + '|' + p.pres.toLowerCase()] = p.foto;
    if (!porLinea[k]) porLinea[k] = p.foto;
  }
  for (const p of prods) if (!p.foto) {
    const k = lin(p);
    p.foto = (p.sabor && porSabor[k + '|' + p.sabor.toLowerCase()]) || (p.pres && porPres[k + '|' + p.pres.toLowerCase()]) || LINEAS[k] || porLinea[k] || '';
  }
  const grupos = new Map();
  for (const p of prods) {
    // una tarjeta por producto (igual que en la página): tamaños y sabores van dentro
    const k = (p.marca + '|' + p.nombre).toLowerCase();
    if (!grupos.has(k)) grupos.set(k, { cat: p.cat, marca: p.marca, nombre: p.nombre, pres: p.pres, vars: [] });
    grupos.get(k).vars.push(p);
  }
  return [...grupos.values()].map((g) => {
    g.vars.sort((a, b) => (ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]) || ((a.precio || 1e9) - (b.precio || 1e9)));
    const tam = [...new Set(g.vars.map((v) => v.pres).filter(Boolean))];
    g.pres = tam.length === 1 ? tam[0] : tam.length > 1 ? tam.length + ' tamaños' : '';
    g.mejor = g.vars[0];
    // El "Desde" no toma piezas con detalle (bolsa rota, golpe, por caducar): esas van al Outlet
    const DEF = /golpe|rot[ao]s?\b|sin sello|abiert|\bcad\.?\s*\d/i;
    const sanos = g.vars.filter((v) => !DEF.test(v.sabor || ''));
    const precios = (sanos.length ? sanos : g.vars).map((v) => v.precio).filter(Boolean);
    g.desde = precios.length ? Math.min(...precios) : 0;
    g.varios = new Set(precios).size > 1;
    return g;
  }).sort((a, b) => {
    const ca = ORDEN_CAT.indexOf(a.cat) < 0 ? 99 : ORDEN_CAT.indexOf(a.cat);
    const cb = ORDEN_CAT.indexOf(b.cat) < 0 ? 99 : ORDEN_CAT.indexOf(b.cat);
    const fa = a.vars.some((v) => v.foto) ? 0 : 1, fb = b.vars.some((v) => v.foto) ? 0 : 1;
    return (ORDEN_ESTADO[a.mejor.estado] - ORDEN_ESTADO[b.mejor.estado]) || (fa - fb) || (ca - cb) || a.marca.localeCompare(b.marca, 'es');
  });
}

function tarjeta(g) {
  const e = g.mejor.estado;
  const sabores = g.vars.map((v) => v.sabor).filter(Boolean);
  const meta = [g.pres, sabores.length === 1 ? sabores[0] : sabores.length > 1 ? sabores.length + ' sabores' : ''].filter(Boolean).join(' · ');
  const alt = [g.marca, g.nombre, g.pres].filter(Boolean).join(' ');
  const foto = g.vars.map((v) => v.foto).filter(Boolean)[0] || '';
  const href = '/catalogo/?p=' + encodeURIComponent(String(g.mejor.sku || '').replace(/^p:/, ''));
  return `          <article class="cat-card">
            <a class="cat-abrir" href="${esc(href)}" tabindex="-1" aria-hidden="true">${foto ? `<div class="cat-foto"><img src="${esc(foto)}" alt="${esc(alt)}" loading="lazy" decoding="async" width="400" height="400"></div>` : `<div class="cat-foto sin-foto" role="img" aria-label="${esc(alt)}"><div class="cat-etiqueta"><span class="cat-et-marca">${esc(g.marca || 'AMB')}</span></div></div>`}</a>
            <div class="cat-body">
              <div class="cat-top"><span class="k">${esc(g.marca || g.cat)}</span>${e === 'Bajo pedido' ? '' : `<span class="cat-badge ${BADGE[e]}">${esc(e)}</span>`}</div>
              <h3><a class="cat-nombre" href="${esc(href)}">${esc(g.nombre)}</a></h3>
              <p class="cat-pres">${esc(meta) || '&nbsp;'}</p>
              <div class="cat-pie"><span class="cat-precio${g.desde ? '' : ' sin-precio'}">${g.desde ? (g.varios ? 'Desde ' : '') + money(g.desde) : 'Precio por WhatsApp'}</span></div>
            </div>
          </article>`;
}

// "/static/img/..." → "https://ambsuplementos.com/static/img/..."; los links https se quedan igual.
function absoluta(u) {
  if (!u) return "";
  if (/^https:\/\//i.test(u)) return u;
  if (u.charAt(0) === "/") return "https://ambsuplementos.com" + u;
  return "";
}

function schema(grupos) {
  const items = [];
  grupos.forEach((g) => {
    const precios = g.vars.map((v) => v.precio).filter(Boolean);
    if (!precios.length) return;
    // Google exige "image" en cada Product: los productos sin foto no se publican como datos
    // estructurados (siguen visibles en la página; solo no entran a los resultados enriquecidos).
    const foto = absoluta(g.vars.map((v) => v.foto).filter(Boolean)[0]);
    if (!foto) return;
    const lo = Math.min(...precios), hi = Math.max(...precios);
    const prod = {
      '@type': 'Product',
      name: [g.marca, g.nombre, g.pres].filter(Boolean).join(' '),
      category: g.cat,
      offers: lo === hi
        ? { '@type': 'Offer', price: String(lo), priceCurrency: 'MXN', availability: DISPONIBILIDAD[g.mejor.estado], url: PAGE_URL, seller: { '@id': 'https://ambsuplementos.com/#negocio' } }
        : { '@type': 'AggregateOffer', lowPrice: String(lo), highPrice: String(hi), offerCount: g.vars.length, priceCurrency: 'MXN', availability: DISPONIBILIDAD[g.mejor.estado], url: PAGE_URL }
    };
    if (g.marca) prod.brand = { '@type': 'Brand', name: g.marca };
    prod.image = foto;
    items.push({ '@type': 'ListItem', position: items.length + 1, item: prod });
  });
  return { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Catálogo AMB Mind and Body', itemListElement: items };
}


// Carrusel de combos en la página de inicio (dist/index.html, entre <!-- COMBOS-HOME:START --> y <!-- COMBOS-HOME:END -->).
// Usa el arte "promo" (vertical) o "imagen" de content/combos.json; sin arte no sale en el carrusel.
const FLECHA_IZQ = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const FLECHA_DER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
const pesos = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
const rutaArte = (r) => (typeof r === 'string' && /^\/static\/img\/combos\/[\w-]+\.(webp|jpg|png)$/.test(r) ? r : '');
// "Por separado" con los precios de hoy: el sabor más barato de cada producto (igual que en static/js/catalogo.js)
function listaCombo(k, prods) {
  let suma = 0;
  for (const c of k.productos || []) {
    const base = prods.find((p) => p.sku === 'p:' + c);
    if (!base) return 0;
    const tope = (k.topes && Number(k.topes[c])) || Infinity;
    const precios = prods.filter((p) => p.marca === base.marca && p.nombre === base.nombre && p.pres === base.pres && p.precio && p.precio <= tope && !/^outlet$/i.test(p.cat)).map((p) => p.precio);
    suma += precios.length ? Math.min(...precios) : base.precio;
  }
  return suma;
}
// Igual que otroSabor y cuidarPrecio en static/js/catalogo.js: si un producto subió o se acabó su oferta, el combo sube lo mismo;
// regresa false (no sale en el inicio) si falta un producto o ya casi no hay ahorro.
function cuidarPrecio(k, prods) {
  if (!k.base) return true;
  let extra = 0, lista = 0;
  for (const c of k.productos || []) {
    const cod = prods.find((p) => p.sku === 'p:' + c);
    const l = cod ? cod.marca + '|' + cod.nombre + '|' + cod.pres : String((k.lineas || {})[c] || '');
    const todos = prods.filter((p) => p.precio && !/^outlet$/i.test(p.cat) && (p.marca + '|' + p.nombre + '|' + p.pres).toLowerCase() === l.toLowerCase());
    if (!todos.length) return false;
    const tope = (k.topes && Number(k.topes[c])) || Infinity;
    let ops = todos.filter((p) => p.precio <= tope);
    if (!ops.length) ops = [cod || todos[0]];
    let sube = k.base[c] ? Math.max(0, Math.max(...ops.map((p) => p.precio)) - Number(k.base[c])) : 0;
    if (k.sinOferta && k.sinOferta[c] && ops.some((p) => !/oferta|rebajad/i.test(p.nota || ''))) sube = Math.max(sube, Number(k.sinOferta[c]) || 0);
    extra += sube;
    lista += Math.min(...ops.map((p) => p.precio));
  }
  k.lista = lista;
  if (extra > 0) k.precio = Math.ceil((k.precio + extra + 1) / 10) * 10 - 1;
  return k.precio <= k.lista * 0.96;
}
function combosInicio() {
  const file = path.join(DIST, 'index.html');
  if (!fs.existsSync(file)) return;
  let html = fs.readFileSync(file, 'utf8');
  const re = /(<!-- COMBOS-HOME:START[^>]*-->)[\s\S]*?(<!-- COMBOS-HOME:END -->)/;
  if (!re.test(html)) return;
  const lista = COMBOS.filter((k) => k.destacado && !k.pausa && (rutaArte(k.promo) || rutaArte(k.imagen)));
  let bloque = '';
  if (lista.length) {
    const item = (k, copia) => {
      const arte = rutaArte(k.promo) || rutaArte(k.imagen);
      const vertical = !!rutaArte(k.promo);
      const ahorro = Number(k.lista) > Number(k.precio) ? Number(k.lista) - Number(k.precio) : 0;
      const href = '/catalogo/?combo=' + encodeURIComponent(k.id || '');
      return '<li class="cmb-item"' + (copia ? ' aria-hidden="true"' : '') + '><a class="cmb-card" href="' + href + '"' + (copia ? ' tabindex="-1"' : '') + ' data-combo="' + esc(k.id) + '">' +
        '<img src="' + arte + '" alt="' + (copia ? '' : esc(k.nombre + ': ' + (k.incluye || ''))) + '" width="' + (vertical ? 450 : 600) + '" height="600" loading="lazy" decoding="async"' + (vertical ? '' : ' class="cuadrada"') + '>' +
        '<span class="cmb-info"><span class="cmb-nombre">' + esc(k.nombre) + '</span>' +
        '<span class="cmb-precio">' + pesos(k.precio) + (ahorro ? ' <s>' + pesos(k.lista) + '</s>' : '') + '</span>' +
        (ahorro ? '<span class="cmb-ahorro">Ahorras ' + pesos(ahorro) + '</span>' : '') +
        '<span class="cmb-ver">Ver qué incluye</span></span></a></li>';
    };
    bloque = '\n      <section id="combos" class="cmb">\n' +
      '        <div class="cmb-head"><div><h2>Combos de la semana</h2><p class="sub">Productos que se complementan, más baratos que por separado. Tú eliges los sabores.</p></div>' +
      '<div class="cmb-acc"><button class="cmb-flecha" type="button" data-dir="-1" aria-label="Combos anteriores" hidden>' + FLECHA_IZQ + '</button>' +
      '<button class="cmb-flecha" type="button" data-dir="1" aria-label="Más combos" hidden>' + FLECHA_DER + '</button>' +
      '<a class="btn ghost" href="/catalogo/?cat=Combos">Ver todos los combos</a></div></div>\n' +
      '        <div class="cmb-carril" tabindex="-1"><ul class="cmb-pista">' +
      lista.map((k) => item(k, false)).join('') +
      '</ul></div>\n      </section>\n      ';
  }
  fs.writeFileSync(file, html.replace(re, (m, a, b) => a + bloque + b));
  console.log('[cat] combos en inicio: ' + lista.length);
}

// Nombres para el comprobante (/pedido/): el link del pedido solo lleva códigos, cantidades y precios.
// Incluye los productos elegidos para la página y los de los combos.
function nombresPedido(prods) {
  const sel = new Set(MOSTRAR);
  const codCombos = new Set();
  COMBOS.forEach((k) => (k.productos || []).forEach((c) => codCombos.add(String(c))));
  const productos = {};
  for (const p of prods) {
    const code = String(p.sku).replace(/^p:/, '');
    const linea = (p.marca + '|' + p.nombre).toLowerCase();
    if (sel.size && !sel.has(linea) && !codCombos.has(code)) continue;
    productos[code] = [p.marca, p.nombre, p.pres].filter(Boolean).join(' ') + (p.sabor ? ' (' + p.sabor + ')' : '');
  }
  const combos = {};
  COMBOS.forEach((k) => { if (k.id) combos[k.id] = { n: k.nombre, p: (k.productos || []).map(String) }; });
  const dir = path.join(DIST, 'pedido');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'nombres.json'), JSON.stringify({ productos, combos }));
  console.log('[cat] nombres para comprobantes: ' + Object.keys(productos).length);
}

function elegirDestacados(grupos, filtro) {
  const top = (m) => { const i = MARCAS_TOP.indexOf(m); return i < 0 ? 99 : i; };
  const cat = (c) => { const i = ORDEN_CAT_DEST.indexOf(c); return i < 0 ? 99 : i; };
  const lista = grupos
    .filter((g) => g.cat !== 'Outlet' && g.desde && g.vars.some((v) => v.foto) && filtro(g))
    .sort((a, b) => (top(a.marca) - top(b.marca)) || (cat(a.cat) - cat(b.cat)));
  const porMarca = new Map();
  for (const g of lista) { if (!porMarca.has(g.marca)) porMarca.set(g.marca, []); porMarca.get(g.marca).push(g); }
  const usadas = {};
  const elegidos = [];
  while (elegidos.length < MAX_DEST && [...porMarca.values()].some((l) => l.length)) {
    for (const l of porMarca.values()) {
      if (!l.length || elegidos.length >= MAX_DEST) continue;
      let k = 0;
      l.forEach((g, i) => { if ((usadas[g.cat] || 0) < (usadas[l[k].cat] || 0)) k = i; });
      const g = l.splice(k, 1)[0];
      usadas[g.cat] = (usadas[g.cat] || 0) + 1;
      elegidos.push(g);
    }
  }
  return elegidos;
}

// Ofertas: igual que la pestaña Ofertas del catálogo (unirOfertas en static/js/catalogo.js). Por sabor y tamaño queda
// el renglón más barato; es oferta si su nota dice "oferta"/"rebajado", y el precio normal es el renglón más caro o la columna 10.
const RE_OFERTA = /oferta|rebajad/i;
const CON_DETALLE = /golpe|rot[ao]s?\b|sin sello|abiert|\bcad\.?\s*\d/i;
function ofertaDe(g) {
  const porSabor = {};
  for (const v of g.vars) {
    if (!v.precio || CON_DETALLE.test(v.sabor || '')) continue;
    const k = (v.pres + '|' + v.sabor).toLowerCase();
    const o = porSabor[k] || (porSabor[k] = { v, caro: v.precio });
    if (v.precio > o.caro) o.caro = v.precio;
    if (v.precio < o.v.precio) o.v = v;
  }
  let mejor = null;
  for (const o of Object.values(porSabor)) {
    if (!RE_OFERTA.test(o.v.nota || '')) continue;
    const antes = Math.max(o.caro, o.v.antesFila || 0);
    const ahorro = antes > o.v.precio ? antes - o.v.precio : 0;
    if (ahorro && (!mejor || ahorro > mejor.ahorro)) mejor = { v: o.v, antes: ahorro ? antes : 0, ahorro };
  }
  return mejor;
}
function elegirOfertas(grupos, filtro) {
  const top = (m) => { const i = MARCAS_TOP.indexOf(m); return i < 0 ? 99 : i; };
  return grupos
    .filter((g) => g.cat !== 'Outlet' && g.vars.some((v) => v.foto) && filtro(g))
    .map((g) => Object.assign({}, g, { oferta: ofertaDe(g) }))
    .filter((g) => g.oferta)
    .sort((a, b) => (b.oferta.ahorro - a.oferta.ahorro) || (top(a.marca) - top(b.marca)))
    .slice(0, MAX_OFERTAS);
}
function tarjetaOferta(g, origen) {
  const o = g.oferta, v = o.v;
  const foto = v.foto || g.vars.map((x) => x.foto).filter(Boolean)[0];
  const meta = [v.pres, v.sabor].filter(Boolean).join(' · ');
  const alt = [g.marca, g.nombre, v.pres].filter(Boolean).join(' ');
  const href = '/catalogo/?p=' + encodeURIComponent(String(v.sku || '').replace(/^p:/, ''));
  return '          <li><a class="dest-card" href="' + esc(href) + '" data-catalogo="oferta_' + origen + '" data-linea="' + esc((g.marca + '|' + g.nombre).toLowerCase()) + '" data-oferta>' +
    '<span class="dest-foto"><img src="' + esc(foto) + '" alt="' + esc(alt) + '" width="400" height="400" loading="lazy" decoding="async">' +
    (o.ahorro ? '<span class="dest-ahorro">Ahorras ' + money(o.ahorro) + '</span>' : '<span class="dest-ahorro">Oferta</span>') + '</span>' +
    '<span class="dest-marca">' + esc(g.marca) + '</span>' +
    '<span class="dest-nombre">' + esc(g.nombre) + '</span>' +
    '<span class="dest-pres">' + (esc(meta) || '&nbsp;') + '</span>' +
    '<span class="dest-pie"><span class="dest-precio">' + money(v.precio) + (o.antes ? ' <s>' + money(o.antes) + '</s>' : '') + '</span><span class="dest-ver">Ver</span></span>' +
    '</a></li>';
}

function tarjetaDestacado(g, origen) {
  const foto = g.vars.map((v) => v.foto).filter(Boolean)[0];
  const sabores = new Set(g.vars.map((v) => v.sabor).filter(Boolean)).size;
  const meta = [g.pres, sabores > 1 ? sabores + ' sabores' : ''].filter(Boolean).join(' · ');
  const alt = [g.marca, g.nombre, g.pres].filter(Boolean).join(' ');
  const href = '/catalogo/?p=' + encodeURIComponent(String(g.mejor.sku || '').replace(/^p:/, ''));
  return '          <li><a class="dest-card" href="' + esc(href) + '" data-catalogo="destacado_' + origen + '" data-linea="' + esc((g.marca + '|' + g.nombre).toLowerCase()) + '">' +
    '<span class="dest-foto"><img src="' + esc(foto) + '" alt="' + esc(alt) + '" width="400" height="400" loading="lazy" decoding="async"></span>' +
    '<span class="dest-marca">' + esc(g.marca) + '</span>' +
    '<span class="dest-nombre">' + esc(g.nombre) + '</span>' +
    '<span class="dest-pres">' + (esc(meta) || '&nbsp;') + '</span>' +
    '<span class="dest-pie"><span class="dest-precio">' + (g.varios ? 'Desde ' : '') + money(g.desde) + '</span><span class="dest-ver">Ver</span></span>' +
    '</a></li>';
}

// Llena la lista de cada sección DEST y le quita el "hidden". Si no hay productos, la sección se queda oculta.
function destacados(grupos) {
  for (const [origen, pag] of Object.entries(DEST_PAGINAS)) {
    const file = path.join(DIST, pag.archivo);
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, 'utf8');
    const re = new RegExp('(<!-- DEST:START ' + origen + '\\b[^>]*-->)([\\s\\S]*?)(<!-- DEST:END -->)');
    const m = re.exec(html);
    if (!m) { warn(pag.archivo + ' no tiene los marcadores DEST de "' + origen + '".'); continue; }
    const lista = pag.ofertas ? elegirOfertas(grupos, pag.filtro) : elegirDestacados(grupos, pag.filtro);
    const tarjeta = pag.ofertas ? tarjetaOferta : tarjetaDestacado;
    if (!lista.length) { warn('sin ' + (pag.ofertas ? 'ofertas' : 'destacados') + ' para ' + origen + '; la sección se queda oculta.'); continue; }
    const bloque = m[2]
      .replace(/(<ul class="dest-lista"[^>]*>)[\s\S]*?(<\/ul>)/, (x, a, b) => a + '\n' + lista.map((g) => tarjeta(g, origen)).join('\n') + '\n        ' + b)
      .replace(/(<section[^>]*?) hidden>/, '$1>');
    fs.writeFileSync(file, html.replace(re, (x, a, b, c) => a + bloque + c));
    console.log('[cat] ' + (pag.ofertas ? 'ofertas' : 'destacados') + ' en ' + origen + ': ' + lista.map((g) => g.marca + ' ' + g.nombre).join(', '));
  }
}

function reemplazar(html, re, valor) {
  if (!re.test(html)) throw new Error('faltan los marcadores ' + re.source.slice(0, 20));
  return html.replace(re, (m, a, b) => a + valor + b);
}

(async () => {
  const page = path.join(DIST, 'catalogo', 'index.html');
  if (!fs.existsSync(page)) { warn('no existe dist/catalogo/index.html; se omite.'); return; }
  try { FOTOS = fotosLocales(); } catch (e) { warn('no se pudieron leer las fotos de productos: ' + e.message); }
  const armarCombos = () => { try { combosInicio(); } catch (e) { warn('no se pudo armar el carrusel de combos: ' + e.message); } };
  let combosListos = false;
  let grupos;
  try {
    const raw = await leer();
    if (raw && Array.isArray(raw.productos)) raw.productos.forEach((p) => { const c = String(p.sku || '').replace(/^p:/, ''); if (FOTOS[c]) p.foto = FOTOS[c]; });
    fechaSitemap(raw && raw.actualizado);
    const hoy = limpiar(raw);
    COMBOS.forEach((k) => { const s = listaCombo(k, hoy); if (s) k.lista = s; k.pausa = !cuidarPrecio(k, hoy); if (k.pausa) warn('combo escondido (falta un producto o ya no hay ahorro): ' + k.nombre); });
    armarCombos(); combosListos = true;
    try { nombresPedido(limpiar(raw)); } catch (e) { warn('no se pudieron armar los nombres del comprobante: ' + e.message); }
    const sel = new Set(MOSTRAR);
    const elegidos = agrupar(limpiar(raw)).filter((g) => !sel.size || sel.has((g.marca + '|' + g.nombre).toLowerCase()));
    try { destacados(elegidos); } catch (e) { warn('no se pudieron armar los destacados: ' + e.message); }
    grupos = elegidos.slice(0, MAX_PRECARGA);
    if (!grupos.length) throw new Error('el catálogo publicado está vacío');
  } catch (e) {
    if (!combosListos) armarCombos(); // sin precios de hoy: usa los de content/combos.json
    warn(e.message + '. La página del catálogo se publica sin productos precargados (se cargan en vivo).');
    return;
  }
  let html = fs.readFileSync(page, 'utf8');
  html = reemplazar(html, /(<!-- CAT:START[^>]*-->)[\s\S]*?(<!-- CAT:END -->)/, '\n' + grupos.map(tarjeta).join('\n') + '\n          ');
  html = reemplazar(html, /(<!-- CAT:SCHEMA[^>]*-->)[\s\S]*?(<!-- CAT:SCHEMA:END -->)/,
    '\n  <script type="application/ld+json" id="cat-schema">\n' + JSON.stringify(schema(grupos)).replace(/</g, '\\u003c') + '\n  </script>\n  ');
  html = html.replace('aria-busy="true"', 'aria-busy="false"');
  fs.writeFileSync(page, html);
  console.log('[cat] listo: ' + grupos.length + ' productos precargados en /catalogo/.');
})().catch((e) => { warn(e.stack || e.message); });
