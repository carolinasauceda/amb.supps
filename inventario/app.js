/*
 * Panel de inventario y ventas de AMB Mind and Body.
 * Habla directo con Supabase desde el navegador. La llave de abajo es la
 * PÚBLICA (publishable): la seguridad la dan las reglas de acceso (RLS) y las
 * funciones de supabase/01_esquema.sql. Nunca pongas aquí la llave secreta.
 */
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const SUPABASE_URL = 'https://zjmbskuysdpnhthcgerl.supabase.co';
const SUPABASE_KEY = 'sb_publishable_SNrV-Yl1IVLKoKAsDYr2QA_18n7jRKU';

// Se lee antes de crear el cliente: los enlaces de invitación o de cambio de
// contraseña llegan con datos en el "#" de la dirección.
const linkInicial = new URLSearchParams(location.hash.slice(1));
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

const app = document.getElementById('app');
const nav = document.getElementById('nav');
const usuarioEl = document.getElementById('usuario');

// Estado compartido por todas las vistas
const S = { perfil: null, productos: [], ubicaciones: [], exist: new Map(), costos: new Map() };

// ---------------------------------------------------------------- utilidades
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtMoney = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const money = (n) => fmtMoney.format(Number(n) || 0);
const fecha = (d) => new Date(d).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const normTel = (t) => String(t || '').replace(/\D/g, '').slice(-10);
const esDueno = () => S.perfil?.rol === 'dueno';
const errorMsg = (e) => e?.message || String(e);

async function q(consulta) {
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}

function aviso(msg, tipo = 'ok') {
  const el = document.getElementById('aviso');
  el.textContent = msg;
  el.className = 'aviso ' + tipo;
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => { el.className = 'aviso'; }, tipo === 'error' ? 7000 : 3500);
}

// Deshabilita el botón mientras corre la operación y muestra el resultado.
async function enviando(boton, fn) {
  boton.disabled = true;
  try { await fn(); }
  catch (e) { aviso(errorMsg(e), 'error'); }
  finally { boton.disabled = false; }
}

const CATEGORIAS = { proteina: 'Proteína', creatina: 'Creatina', 'pre-entreno': 'Pre-entreno', mujer: 'Línea mujer', otro: 'Otros' };
const CANALES = { whatsapp: 'WhatsApp', punto_venta: 'Punto de venta', instagram: 'Instagram', otro: 'Otro' };
const PAGOS = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', otro: 'Otro' };
const TIPOS_MOV = { entrada: 'Entrada', venta: 'Venta', traslado: 'Traslado', ajuste: 'Ajuste', cancelacion: 'Cancelación' };
const opciones = (obj, sel) => Object.entries(obj).map(([v, t]) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`).join('');

// ---------------------------------------------------------------- datos base
async function cargarBase() {
  const [productos, ubicaciones, exist, costos] = await Promise.all([
    q(sb.from('productos').select('*').order('marca').order('nombre').order('sabor')),
    q(sb.from('ubicaciones').select('*').order('id')),
    q(sb.from('existencias').select('*')),
    esDueno() ? q(sb.from('costos_producto').select('*')) : Promise.resolve([])
  ]);
  S.productos = productos;
  S.ubicaciones = ubicaciones;
  S.exist = new Map(exist.map((e) => [e.producto_id + ':' + e.ubicacion_id, e.cantidad]));
  S.costos = new Map(costos.map((c) => [c.producto_id, Number(c.costo)]));
}

const hay = (p, u) => S.exist.get(p + ':' + u) || 0;
const totalProducto = (p) => S.ubicaciones.reduce((s, u) => s + hay(p, u.id), 0);
const prod = (id) => S.productos.find((p) => p.id === Number(id));
const etiqueta = (p) => p ? [p.marca + ' ' + p.nombre, p.sabor, p.presentacion].filter(Boolean).join(' · ') : '(producto borrado)';
const activos = () => S.productos.filter((p) => p.activo);
const ubicActivas = () => S.ubicaciones.filter((u) => u.activo);
const ubicNombre = (id) => S.ubicaciones.find((u) => u.id === Number(id))?.nombre || '';
const almacen = () => ubicActivas().find((u) => u.tipo === 'almacen');
const puntosVenta = () => ubicActivas().filter((u) => u.tipo === 'punto_venta');
const opcionesUbic = (sel, lista = ubicActivas()) =>
  lista.map((u) => `<option value="${u.id}"${u.id === Number(sel) ? ' selected' : ''}>${esc(u.nombre)}</option>`).join('');

// ---------------------------------------------------------------- fotos
const BUCKET = 'productos';

// Miniatura del producto (o un cuadro vacío si no tiene foto).
const foto = (p, clase = 'foto') => p?.imagen_url
  ? `<img class="${clase}" src="${esc(p.imagen_url)}" alt="${esc(etiqueta(p))}" loading="lazy" data-grande>`
  : `<span class="${clase} sin-foto" aria-hidden="true"></span>`;

// Celda de tabla con miniatura + nombre (y un texto chico opcional debajo).
const celdaProducto = (p, extra) =>
  `<div class="prod-celda">${foto(p)}<span>${esc(etiqueta(p))}${extra ? `<br><small>${esc(extra)}</small>` : ''}</span></div>`;

// Reduce la foto (máx. 900 px) y la convierte a WebP (o JPEG si el navegador no puede).
async function comprimirImagen(archivo, max = 900) {
  const bmp = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
  const escala = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(bmp.width * escala);
  lienzo.height = Math.round(bmp.height * escala);
  lienzo.getContext('2d').drawImage(bmp, 0, 0, lienzo.width, lienzo.height);
  bmp.close();
  const aBlob = (tipo, calidad) => new Promise((r) => lienzo.toBlob(r, tipo, calidad));
  const webp = await aBlob('image/webp', 0.82);
  return webp?.type === 'image/webp' ? webp : aBlob('image/jpeg', 0.85);
}

// Ruta dentro de la carpeta a partir del enlace público guardado.
const rutaFoto = (url) => {
  const marca = '/object/public/' + BUCKET + '/';
  const i = (url || '').indexOf(marca);
  return i >= 0 ? decodeURIComponent(url.slice(i + marca.length)) : null;
};

async function subirFoto(productoId, archivo) {
  const blob = await comprimirImagen(archivo);
  const ruta = `${productoId}/${Date.now()}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`;
  const { error } = await sb.storage.from(BUCKET).upload(ruta, blob, { contentType: blob.type, cacheControl: '31536000' });
  if (error) throw new Error('No se pudo subir la foto: ' + error.message);
  return sb.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl;
}

async function borrarFoto(url) {
  const ruta = rutaFoto(url);
  if (ruta) await sb.storage.from(BUCKET).remove([ruta]); // si falla, solo queda un archivo sin usar
}

// Tocar cualquier miniatura la muestra en grande.
document.addEventListener('click', (e) => {
  const img = e.target.closest('img[data-grande]');
  if (!img) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'visor';
  dlg.innerHTML = `<img src="${esc(img.src)}" alt="${esc(img.alt)}"><p>${esc(img.alt)}</p>
    <form method="dialog"><button class="btn ghost chico">Cerrar</button></form>`;
  dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.appendChild(dlg);
  dlg.showModal();
});

// Lista de productos agrupada por categoría. Con "restringir", los que no
// tienen existencia en la ubicación aparecen deshabilitados.
function opcionesProductos(ubicId, sel, restringir) {
  let html = '<option value="">Elige un producto…</option>';
  for (const [cat, nombre] of Object.entries(CATEGORIAS)) {
    const lista = activos().filter((p) => p.categoria === cat);
    if (!lista.length) continue;
    html += `<optgroup label="${esc(nombre)}">`;
    for (const p of lista) {
      const n = ubicId ? hay(p.id, ubicId) : totalProducto(p.id);
      const elegido = p.id === Number(sel);
      const off = restringir && n <= 0 && !elegido;
      html += `<option value="${p.id}"${elegido ? ' selected' : ''}${off ? ' disabled' : ''}>${esc(etiqueta(p))} (hay ${n})</option>`;
    }
    html += '</optgroup>';
  }
  return html;
}

// Editor de partidas (producto + cantidad [+ precio]) que usan venta y traslado.
function editorPartidas(cont, { ubicacion, conPrecio = false, restringir = true, alCambiar = () => {} }) {
  cont.innerHTML = '<div class="partidas"></div><button type="button" class="btn ghost chico">+ Agregar producto</button>';
  const lista = cont.querySelector('.partidas');

  function fila() {
    const div = document.createElement('div');
    div.className = 'partida' + (conPrecio ? ' con-precio' : '');
    div.innerHTML = `
      <span class="p-foto">${foto(null)}</span>
      <select class="p-prod" aria-label="Producto">${opcionesProductos(ubicacion(), null, restringir)}</select>
      <label>Cant.<input class="p-cant" type="number" min="1" step="1" value="1" required></label>
      ${conPrecio ? '<label>Precio<input class="p-precio" type="number" min="0" step="0.01" required></label>' : ''}
      <button type="button" class="quitar" aria-label="Quitar producto">✕</button>`;
    div.querySelector('.p-prod').addEventListener('change', (e) => {
      const p = prod(e.target.value);
      div.querySelector('.p-foto').innerHTML = foto(p);
      if (conPrecio && p) div.querySelector('.p-precio').value = p.precio;
      alCambiar();
    });
    div.querySelectorAll('input').forEach((i) => i.addEventListener('input', alCambiar));
    div.querySelector('.quitar').addEventListener('click', () => {
      div.remove();
      if (!lista.children.length) fila();
      alCambiar();
    });
    lista.appendChild(div);
  }

  cont.querySelector('button').addEventListener('click', fila);
  fila();

  const ed = {
    partidas: () => [...lista.children]
      .map((d) => ({
        producto_id: Number(d.querySelector('.p-prod').value),
        cantidad: Number(d.querySelector('.p-cant').value),
        ...(conPrecio ? { precio_unitario: Number(d.querySelector('.p-precio').value) } : {})
      }))
      .filter((i) => i.producto_id),
    total: () => ed.partidas().reduce((s, i) => s + i.cantidad * (i.precio_unitario || 0), 0),
    refrescar: () => lista.querySelectorAll('.p-prod').forEach((s) => { s.innerHTML = opcionesProductos(ubicacion(), s.value, restringir); })
  };
  return ed;
}

// Busca al cliente por teléfono; si no existe lo da de alta.
async function obtenerCliente(tel, nombre) {
  const existente = await q(sb.from('clientes').select('id,nombre').eq('telefono', tel).maybeSingle());
  if (existente) {
    if (nombre && existente.nombre === tel) await q(sb.from('clientes').update({ nombre }).eq('id', existente.id));
    return existente.id;
  }
  const nuevo = await q(sb.from('clientes').insert({ nombre: nombre || tel, telefono: tel }).select('id').single());
  return nuevo.id;
}

// ===================================================================== VISTAS

// ------------------------------------------------------------------- Inicio
const PERIODOS = { mes: 'Este mes', semana: 'Últimos 7 días', treinta: 'Últimos 30 días', mes_pasado: 'Mes pasado' };
let periodoInicio = 'mes';

const fmtEntero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const moneyCorto = (n) => fmtEntero.format(Math.round(Number(n) || 0));
const moneyEje = (v) => v >= 1000 ? '$' + (v / 1000).toLocaleString('es-MX', { maximumFractionDigits: 1 }) + 'K' : '$' + v;
const nfmt = (n) => Number(n).toLocaleString('es-MX');
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// Rango [ini, fin) del periodo elegido y el periodo anterior con el que se compara.
function rangoPeriodo(clave) {
  const h = new Date();
  const Y = h.getFullYear(), M = h.getMonth(), D = h.getDate();
  const dia = (y, m, d) => new Date(y, m, d);
  const manana = dia(Y, M, D + 1);
  if (clave === 'semana') return { ini: dia(Y, M, D - 6), fin: manana, cIni: dia(Y, M, D - 13), cFin: dia(Y, M, D - 6), vs: 'vs. los 7 días anteriores' };
  if (clave === 'treinta') return { ini: dia(Y, M, D - 29), fin: manana, cIni: dia(Y, M, D - 59), cFin: dia(Y, M, D - 29), vs: 'vs. los 30 días anteriores' };
  if (clave === 'mes_pasado') return { ini: dia(Y, M - 1, 1), fin: dia(Y, M, 1), cIni: dia(Y, M - 2, 1), cFin: dia(Y, M - 1, 1), vs: 'vs. el mes anterior' };
  // Este mes: se compara contra los mismos días del mes anterior (del 1 al día de hoy).
  const cFin = dia(Y, M - 1, D + 1);
  return { ini: dia(Y, M, 1), fin: manana, cIni: dia(Y, M - 1, 1), cFin: cFin > dia(Y, M, 1) ? dia(Y, M, 1) : cFin, vs: 'vs. los mismos días del mes anterior' };
}

function resumenVentas(lista) {
  let total = 0, piezas = 0, utilidad = 0, sinCosto = false;
  for (const v of lista) {
    total += Number(v.total);
    for (const i of v.venta_items) {
      piezas += i.cantidad;
      if (S.costos.has(i.producto_id)) utilidad += i.cantidad * (Number(i.precio_unitario) - S.costos.get(i.producto_id));
      else sinCosto = true;
    }
  }
  return { total, n: lista.length, piezas, utilidad, sinCosto, ticket: lista.length ? total / lista.length : 0 };
}

// Cambio contra el periodo anterior: flecha + porcentaje + texto (nunca solo color).
function cambio(actual, anterior, vs, fmt) {
  if (!anterior) return `<small class="delta">${actual ? 'Sin datos del periodo anterior para comparar' : 'Sin movimiento todavía'}</small>`;
  const pct = (actual - anterior) / Math.abs(anterior) * 100;
  if (Math.abs(pct) < 0.5) return `<small class="delta"><b>= Igual</b> ${esc(vs)} (${fmt(anterior)})</small>`;
  const sube = pct > 0;
  return `<small class="delta ${sube ? 'sube' : 'baja'}"><b><span aria-hidden="true">${sube ? '▲' : '▼'}</span> ${sube ? 'Subió' : 'Bajó'} ${Math.abs(pct).toFixed(0)}%</b> ${esc(vs)} (${fmt(anterior)})</small>`;
}

// Barras horizontales ordenadas de mayor a menor (un solo color).
function ranking(filas, fmt, conFoto = false) {
  if (!filas.length) return '<p class="vacio">Sin ventas en este periodo.</p>';
  const max = Math.max(...filas.map((f) => f.valor)) || 1;
  return `<ul class="ranking${conFoto ? ' con-foto' : ''}">${filas.map((f) => `<li>
      ${conFoto ? foto(f.producto) : ''}
      <span class="r-nombre">${esc(f.nombre)}</span>
      <span class="r-barra" aria-hidden="true"><span style="width:${(f.valor / max * 100).toFixed(1)}%"></span></span>
      <span class="r-valor">${fmt(f.valor)}</span>
    </li>`).join('')}</ul>`;
}

// Paso "limpio" para las líneas guía del eje (1, 2 o 5 × 10^n).
function pasoLimpio(max) {
  if (max <= 0) return 500;
  const crudo = max / 4;
  const e = Math.pow(10, Math.floor(Math.log10(crudo)));
  const f = crudo / e;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e;
}

// Gráfica de columnas: ventas por día. datos = [{ fecha: Date, total, n }]
function graficaDias(cont, datos) {
  cont._datos = datos;
  const W = Math.max(cont.clientWidth, 280), H = 210;
  const izq = 46, der = 6, arriba = 18, abajo = 24;
  const plotW = W - izq - der, plotH = H - arriba - abajo, base = arriba + plotH;
  const max = Math.max(0, ...datos.map((d) => d.total));
  const paso = pasoLimpio(max);
  const tope = Math.max(paso, Math.ceil(max / paso) * paso);
  const y = (v) => base - (v / tope) * plotH;
  const slot = plotW / datos.length;
  const ancho = Math.min(24, Math.max(3, slot * 0.66));
  const cadaEtiqueta = Math.max(1, Math.ceil(36 / slot));
  const iMax = max > 0 ? datos.findIndex((d) => d.total === max) : -1;
  const barra = (x, yTop, w) => {
    const r = Math.min(4, w / 2, base - yTop);
    return `M${x},${base}V${yTop + r}Q${x},${yTop} ${x + r},${yTop}H${x + w - r}Q${x + w},${yTop} ${x + w},${yTop + r}V${base}Z`;
  };

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Ventas por día">`;
  for (let t = 0; t <= tope + 0.001; t += paso) {
    svg += `<line class="g-guia" x1="${izq}" x2="${W - der}" y1="${y(t)}" y2="${y(t)}"/>
      <text class="g-eje" x="${izq - 8}" y="${y(t) + 4}" text-anchor="end">${moneyEje(t)}</text>`;
  }
  datos.forEach((d, i) => {
    const x = izq + i * slot + (slot - ancho) / 2;
    if (d.total > 0) svg += `<path class="g-barra" data-i="${i}" d="${barra(x, y(d.total), ancho)}"/>`;
    if (i % cadaEtiqueta === 0) {
      const etiqueta = d.fecha.getDate() + (i === 0 || d.fecha.getDate() === 1 ? ' ' + MESES[d.fecha.getMonth()] : '');
      svg += `<text class="g-eje" x="${izq + i * slot + slot / 2}" y="${H - 6}" text-anchor="middle">${etiqueta}</text>`;
    }
  });
  if (iMax >= 0) { // solo se rotula el día más alto
    svg += `<text class="g-valor" x="${izq + iMax * slot + slot / 2}" y="${y(max) - 6}" text-anchor="middle">${moneyEje(Math.round(max))}</text>`;
  }
  datos.forEach((d, i) => { // zonas para pasar el cursor / el dedo (toda la columna)
    svg += `<rect class="g-zona" x="${izq + i * slot}" y="${arriba}" width="${slot}" height="${plotH}" data-i="${i}" tabindex="0"
      aria-label="${d.fecha.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })}: ${money(d.total)}, ${d.n} venta(s)"/>`;
  });
  svg += '</svg><div class="g-tip" hidden></div>';
  cont.innerHTML = svg;

  const tip = cont.querySelector('.g-tip');
  const mostrar = (e) => {
    const i = Number(e.target.dataset.i);
    const d = datos[i];
    cont.querySelectorAll('.g-barra.activa').forEach((b) => b.classList.remove('activa'));
    cont.querySelector(`.g-barra[data-i="${i}"]`)?.classList.add('activa');
    tip.innerHTML = `<b>${money(d.total)}</b><span>${d.fecha.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' })} · ${d.n} venta(s)</span>`;
    tip.hidden = false;
    const cx = izq + i * slot + slot / 2;
    tip.style.left = Math.min(Math.max(cx - tip.offsetWidth / 2, 0), W - tip.offsetWidth) + 'px';
    tip.style.top = Math.max(y(d.total) - tip.offsetHeight - 10, 0) + 'px';
  };
  const ocultar = () => { tip.hidden = true; cont.querySelectorAll('.g-barra.activa').forEach((b) => b.classList.remove('activa')); };
  cont.querySelectorAll('.g-zona').forEach((z) => {
    z.addEventListener('pointerenter', mostrar);
    z.addEventListener('focus', mostrar);
    z.addEventListener('pointerleave', ocultar);
    z.addEventListener('blur', ocultar);
  });
}

// Al cambiar el tamaño de la ventana, la gráfica se vuelve a dibujar al nuevo ancho.
let esperaRedibujo;
window.addEventListener('resize', () => {
  clearTimeout(esperaRedibujo);
  esperaRedibujo = setTimeout(() => {
    const g = document.querySelector('.grafica-dias');
    if (g?._datos) graficaDias(g, g._datos);
  }, 150);
});

async function vistaInicio() {
  app.querySelector('.inicio')?.classList.add('recargando'); // al cambiar de periodo se queda la vista anterior, atenuada
  const r = rangoPeriodo(periodoInicio);
  const hoy = new Date();
  const hace30 = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 29);
  const desde = r.cIni < hace30 ? r.cIni : hace30;
  const [ventas, pendientes] = await Promise.all([
    q(sb.from('ventas').select('fecha,total,canal,ubicacion_id,venta_items(producto_id,cantidad,precio_unitario)')
      .eq('cancelada', false).gte('fecha', desde.toISOString()).order('fecha')),
    q(sb.from('ventas').select('id,fecha,total,ubicacion_id').eq('cancelada', false).eq('estado_pago', 'pendiente').order('fecha'))
  ]);

  const entre = (a, b) => ventas.filter((v) => { const f = new Date(v.fecha); return f >= a && f < b; });
  const actuales = entre(r.ini, r.fin);
  const R = resumenVentas(actuales);
  const P = resumenVentas(entre(r.cIni, r.cFin));

  // Ventas por día del periodo
  const porDia = [];
  for (let d = new Date(r.ini); d < r.fin; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    porDia.push({ fecha: d, total: 0, n: 0 });
  }
  for (const v of actuales) {
    const f = new Date(v.fecha);
    const i = Math.round((new Date(f.getFullYear(), f.getMonth(), f.getDate()) - r.ini) / 864e5);
    if (porDia[i]) { porDia[i].total += Number(v.total); porDia[i].n++; }
  }

  // Por canal, por ubicación y más vendidos
  const agrupar = (clave) => {
    const m = new Map();
    for (const v of actuales) m.set(v[clave], (m.get(v[clave]) || 0) + Number(v.total));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const porCanal = agrupar('canal').map(([k, valor]) => ({ nombre: CANALES[k] || k, valor }));
  const porUbic = agrupar('ubicacion_id').map(([k, valor]) => ({ nombre: ubicNombre(k), valor }));
  const piezas = new Map();
  for (const v of actuales) for (const i of v.venta_items) piezas.set(i.producto_id, (piezas.get(i.producto_id) || 0) + i.cantidad);
  const top = [...piezas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([id, valor]) => ({ producto: prod(id), nombre: etiqueta(prod(id)), valor }));

  // Inventario hoy
  let piezasInv = 0, valorCosto = 0, sinCostoInv = 0, piezasPV = 0, valorPV = 0;
  const pvIds = new Set(puntosVenta().map((u) => u.id));
  for (const p of activos()) {
    const t = totalProducto(p.id);
    if (t <= 0) continue;
    piezasInv += t;
    if (S.costos.has(p.id)) valorCosto += t * S.costos.get(p.id); else sinCostoInv++;
    for (const id of pvIds) { const n = hay(p.id, id); piezasPV += n; valorPV += n * Number(p.precio); }
  }
  const agotados = activos().filter((p) => totalProducto(p.id) <= 0);
  const porAgotarse = activos().filter((p) => { const t = totalProducto(p.id); return t > 0 && t <= p.stock_minimo; });
  const vendidos30 = new Set();
  for (const v of ventas) if (new Date(v.fecha) >= hace30) for (const i of v.venta_items) vendidos30.add(i.producto_id);
  const detenidos = activos()
    .filter((p) => totalProducto(p.id) > 0 && !vendidos30.has(p.id) && new Date(p.creado_en) < hace30)
    .sort((a, b) => totalProducto(b.id) - totalProducto(a.id));
  const porCobrar = pendientes.reduce((s, v) => s + Number(v.total), 0);
  const nombre = (S.perfil.nombre || '').split(' ')[0];
  const alertas = [...agotados, ...porAgotarse];

  app.innerHTML = `<div class="inicio">
    <h1>Hola${nombre ? ', ' + esc(nombre) : ''}</h1>
    <div class="acciones">
      <a class="btn" href="#vender">Registrar venta</a>
      <a class="btn ghost" href="#mercancia">Entrada de mercancía</a>
      <a class="btn ghost" href="#cortes">Corte de punto de venta</a>
    </div>

    <div class="periodos" role="group" aria-label="Periodo">
      ${Object.entries(PERIODOS).map(([k, t]) => `<button type="button" data-periodo="${k}" aria-pressed="${k === periodoInicio}">${t}</button>`).join('')}
    </div>

    <h2 class="seccion">Ventas · ${esc(PERIODOS[periodoInicio].toLowerCase())}</h2>
    <div class="kpis">
      <div class="kpi hero"><span>Vendido</span><b>${moneyCorto(R.total)}</b>${cambio(R.total, P.total, r.vs, moneyCorto)}</div>
      ${esDueno() ? `<div class="kpi"><span>Utilidad</span><b>${moneyCorto(R.utilidad)}</b>
        <small>Margen ${R.total ? Math.round(R.utilidad / R.total * 100) : 0}%${R.sinCosto ? ' · hay productos sin costo capturado' : ''}</small>
        ${cambio(R.utilidad, P.utilidad, r.vs, moneyCorto)}</div>` : ''}
      <div class="kpi"><span>Ventas</span><b>${nfmt(R.n)}</b><small>Ticket promedio ${moneyCorto(R.ticket)}</small>${cambio(R.n, P.n, r.vs, nfmt)}</div>
      <div class="kpi"><span>Piezas vendidas</span><b>${nfmt(R.piezas)}</b>${cambio(R.piezas, P.piezas, r.vs, nfmt)}</div>
    </div>

    <section class="panel">
      <h2>Ventas por día</h2>
      <div class="grafica-dias"></div>
      <details class="tabla-vista"><summary>Ver como tabla</summary>
        <div class="tabla-wrap"><table>
          <thead><tr><th>Día</th><th class="num">Ventas</th><th class="num">Monto</th></tr></thead>
          <tbody>${porDia.filter((d) => d.n).map((d) => `<tr><td>${d.fecha.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' })}</td><td class="num">${d.n}</td><td class="num">${money(d.total)}</td></tr>`).join('') || '<tr><td colspan="3" class="vacio">Sin ventas en este periodo.</td></tr>'}</tbody>
        </table></div>
      </details>
    </section>

    <div class="cols">
      <section class="panel"><h2>Por canal</h2>${ranking(porCanal, moneyCorto)}</section>
      <section class="panel"><h2>Por ubicación</h2>${ranking(porUbic, moneyCorto)}</section>
    </div>
    <section class="panel"><h2>Más vendidos <small>(piezas)</small></h2>${ranking(top, nfmt, true)}</section>

    <h2 class="seccion">Inventario hoy</h2>
    <div class="kpis">
      <div class="kpi"><span>Piezas en inventario</span><b>${nfmt(piezasInv)}</b>
        <small>${esDueno() ? `Valor a costo ${moneyCorto(valorCosto)}${sinCostoInv ? ` · ${sinCostoInv} sin costo` : ''}` : 'Almacén y puntos de venta'}</small></div>
      <div class="kpi"><span>En puntos de venta</span><b>${moneyCorto(valorPV)}</b><small>${nfmt(piezasPV)} pieza(s) en consignación, a precio de venta</small></div>
      <div class="kpi"><span>Por cobrar</span><b>${moneyCorto(porCobrar)}</b><small>${pendientes.length} venta(s) pendientes</small></div>
      <div class="kpi"><span>Alertas de existencia</span>
        <p class="estado critico"><span aria-hidden="true">⛔</span> ${agotados.length} agotado(s)</p>
        <p class="estado aviso-est"><span aria-hidden="true">⚠</span> ${porAgotarse.length} por agotarse</p></div>
    </div>

    <div class="cols">
      <section class="panel">
        <h2>Agotados y por agotarse</h2>
        ${alertas.length ? `<div class="tabla-wrap"><table>
          <thead><tr><th>Producto</th><th class="num">Hay</th><th class="num">Mín.</th></tr></thead>
          <tbody>${alertas.map((p) => { const t = totalProducto(p.id); return `<tr class="bajo"><td>${celdaProducto(p, t <= 0 ? '⛔ Agotado' : '⚠ Por agotarse')}</td><td class="num">${t}</td><td class="num">${p.stock_minimo}</td></tr>`; }).join('')}</tbody>
        </table></div>` : `<p class="vacio">${activos().length ? 'Todo en orden: ningún producto está por debajo de su mínimo.' : 'Todavía no hay productos. Empieza en la sección Productos.'}</p>`}
      </section>
      <section class="panel">
        <h2>Sin ventas en 30 días</h2>
        <p class="nota">Producto con existencia que no se ha vendido: buen candidato para promoción.</p>
        ${detenidos.length ? `<div class="tabla-wrap"><table>
          <thead><tr><th>Producto</th><th class="num">Hay</th></tr></thead>
          <tbody>${detenidos.slice(0, 10).map((p) => `<tr><td>${celdaProducto(p)}</td><td class="num">${totalProducto(p.id)}</td></tr>`).join('')}</tbody>
        </table></div>${detenidos.length > 10 ? `<p class="nota" style="margin-top:8px">Y ${detenidos.length - 10} más.</p>` : ''}`
        : '<p class="vacio">Todo lo que tienes en existencia se vendió en los últimos 30 días.</p>'}
      </section>
    </div>

    <section class="panel">
      <h2>Pendientes de cobro</h2>
      ${pendientes.length ? `<div class="tabla-wrap"><table>
        <thead><tr><th>Fecha</th><th>Dónde</th><th class="num">Total</th></tr></thead>
        <tbody>${pendientes.map((v) => `<tr><td>${fecha(v.fecha)}</td><td>${esc(ubicNombre(v.ubicacion_id))}</td><td class="num">${money(v.total)}</td></tr>`).join('')}</tbody>
      </table></div><p class="nota" style="margin-top:10px">Márcalas como cobradas en <a href="#ventas">Ventas</a> o en <a href="#cortes">Cortes</a>.</p>`
      : '<p class="vacio">No hay ventas pendientes de cobro.</p>'}
    </section>
  </div>`;

  graficaDias(app.querySelector('.grafica-dias'), porDia);
  app.querySelectorAll('[data-periodo]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.periodo === periodoInicio) return;
    periodoInicio = b.dataset.periodo;
    vistaInicio().catch((e) => {
      app.querySelector('.inicio')?.classList.remove('recargando');
      aviso(errorMsg(e), 'error');
    });
  }));
}

// ------------------------------------------------------------------- Vender
function vistaVender() {
  app.innerHTML = `
    <h1>Registrar venta</h1>
    <form id="f-venta" class="panel form" autocomplete="off">
      <div class="fila2">
        <label>Sale de<select name="ubicacion">${opcionesUbic(almacen()?.id)}</select></label>
        <label>Canal<select name="canal">${opciones(CANALES, 'whatsapp')}</select></label>
      </div>
      <fieldset><legend>Productos</legend><div id="partidas"></div></fieldset>
      <div class="fila2">
        <label>Teléfono del cliente <small>(opcional)</small><input name="telefono" type="tel" inputmode="tel" placeholder="868 123 4567"></label>
        <label>Nombre del cliente <small>(opcional)</small><input name="cliente"></label>
      </div>
      <p id="lealtad" class="nota"></p>
      <div class="fila3">
        <label>Forma de pago<select name="metodo">${opciones(PAGOS, 'efectivo')}</select></label>
        <label>Pago<select name="estado"><option value="pagada">Ya pagó</option><option value="pendiente">Pendiente de cobro</option></select></label>
        <label>Fecha <small>(si no fue hoy)</small><input name="fecha" type="datetime-local"></label>
      </div>
      <label>Notas<textarea name="notas" rows="2"></textarea></label>
      <div class="total">Total: <b id="total">${money(0)}</b></div>
      <button class="btn" type="submit">Guardar venta</button>
    </form>`;

  const f = app.querySelector('#f-venta');
  const ed = editorPartidas(f.querySelector('#partidas'), {
    ubicacion: () => f.elements.ubicacion.value,
    conPrecio: true,
    alCambiar: () => { f.querySelector('#total').textContent = money(ed.total()); }
  });
  f.elements.ubicacion.addEventListener('change', () => ed.refrescar());

  // Tarjeta de lealtad: 3 compras = recompensa
  f.elements.telefono.addEventListener('blur', async () => {
    const tel = normTel(f.elements.telefono.value);
    const el = f.querySelector('#lealtad');
    el.textContent = '';
    el.className = 'nota';
    if (tel.length < 10) return;
    try {
      const c = await q(sb.from('clientes').select('id,nombre').eq('telefono', tel).maybeSingle());
      if (!c) { el.textContent = 'Cliente nuevo: se dará de alta al guardar la venta.'; return; }
      if (!f.elements.cliente.value && c.nombre !== tel) f.elements.cliente.value = c.nombre;
      const { count } = await sb.from('ventas').select('id', { count: 'exact', head: true }).eq('cliente_id', c.id).eq('cancelada', false);
      const n = (count || 0) + 1;
      el.textContent = `Con esta venta, ${c.nombre} lleva ${n} compra(s).` + (n % 3 === 0 ? ' ¡Le toca su recompensa de la tarjeta de lealtad!' : '');
      if (n % 3 === 0) el.className = 'nota destacada';
    } catch (e) { /* la lealtad es informativa; no bloquea la venta */ }
  });

  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const partidas = ed.partidas();
    if (!partidas.length) return aviso('Agrega al menos un producto', 'error');
    enviando(f.querySelector('[type=submit]'), async () => {
      const el = f.elements;
      const tel = normTel(el.telefono.value);
      const nombre = el.cliente.value.trim();
      let notas = el.notas.value.trim();
      let clienteId = null;
      if (tel) clienteId = await obtenerCliente(tel, nombre);
      else if (nombre) notas = 'Cliente: ' + nombre + (notas ? '\n' + notas : '');
      await q(sb.rpc('registrar_venta', {
        p_ubicacion_id: Number(el.ubicacion.value),
        p_items: partidas,
        p_canal: el.canal.value,
        p_metodo_pago: el.metodo.value,
        p_estado_pago: el.estado.value,
        p_cliente_id: clienteId,
        p_fecha: el.fecha.value ? new Date(el.fecha.value).toISOString() : null,
        p_notas: notas || null
      }));
      aviso('Venta guardada: ' + money(ed.total()));
      await cargarBase();
      vistaVender();
    });
  });
}

// -------------------------------------------------------------- Existencias
function vistaExistencias() {
  const ubics = ubicActivas();
  app.innerHTML = `
    <h1>Existencias</h1>
    <div class="filtros">
      <label>Buscar<input id="buscar" type="search" placeholder="Marca, producto, sabor…"></label>
      <label class="check"><input id="solo-bajos" type="checkbox"> Solo por agotarse</label>
    </div>
    <div class="panel tabla-wrap"><table>
      <thead><tr><th>Producto</th>${ubics.map((u) => `<th class="num">${esc(u.nombre)}</th>`).join('')}<th class="num">Total</th><th class="num">Mín.</th></tr></thead>
      <tbody id="cuerpo"></tbody>
    </table></div>
    <div id="valor"></div>`;

  const pintar = () => {
    const texto = app.querySelector('#buscar').value.trim().toLowerCase();
    const soloBajos = app.querySelector('#solo-bajos').checked;
    const lista = activos().filter((p) => (!texto || etiqueta(p).toLowerCase().includes(texto)) && (!soloBajos || totalProducto(p.id) <= p.stock_minimo));
    app.querySelector('#cuerpo').innerHTML = lista.length ? lista.map((p) => {
      const t = totalProducto(p.id);
      return `<tr class="${t <= p.stock_minimo ? 'bajo' : ''}"><td>${celdaProducto(p)}</td>${ubics.map((u) => `<td class="num">${hay(p.id, u.id) || '·'}</td>`).join('')}<td class="num"><b>${t}</b></td><td class="num">${p.stock_minimo}</td></tr>`;
    }).join('') : `<tr><td colspan="${ubics.length + 3}" class="vacio">No hay productos que coincidan.</td></tr>`;
  };
  app.querySelector('#buscar').addEventListener('input', pintar);
  app.querySelector('#solo-bajos').addEventListener('change', pintar);
  pintar();

  if (esDueno()) {
    let costo = 0, venta = 0, sinCosto = 0;
    for (const p of activos()) {
      const t = totalProducto(p.id);
      if (t <= 0) continue;
      venta += t * Number(p.precio);
      if (S.costos.has(p.id)) costo += t * S.costos.get(p.id); else sinCosto++;
    }
    app.querySelector('#valor').innerHTML = `<div class="kpis">
      <div class="kpi"><span>Inventario a costo</span><b>${money(costo)}</b><small>${sinCosto ? sinCosto + ' producto(s) sin costo capturado' : 'Todos con costo'}</small></div>
      <div class="kpi"><span>Inventario a precio de venta</span><b>${money(venta)}</b><small>Incluye lo que está en puntos de venta</small></div>
    </div>`;
  }
}

// ---------------------------------------------------------------- Mercancía
async function vistaMercancia() {
  const movs = await q(sb.from('movimientos').select('*').order('id', { ascending: false }).limit(40));
  const alm = almacen();

  app.innerHTML = `
    <h1>Mercancía</h1>
    <div class="cols">
      <form id="f-entrada" class="panel form">
        <h2>Entrada de mercancía</h2>
        <p class="nota">Lo que llega del proveedor.</p>
        <label>Producto<select name="producto" required>${opcionesProductos(null, null, false)}</select></label>
        <div class="fila2">
          <label>Cantidad<input name="cantidad" type="number" min="1" step="1" required></label>
          <label>Llega a<select name="ubicacion">${opcionesUbic(alm?.id)}</select></label>
        </div>
        ${esDueno() ? '<label>Costo por pieza <small>(opcional: actualiza el costo del producto)</small><input name="costo" type="number" min="0" step="0.01"></label>' : ''}
        <label>Notas<input name="notas" placeholder="Proveedor, número de factura…"></label>
        <button class="btn" type="submit">Guardar entrada</button>
      </form>

      <form id="f-traslado" class="panel form">
        <h2>Traslado</h2>
        <p class="nota">Dejar producto en un punto de venta, o regresarlo al almacén.</p>
        <div class="fila2">
          <label>De<select name="origen">${opcionesUbic(alm?.id)}</select></label>
          <label>A<select name="destino">${opcionesUbic(puntosVenta()[0]?.id)}</select></label>
        </div>
        <div id="partidas-traslado"></div>
        <label style="margin-top:12px">Notas<input name="notas"></label>
        <button class="btn" type="submit">Guardar traslado</button>
      </form>

      ${esDueno() ? `<form id="f-ajuste" class="panel form">
        <h2>Ajuste por conteo</h2>
        <p class="nota">Escribe cuántas piezas hay en realidad; el sistema registra la diferencia.</p>
        <label>Producto<select name="producto" required>${opcionesProductos(null, null, false)}</select></label>
        <div class="fila2">
          <label>Dónde<select name="ubicacion">${opcionesUbic(alm?.id)}</select></label>
          <label>Hay en realidad<input name="contada" type="number" min="0" step="1" required></label>
        </div>
        <p class="nota" id="en-sistema"></p>
        <label>Motivo<input name="notas" required placeholder="Conteo físico, producto dañado, caducado…"></label>
        <button class="btn" type="submit">Guardar ajuste</button>
      </form>` : ''}
    </div>

    <section class="panel">
      <h2>Últimos movimientos</h2>
      ${movs.length ? `<div class="tabla-wrap"><table>
        <thead><tr><th>Fecha</th><th>Tipo</th><th>Producto</th><th>Dónde</th><th class="num">Piezas</th><th>Notas</th></tr></thead>
        <tbody>${movs.map((m) => `<tr>
          <td>${fecha(m.fecha)}</td><td>${esc(TIPOS_MOV[m.tipo] || m.tipo)}</td><td>${esc(etiqueta(prod(m.producto_id)))}</td>
          <td>${esc(ubicNombre(m.ubicacion_id))}</td>
          <td class="num ${m.cantidad > 0 ? 'mas' : 'menos'}">${m.cantidad > 0 ? '+' : ''}${m.cantidad}</td>
          <td>${esc(m.notas)}</td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="vacio">Todavía no hay movimientos.</p>'}
    </section>`;

  // Entrada
  const fe = app.querySelector('#f-entrada');
  fe.addEventListener('submit', (e) => {
    e.preventDefault();
    enviando(fe.querySelector('[type=submit]'), async () => {
      const el = fe.elements;
      const productoId = Number(el.producto.value);
      await q(sb.rpc('registrar_entrada', {
        p_producto_id: productoId,
        p_ubicacion_id: Number(el.ubicacion.value),
        p_cantidad: Number(el.cantidad.value),
        p_notas: el.notas.value.trim() || null
      }));
      if (el.costo && el.costo.value !== '') {
        await q(sb.from('costos_producto').upsert({ producto_id: productoId, costo: Number(el.costo.value), actualizado_en: new Date().toISOString() }));
      }
      aviso('Entrada guardada');
      await cargarBase();
      vistaMercancia();
    });
  });

  // Traslado
  const ft = app.querySelector('#f-traslado');
  const ed = editorPartidas(ft.querySelector('#partidas-traslado'), { ubicacion: () => ft.elements.origen.value });
  ft.elements.origen.addEventListener('change', () => ed.refrescar());
  ft.addEventListener('submit', (e) => {
    e.preventDefault();
    const partidas = ed.partidas();
    if (!partidas.length) return aviso('Agrega al menos un producto', 'error');
    enviando(ft.querySelector('[type=submit]'), async () => {
      await q(sb.rpc('registrar_traslado', {
        p_origen_id: Number(ft.elements.origen.value),
        p_destino_id: Number(ft.elements.destino.value),
        p_items: partidas,
        p_notas: ft.elements.notas.value.trim() || null
      }));
      aviso('Traslado guardado');
      await cargarBase();
      vistaMercancia();
    });
  });

  // Ajuste
  const fa = app.querySelector('#f-ajuste');
  if (fa) {
    const mostrar = () => {
      const p = fa.elements.producto.value;
      fa.querySelector('#en-sistema').textContent = p ? `En el sistema hay ${hay(p, fa.elements.ubicacion.value)} pieza(s) aquí.` : '';
    };
    fa.elements.producto.addEventListener('change', mostrar);
    fa.elements.ubicacion.addEventListener('change', mostrar);
    fa.addEventListener('submit', (e) => {
      e.preventDefault();
      enviando(fa.querySelector('[type=submit]'), async () => {
        const dif = await q(sb.rpc('registrar_ajuste', {
          p_producto_id: Number(fa.elements.producto.value),
          p_ubicacion_id: Number(fa.elements.ubicacion.value),
          p_cantidad_contada: Number(fa.elements.contada.value),
          p_notas: fa.elements.notas.value.trim()
        }));
        aviso(dif === 0 ? 'El conteo coincide; no hubo cambios' : `Ajuste guardado (${dif > 0 ? '+' : ''}${dif})`);
        await cargarBase();
        vistaMercancia();
      });
    });
  }
}

// ------------------------------------------------------------------- Cortes
let corteUbic = null;

async function vistaCortes() {
  const puntos = puntosVenta();
  if (!puntos.length) {
    app.innerHTML = '<h1>Cortes de punto de venta</h1><p class="panel vacio">No hay puntos de venta activos.</p>';
    return;
  }
  if (!puntos.some((u) => u.id === corteUbic)) corteUbic = puntos[0].id;
  const pendientes = await q(sb.from('ventas').select('id,fecha,total').eq('ubicacion_id', corteUbic).eq('cancelada', false).eq('estado_pago', 'pendiente').order('fecha'));
  const conProducto = activos().filter((p) => hay(p.id, corteUbic) > 0);

  app.innerHTML = `
    <h1>Cortes de punto de venta</h1>
    <div class="filtros"><label>Punto de venta<select id="punto">${opcionesUbic(corteUbic, puntos)}</select></label></div>

    <form id="f-corte" class="panel form">
      <h2>Contar lo que queda</h2>
      <p class="nota">Escribe cuántas piezas quedan de cada producto. Lo que falta se registra como vendido.
      Si el punto de venta se queda con una comisión, pon en "Precio" lo que te entrega por pieza.</p>
      ${conProducto.length ? `<div class="tabla-wrap"><table>
        <thead><tr><th>Producto</th><th class="num">Dejaste</th><th class="num">Quedan</th><th class="num">Vendidos</th><th class="num">Precio</th><th class="num">Subtotal</th></tr></thead>
        <tbody>${conProducto.map((p) => {
          const n = hay(p.id, corteUbic);
          return `<tr data-id="${p.id}" data-hay="${n}">
            <td>${celdaProducto(p)}</td><td class="num">${n}</td>
            <td class="num"><input class="queda" type="number" min="0" max="${n}" step="1" value="${n}" aria-label="Quedan"></td>
            <td class="num vendidos">0</td>
            <td class="num"><input class="precio" type="number" min="0" step="0.01" value="${Number(p.precio)}" aria-label="Precio"></td>
            <td class="num subtotal">${money(0)}</td></tr>`;
        }).join('')}</tbody>
      </table></div>
      <div class="fila3" style="margin-top:14px">
        <label>¿Ya te pagaron?<select name="estado"><option value="pagada">Sí, ya cobré</option><option value="pendiente">No, queda pendiente</option></select></label>
        <label>Forma de pago<select name="metodo">${opciones(PAGOS, 'efectivo')}</select></label>
        <label>Notas<input name="notas"></label>
      </div>
      <div class="total">A cobrar: <b id="total-corte">${money(0)}</b></div>
      <button class="btn" type="submit">Guardar corte</button>`
      : '<p class="vacio">Este punto de venta no tiene producto registrado. Lleva producto con un <a href="#mercancia">traslado</a>.</p>'}
    </form>

    <section class="panel">
      <h2>Pendientes de cobro aquí</h2>
      ${pendientes.length ? `<div class="tabla-wrap"><table>
        <thead><tr><th>Fecha</th><th class="num">Total</th><th></th></tr></thead>
        <tbody>${pendientes.map((v) => `<tr><td>${fecha(v.fecha)}</td><td class="num">${money(v.total)}</td>
          <td class="num"><button class="btn chico" data-cobrar="${v.id}">Marcar cobrada</button></td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="vacio">No hay cobros pendientes en este punto de venta.</p>'}
    </section>`;

  app.querySelector('#punto').addEventListener('change', (e) => { corteUbic = Number(e.target.value); vistaCortes(); });

  const f = app.querySelector('#f-corte');
  const filas = () => [...f.querySelectorAll('tbody tr[data-id]')];
  const recalcular = () => {
    let total = 0;
    for (const tr of filas()) {
      const queda = Math.min(Math.max(Number(tr.querySelector('.queda').value) || 0, 0), Number(tr.dataset.hay));
      const vendidos = Number(tr.dataset.hay) - queda;
      const sub = vendidos * (Number(tr.querySelector('.precio').value) || 0);
      tr.querySelector('.vendidos').textContent = vendidos;
      tr.querySelector('.subtotal').textContent = money(sub);
      total += sub;
    }
    const t = f.querySelector('#total-corte');
    if (t) t.textContent = money(total);
  };
  f.addEventListener('input', recalcular);

  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const partidas = filas().map((tr) => ({
      producto_id: Number(tr.dataset.id),
      cantidad: Number(tr.dataset.hay) - Math.min(Math.max(Number(tr.querySelector('.queda').value) || 0, 0), Number(tr.dataset.hay)),
      precio_unitario: Number(tr.querySelector('.precio').value) || 0
    })).filter((i) => i.cantidad > 0);
    if (!partidas.length) return aviso('No hay piezas vendidas: todo sigue en el punto de venta', 'error');
    enviando(f.querySelector('[type=submit]'), async () => {
      await q(sb.rpc('registrar_venta', {
        p_ubicacion_id: corteUbic,
        p_items: partidas,
        p_canal: 'punto_venta',
        p_metodo_pago: f.elements.metodo.value,
        p_estado_pago: f.elements.estado.value,
        p_cliente_id: null,
        p_fecha: null,
        p_notas: ('Corte de ' + ubicNombre(corteUbic) + (f.elements.notas.value.trim() ? ' · ' + f.elements.notas.value.trim() : ''))
      }));
      aviso('Corte guardado. Si vas a reponer producto, registra un traslado en Mercancía.');
      await cargarBase();
      vistaCortes();
    });
  });

  app.querySelectorAll('[data-cobrar]').forEach((b) => b.addEventListener('click', () => enviando(b, async () => {
    await q(sb.rpc('marcar_venta_cobrada', { p_venta_id: Number(b.dataset.cobrar), p_metodo_pago: null }));
    aviso('Venta marcada como cobrada');
    vistaCortes();
  })));
}

// ------------------------------------------------------------------- Ventas
let filtroVentas = null;

async function vistaVentas() {
  const hoy = new Date();
  filtroVentas ??= { desde: ymd(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), hasta: ymd(hoy), estado: '' };
  const desde = new Date(filtroVentas.desde + 'T00:00');
  const hasta = new Date(filtroVentas.hasta + 'T00:00');
  hasta.setDate(hasta.getDate() + 1);

  let consulta = sb.from('ventas')
    .select('*, clientes(nombre,telefono), venta_items(producto_id,cantidad,precio_unitario)')
    .gte('fecha', desde.toISOString()).lt('fecha', hasta.toISOString())
    .order('fecha', { ascending: false });
  if (filtroVentas.estado === 'pendiente') consulta = consulta.eq('estado_pago', 'pendiente').eq('cancelada', false);
  if (filtroVentas.estado === 'cancelada') consulta = consulta.eq('cancelada', true);
  const ventas = await q(consulta);

  const validas = ventas.filter((v) => !v.cancelada);
  const total = validas.reduce((s, v) => s + Number(v.total), 0);
  const pendiente = validas.filter((v) => v.estado_pago === 'pendiente').reduce((s, v) => s + Number(v.total), 0);
  let utilidad = 0, sinCosto = false;
  if (esDueno()) {
    for (const v of validas) for (const i of v.venta_items) {
      if (S.costos.has(i.producto_id)) utilidad += i.cantidad * (Number(i.precio_unitario) - S.costos.get(i.producto_id));
      else sinCosto = true;
    }
  }
  const piezas = new Map();
  for (const v of validas) for (const i of v.venta_items) piezas.set(i.producto_id, (piezas.get(i.producto_id) || 0) + i.cantidad);
  const top = [...piezas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);

  app.innerHTML = `
    <h1>Ventas</h1>
    <form id="f-filtro" class="filtros">
      <label>Desde<input name="desde" type="date" value="${filtroVentas.desde}"></label>
      <label>Hasta<input name="hasta" type="date" value="${filtroVentas.hasta}"></label>
      <label>Mostrar<select name="estado">
        <option value="">Todas</option>
        <option value="pendiente"${filtroVentas.estado === 'pendiente' ? ' selected' : ''}>Pendientes de cobro</option>
        <option value="cancelada"${filtroVentas.estado === 'cancelada' ? ' selected' : ''}>Canceladas</option>
      </select></label>
      <button class="btn chico" type="submit">Ver</button>
    </form>
    <div class="kpis">
      <div class="kpi"><span>Vendido</span><b>${money(total)}</b><small>${validas.length} venta(s)</small></div>
      <div class="kpi"><span>Por cobrar</span><b>${money(pendiente)}</b></div>
      ${esDueno() ? `<div class="kpi"><span>Utilidad aproximada</span><b>${money(utilidad)}</b><small>${sinCosto ? 'Hay productos sin costo: no se cuentan' : 'Con el costo actual de cada producto'}</small></div>` : ''}
    </div>
    ${top.length ? `<section class="panel"><h2>Más vendidos</h2><div class="tabla-wrap"><table><tbody>
      ${top.map(([id, n]) => `<tr><td>${esc(etiqueta(prod(id)))}</td><td class="num">${n} pza(s)</td></tr>`).join('')}
    </tbody></table></div></section>` : ''}
    <div id="lista">${ventas.length ? ventas.map(tarjetaVenta).join('') : '<p class="panel vacio">No hay ventas en estas fechas.</p>'}</div>`;

  app.querySelector('#f-filtro').addEventListener('submit', (e) => {
    e.preventDefault();
    const el = e.target.elements;
    filtroVentas = { desde: el.desde.value || filtroVentas.desde, hasta: el.hasta.value || filtroVentas.hasta, estado: el.estado.value };
    vistaVentas();
  });

  app.querySelectorAll('[data-cobrar]').forEach((b) => b.addEventListener('click', () => enviando(b, async () => {
    await q(sb.rpc('marcar_venta_cobrada', { p_venta_id: Number(b.dataset.cobrar), p_metodo_pago: null }));
    aviso('Venta marcada como cobrada');
    vistaVentas();
  })));

  app.querySelectorAll('[data-cancelar]').forEach((b) => b.addEventListener('click', () => {
    const motivo = prompt('¿Por qué se cancela esta venta? Las piezas regresan a su ubicación.');
    if (motivo === null) return;
    if (!motivo.trim()) return aviso('Escribe el motivo de la cancelación', 'error');
    enviando(b, async () => {
      await q(sb.rpc('cancelar_venta', { p_venta_id: Number(b.dataset.cancelar), p_motivo: motivo.trim() }));
      aviso('Venta cancelada');
      await cargarBase();
      vistaVentas();
    });
  }));
}

function tarjetaVenta(v) {
  const cliente = v.clientes ? `${v.clientes.nombre}${v.clientes.telefono && v.clientes.telefono !== v.clientes.nombre ? ' · ' + v.clientes.telefono : ''}` : '';
  const estado = v.cancelada ? '<span class="chip cancelada">Cancelada</span>'
    : v.estado_pago === 'pendiente' ? '<span class="chip pendiente">Por cobrar</span>' : '';
  return `<details class="venta${v.cancelada ? ' cancelada' : ''}">
    <summary>
      <span>${fecha(v.fecha)}</span>
      <span class="chip">${esc(CANALES[v.canal] || v.canal)}</span>
      <span>${esc(ubicNombre(v.ubicacion_id))}</span>
      ${cliente ? `<span>${esc(cliente)}</span>` : ''}
      ${estado}
      <span class="v-total">${money(v.total)}</span>
    </summary>
    <div class="det">
      <div class="tabla-wrap"><table><tbody>
        ${v.venta_items.map((i) => `<tr><td>${esc(etiqueta(prod(i.producto_id)))}</td><td class="num">${i.cantidad} × ${money(i.precio_unitario)}</td><td class="num">${money(i.cantidad * i.precio_unitario)}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="nota" style="margin-top:10px">Pago: ${esc(PAGOS[v.metodo_pago] || v.metodo_pago)}${v.cobrada_en ? ' · cobrada ' + fecha(v.cobrada_en) : ''}
        ${v.notas ? '<br>Notas: ' + esc(v.notas) : ''}
        ${v.cancelada ? '<br>Cancelada ' + fecha(v.cancelada_en) + ': ' + esc(v.motivo_cancelacion) : ''}</p>
      <div class="botones">
        ${!v.cancelada && v.estado_pago === 'pendiente' ? `<button class="btn chico" data-cobrar="${v.id}">Marcar cobrada</button>` : ''}
        ${!v.cancelada && esDueno() ? `<button class="btn chico peligro" data-cancelar="${v.id}">Cancelar venta</button>` : ''}
      </div>
    </div>
  </details>`;
}

// ---------------------------------------------------------------- Productos
let verInactivos = false;

function vistaProductos() {
  const lista = S.productos.filter((p) => verInactivos || p.activo);
  app.innerHTML = `
    <h1>Productos</h1>
    <div class="filtros">
      <label>Buscar<input id="buscar" type="search" placeholder="Marca, producto, sabor…"></label>
      ${esDueno() ? `<label class="check"><input id="inactivos" type="checkbox"${verInactivos ? ' checked' : ''}> Ver inactivos</label>
      <button class="btn chico" id="nuevo" type="button">+ Nuevo producto</button>` : ''}
    </div>
    <div class="panel tabla-wrap"><table>
      <thead><tr><th>Producto</th><th>Categoría</th><th class="num">Precio</th>${esDueno() ? '<th class="num">Costo</th>' : ''}<th class="num">Hay</th><th class="num">Mín.</th>${esDueno() ? '<th></th>' : ''}</tr></thead>
      <tbody id="cuerpo">${lista.length ? lista.map((p) => `<tr class="${p.activo ? '' : 'inactivo'}" data-texto="${esc(etiqueta(p).toLowerCase())}">
        <td>${celdaProducto(p, p.sku)}</td>
        <td>${esc(CATEGORIAS[p.categoria] || p.categoria)}</td>
        <td class="num">${money(p.precio)}</td>
        ${esDueno() ? `<td class="num">${S.costos.has(p.id) ? money(S.costos.get(p.id)) : '<small>—</small>'}</td>` : ''}
        <td class="num">${totalProducto(p.id)}</td><td class="num">${p.stock_minimo}</td>
        ${esDueno() ? `<td class="num"><button class="btn ghost chico" data-editar="${p.id}">Editar</button></td>` : ''}
      </tr>`).join('') : `<tr><td colspan="7" class="vacio">Todavía no hay productos.</td></tr>`}</tbody>
    </table></div>`;

  app.querySelector('#buscar').addEventListener('input', (e) => {
    const t = e.target.value.trim().toLowerCase();
    app.querySelectorAll('#cuerpo tr[data-texto]').forEach((tr) => { tr.hidden = t && !tr.dataset.texto.includes(t); });
  });
  if (esDueno()) {
    app.querySelector('#inactivos').addEventListener('change', (e) => { verInactivos = e.target.checked; vistaProductos(); });
    app.querySelector('#nuevo').addEventListener('click', () => dialogoProducto(null));
    app.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => dialogoProducto(prod(b.dataset.editar))));
  }
}

function dialogoProducto(p) {
  const nuevo = !p;
  p = p ? { ...p } : { categoria: 'proteina', stock_minimo: 2, activo: true };
  const dlg = document.createElement('dialog');
  dlg.innerHTML = `
    <form method="dialog" class="form">
      <h2>${nuevo ? 'Nuevo producto' : 'Editar producto'}</h2>
      <div class="foto-editor">
        <div class="foto-vista">${p.imagen_url ? `<img src="${esc(p.imagen_url)}" alt="">` : '<span>Sin foto</span>'}</div>
        <div>
          <label>Foto del producto <small>(opcional)</small><input name="foto" type="file" accept="image/*"></label>
          ${p.imagen_url ? '<label class="check"><input name="quitar_foto" type="checkbox"> Quitar la foto actual</label>' : ''}
        </div>
      </div>
      <div class="fila2">
        <label>Marca<input name="marca" required value="${esc(p.marca)}" placeholder="Dymatize"></label>
        <label>Producto<input name="nombre" required value="${esc(p.nombre)}" placeholder="Elite Whey"></label>
        <label>Sabor <small>(opcional)</small><input name="sabor" value="${esc(p.sabor)}" placeholder="Cookies &amp; Cream"></label>
        <label>Presentación <small>(opcional)</small><input name="presentacion" value="${esc(p.presentacion)}" placeholder="5 lb"></label>
        <label>Categoría<select name="categoria">${opciones(CATEGORIAS, p.categoria)}</select></label>
        <label>Código o SKU <small>(opcional)</small><input name="sku" value="${esc(p.sku)}"></label>
        <label>Precio de venta<input name="precio" type="number" min="0" step="0.01" required value="${p.precio ?? ''}"></label>
        <label>Costo por pieza <small>(solo lo ves tú)</small><input name="costo" type="number" min="0" step="0.01" value="${S.costos.get(p.id) ?? ''}"></label>
        <label>Avisar cuando queden<input name="stock_minimo" type="number" min="0" step="1" value="${p.stock_minimo}"></label>
        ${nuevo ? `<label>Existencia inicial en ${esc(almacen()?.nombre || 'almacén')}<input name="inicial" type="number" min="0" step="1" value="0"></label>`
          : `<label class="check" style="margin-top:28px"><input name="activo" type="checkbox"${p.activo ? ' checked' : ''}> Producto activo</label>`}
      </div>
      <div class="botones">
        <button class="btn ghost" value="cancelar" formnovalidate>Cancelar</button>
        <button class="btn" value="guardar" type="submit">Guardar</button>
      </div>
    </form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  const f = dlg.querySelector('form');
  let creado = !nuevo; // si la foto falla después de crear el producto, reintentar no lo duplica

  // Vista previa al elegir una foto
  f.elements.foto.addEventListener('change', () => {
    const archivo = f.elements.foto.files[0];
    const vista = f.querySelector('.foto-vista');
    if (!archivo) return;
    vista.innerHTML = '<img alt="">';
    const img = vista.querySelector('img');
    img.src = URL.createObjectURL(archivo);
    img.onload = () => URL.revokeObjectURL(img.src);
    if (f.elements.quitar_foto) f.elements.quitar_foto.checked = false;
  });

  f.addEventListener('submit', (e) => {
    if (e.submitter?.value !== 'guardar') return;
    e.preventDefault();
    const el = f.elements;
    const datos = {
      marca: el.marca.value.trim(),
      nombre: el.nombre.value.trim(),
      sabor: el.sabor.value.trim() || null,
      presentacion: el.presentacion.value.trim() || null,
      categoria: el.categoria.value,
      sku: el.sku.value.trim() || null,
      precio: Number(el.precio.value),
      stock_minimo: Number(el.stock_minimo.value) || 0,
      ...(nuevo ? {} : { activo: el.activo.checked })
    };
    enviando(e.submitter, async () => {
      if (!creado) {
        p.id = (await q(sb.from('productos').insert(datos).select('id').single())).id;
        creado = true;
        const inicial = Number(el.inicial.value) || 0;
        if (inicial > 0 && almacen()) {
          await q(sb.rpc('registrar_entrada', { p_producto_id: p.id, p_ubicacion_id: almacen().id, p_cantidad: inicial, p_notas: 'Existencia inicial' }));
        }
        el.inicial.value = 0;
      } else {
        await q(sb.from('productos').update(datos).eq('id', p.id));
      }
      if (el.costo.value !== '') {
        await q(sb.from('costos_producto').upsert({ producto_id: p.id, costo: Number(el.costo.value), actualizado_en: new Date().toISOString() }));
      }
      // Foto: subir la nueva (y borrar la anterior) o quitarla
      const archivo = el.foto.files[0];
      if (archivo || el.quitar_foto?.checked) {
        const anterior = p.imagen_url;
        const nueva = archivo ? await subirFoto(p.id, archivo) : null;
        await q(sb.from('productos').update({ imagen_url: nueva }).eq('id', p.id));
        p.imagen_url = nueva;
        if (anterior) await borrarFoto(anterior);
      }
      aviso(nuevo ? 'Producto dado de alta' : 'Producto actualizado');
      dlg.close();
      await cargarBase();
      vistaProductos();
    });
  });
  dlg.showModal();
}

// ------------------------------------------------------------------ Ajustes (solo dueño)
async function vistaAjustes() {
  const perfiles = await q(sb.from('perfiles').select('*').order('creado_en'));
  app.innerHTML = `
    <h1>Ajustes</h1>
    <section class="panel">
      <h2>Usuarios del panel</h2>
      <p class="nota">Para agregar a alguien: en Supabase entra a <b>Authentication › Users › Add user</b> (con contraseña) o <b>Invite</b> (le llega un correo).
      Después aparece aquí como inactivo: actívalo y elige su rol. Los ayudantes registran ventas, entradas y traslados, pero no ven costos ni pueden cancelar.</p>
      <div class="tabla-wrap"><table>
        <thead><tr><th>Correo</th><th>Nombre</th><th>Rol</th><th>Activo</th><th></th></tr></thead>
        <tbody>${perfiles.map((u) => {
          const yo = u.id === S.perfil.id;
          return `<tr data-id="${u.id}">
            <td>${esc(u.email)}${yo ? ' <small>(tú)</small>' : ''}</td>
            <td><input class="u-nombre" value="${esc(u.nombre)}" aria-label="Nombre"></td>
            <td><select class="u-rol" aria-label="Rol"${yo ? ' disabled' : ''}>${opciones({ ayudante: 'Ayudante', dueno: 'Dueño' }, u.rol)}</select></td>
            <td><input class="u-activo" type="checkbox" aria-label="Activo"${u.activo ? ' checked' : ''}${yo ? ' disabled' : ''}></td>
            <td class="num"><button class="btn ghost chico u-guardar">Guardar</button></td></tr>`;
        }).join('')}</tbody>
      </table></div>
    </section>

    <section class="panel">
      <h2>Ubicaciones</h2>
      <p class="nota">El almacén y los gimnasios o negocios donde dejas producto en consignación.</p>
      <div class="tabla-wrap"><table>
        <thead><tr><th>Nombre</th><th>Tipo</th><th>Activa</th><th></th></tr></thead>
        <tbody>${S.ubicaciones.map((u) => `<tr data-id="${u.id}">
          <td><input class="ub-nombre" value="${esc(u.nombre)}" aria-label="Nombre"></td>
          <td>${u.tipo === 'almacen' ? 'Almacén' : 'Punto de venta'}</td>
          <td><input class="ub-activo" type="checkbox" aria-label="Activa"${u.activo ? ' checked' : ''}></td>
          <td class="num"><button class="btn ghost chico ub-guardar">Guardar</button></td></tr>`).join('')}</tbody>
      </table></div>
      <form id="f-ubic" class="filtros form" style="margin-top:14px">
        <label>Nueva ubicación<input name="nombre" required placeholder="Nombre del gimnasio o negocio"></label>
        <label>Tipo<select name="tipo"><option value="punto_venta">Punto de venta</option><option value="almacen">Almacén</option></select></label>
        <button class="btn chico" type="submit">Agregar</button>
      </form>
    </section>`;

  app.querySelectorAll('.u-guardar').forEach((b) => b.addEventListener('click', () => {
    const tr = b.closest('tr');
    const yo = tr.dataset.id === S.perfil.id;
    const cambios = { nombre: tr.querySelector('.u-nombre').value.trim() || null };
    if (!yo) Object.assign(cambios, { rol: tr.querySelector('.u-rol').value, activo: tr.querySelector('.u-activo').checked });
    enviando(b, async () => {
      await q(sb.from('perfiles').update(cambios).eq('id', tr.dataset.id));
      if (yo) S.perfil.nombre = cambios.nombre;
      aviso('Usuario actualizado');
    });
  }));

  app.querySelectorAll('.ub-guardar').forEach((b) => b.addEventListener('click', () => {
    const tr = b.closest('tr');
    enviando(b, async () => {
      await q(sb.from('ubicaciones').update({ nombre: tr.querySelector('.ub-nombre').value.trim(), activo: tr.querySelector('.ub-activo').checked }).eq('id', tr.dataset.id));
      aviso('Ubicación actualizada');
      await cargarBase();
    });
  }));

  const fu = app.querySelector('#f-ubic');
  fu.addEventListener('submit', (e) => {
    e.preventDefault();
    enviando(fu.querySelector('[type=submit]'), async () => {
      await q(sb.from('ubicaciones').insert({ nombre: fu.elements.nombre.value.trim(), tipo: fu.elements.tipo.value }));
      aviso('Ubicación agregada');
      await cargarBase();
      vistaAjustes();
    });
  });
}

// ============================================================ navegación y sesión
const VISTAS = {
  inicio: ['Inicio', vistaInicio],
  vender: ['Vender', vistaVender],
  existencias: ['Existencias', vistaExistencias],
  mercancia: ['Mercancía', vistaMercancia],
  cortes: ['Cortes', vistaCortes],
  ventas: ['Ventas', vistaVentas],
  productos: ['Productos', vistaProductos],
  ajustes: ['Ajustes', vistaAjustes, true] // true = solo dueño
};

async function router() {
  let k = location.hash.slice(1);
  if (!VISTAS[k] || (VISTAS[k][2] && !esDueno())) k = 'inicio';
  nav.querySelectorAll('a').forEach((a) => a.classList.toggle('activo', a.dataset.v === k));
  app.innerHTML = '<p class="cargando">Cargando…</p>';
  try { await VISTAS[k][1](); }
  catch (e) { app.innerHTML = `<p class="panel error">No se pudo cargar esta sección: ${esc(errorMsg(e))}</p>`; }
}

window.addEventListener('hashchange', () => { if (S.perfil?.activo) router(); });

async function entrar() {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return vistaLogin();
  S.perfil = await q(sb.from('perfiles').select('*').eq('id', user.id).maybeSingle());

  usuarioEl.innerHTML = `<span>${esc(S.perfil?.nombre || user.email)}</span><button class="link" id="salir" type="button">Salir</button>`;
  usuarioEl.querySelector('#salir').addEventListener('click', () => sb.auth.signOut());

  if (!S.perfil?.activo) {
    nav.hidden = true;
    app.innerHTML = `<div class="panel login"><h1>Cuenta pendiente</h1>
      <p>Tu cuenta (${esc(user.email)}) todavía no está activa. Pide al dueño que la active en el panel, en la sección Ajustes.</p></div>`;
    return;
  }

  await cargarBase();
  nav.innerHTML = Object.entries(VISTAS)
    .filter(([, v]) => !v[2] || esDueno())
    .map(([k, v]) => `<a href="#${k}" data-v="${k}">${v[0]}</a>`).join('');
  nav.hidden = false;
  if (!VISTAS[location.hash.slice(1)]) history.replaceState(null, '', '#inicio');
  router();
}

function vistaLogin(mensaje = '') {
  S.perfil = null;
  nav.hidden = true;
  usuarioEl.innerHTML = '';
  app.innerHTML = `
    <form id="f-login" class="panel form login">
      <h1>Inventario AMB</h1>
      ${mensaje ? `<p class="nota destacada">${esc(mensaje)}</p>` : ''}
      <label>Correo<input name="email" type="email" autocomplete="username" required></label>
      <label>Contraseña<input name="password" type="password" autocomplete="current-password" required></label>
      <button class="btn" type="submit" style="width:100%">Entrar</button>
      <p style="text-align:center;margin:14px 0 0"><button class="link" id="olvide" type="button">Olvidé mi contraseña</button></p>
    </form>`;
  const f = app.querySelector('#f-login');
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    enviando(f.querySelector('[type=submit]'), async () => {
      const { error } = await sb.auth.signInWithPassword({ email: f.elements.email.value.trim(), password: f.elements.password.value });
      if (error) throw new Error(error.status === 400 ? 'Correo o contraseña incorrectos' : error.message);
      await entrar();
    });
  });
  app.querySelector('#olvide').addEventListener('click', (e) => {
    const email = f.elements.email.value.trim();
    if (!email) return aviso('Escribe tu correo primero', 'error');
    enviando(e.target, async () => {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/inventario/' });
      if (error) throw error;
      aviso('Si el correo está registrado, te llegará un enlace para crear una contraseña nueva.');
    });
  });
}

function vistaCrearPassword(tipo) {
  nav.hidden = true;
  app.innerHTML = `
    <form id="f-pass" class="panel form login">
      <h1>${tipo === 'invite' ? 'Bienvenido' : 'Nueva contraseña'}</h1>
      <p class="nota">Crea tu contraseña para entrar al panel (mínimo 8 caracteres).</p>
      <label>Contraseña<input name="p1" type="password" minlength="8" autocomplete="new-password" required></label>
      <label>Repite la contraseña<input name="p2" type="password" minlength="8" autocomplete="new-password" required></label>
      <button class="btn" type="submit" style="width:100%">Guardar y entrar</button>
    </form>`;
  const f = app.querySelector('#f-pass');
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    if (f.elements.p1.value !== f.elements.p2.value) return aviso('Las contraseñas no coinciden', 'error');
    enviando(f.querySelector('[type=submit]'), async () => {
      const { error } = await sb.auth.updateUser({ password: f.elements.p1.value });
      if (error) throw error;
      aviso('Contraseña guardada');
      history.replaceState(null, '', '#inicio');
      await entrar();
    });
  });
}

// No se llama a Supabase dentro de este aviso (la librería lo desaconseja).
sb.auth.onAuthStateChange((evento) => {
  if (evento === 'SIGNED_OUT') setTimeout(() => vistaLogin(), 0);
});

(async function iniciar() {
  const tipo = linkInicial.get('type');
  const errorLink = linkInicial.get('error_description');
  const { data: { session } } = await sb.auth.getSession();
  if (errorLink) {
    history.replaceState(null, '', location.pathname);
    return vistaLogin('El enlace ya no es válido (' + errorLink.replace(/\+/g, ' ') + '). Pide uno nuevo.');
  }
  if (session && (tipo === 'invite' || tipo === 'recovery')) return vistaCrearPassword(tipo);
  if (session) return entrar();
  vistaLogin();
})();
