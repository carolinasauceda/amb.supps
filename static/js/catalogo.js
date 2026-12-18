/*
 * Catálogo con precios de AMB (página /catalogo/).
 *
 * De dónde salen los datos:
 *   AMB Control publica una copia pública del catálogo en Firebase, en el documento
 *   publico/catalogo (campo "json"). Solo trae lo que el cliente puede ver:
 *   producto, marca, sabor, presentación, precio, estado y foto. Nunca costos ni existencias.
 *
 * Si Firebase no responde, se muestra la última lista guardada en este navegador.
 * Si tampoco hay una guardada, se ofrece pedir la lista por WhatsApp.
 *
 * Para revisar el diseño sin Firebase se puede definir window.AMB_CATALOGO_DEMO antes de este archivo.
 *
 * El pedido se arma en el navegador del cliente y se envía como mensaje de WhatsApp.
 */
(function () {
  "use strict";

  var BASE_FS = "https://firestore.googleapis.com/v1/projects/amb-control/databases/(default)/documents/publico/";
  var FUENTE = BASE_FS + "catalogo";
  var PROV_CACHE_KEY = "amb_proveedor_v1";
  var POR_PAGINA = 24;
  var SOLO_PROVEEDOR = true;
  var WA = "528683627506";
  var CACHE_KEY = "amb_catalogo_v1";
  var CART_KEY = "amb_pedido_v1";
  var TIMEOUT_MS = 9000;
  var MAX_QTY = 20;

  var ORDEN_ESTADO = { "Disponible": 0, "Últimas piezas": 1, "En tienda": 2, "Bajo pedido": 3 };
  var ORDEN_CAT = ["Proteínas", "Creatinas", "Preentrenos", "Aminoácidos", "Quemadores", "Vitaminas", "Vitaminas y salud", "Snacks y bebidas", "Accesorios", "Outlet", "Otros"];

  var $ = function (id) { return document.getElementById(id); };
  var money = (function () {
    try {
      var f = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });
      return function (n) { return f.format(n); };
    } catch (e) {
      return function (n) { return "$" + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ","); };
    }
  })();

  /* ---------- almacenamiento seguro (puede fallar en modo privado) ---------- */
  function lsGet(k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin espacio o bloqueado: no pasa nada */ } }

  function track(evento, datos) {
    try {
      window.dataLayer = window.dataLayer || [];
      var o = { event: evento, page_path: location.pathname };
      for (var k in datos) o[k] = datos[k];
      window.dataLayer.push(o);
    } catch (e) { /* la medición nunca debe romper la página */ }
  }

  /* ---------- limpieza de datos: nada entra a la página sin revisarse ---------- */
  function txt(v, max) { return typeof v === "string" ? v.trim().slice(0, max || 120) : (typeof v === "number" ? String(v) : ""); }
  function num(v) { var n = Number(v); return isFinite(n) && n > 0 ? Math.round(n) : 0; }
  function foto(v) {
    if (typeof v !== "string") return "";
    if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(v)) return v;
    if (/^https:\/\//i.test(v)) return fotoApp(v);
    return "";
  }
  // Las fotos de AMB Control están guardadas en minúsculas (fotos/on-cc.webp) y el servidor distingue
  // mayúsculas: FOTOS/ON-CC.webp no existe. Se pasa la ruta a minúsculas solo para esas fotos.
  function fotoApp(u) {
    var m = /^(https:\/\/amb-control\.netlify\.app)(\/fotos\/[^?#]+)(.*)$/i.exec(u);
    return m ? m[1] + m[2].toLowerCase() + m[3] : u;
  }

  function limpiar(raw) {
    if (!raw || typeof raw !== "object") throw new Error("formato");
    var prods = Array.isArray(raw.productos) ? raw.productos : [];
    var combos = Array.isArray(raw.combos) ? raw.combos : [];
    var vistos = {};
    var P = [];
    prods.forEach(function (p) {
      if (!p || typeof p !== "object") return;
      var sku = txt(p.sku, 40);
      var nombre = txt(p.nombre || p.producto);
      if (!sku || !nombre || vistos[sku]) return;
      vistos[sku] = 1;
      var estado = txt(p.estado, 40);
      P.push({
        sku: sku,
        cat: txt(p.cat || p.categoria, 40) || "Otros",
        marca: txt(p.marca, 60),
        nombre: nombre,
        sabor: /^s\/?s$|^sin sabor$/i.test(txt(p.sabor, 60)) ? "" : txt(p.sabor, 60),
        pres: txt(p.pres || p.presentacion, 40),
        precio: num(p.precio),
        estado: ORDEN_ESTADO.hasOwnProperty(estado) ? estado : "Bajo pedido",
        donde: txt(p.donde, 140),
        foto: foto(p.foto)
      });
    });
    var C = [];
    combos.forEach(function (k, i) {
      if (!k || typeof k !== "object") return;
      var nombre = txt(k.nombre);
      var precio = num(k.precio);
      if (!nombre || !precio) return;
      var id = "combo:" + (txt(k.id, 40) || String(i) + "-" + nombre);
      if (vistos[id]) return;
      vistos[id] = 1;
      C.push({
        id: id,
        nombre: nombre,
        incluye: txt(k.incluye, 300),
        precio: precio,
        lista: num(k.lista),
        estado: txt(k.estado, 60) || "Disponible",
        foto: foto(k.foto)
      });
    });
    if (!P.length && !C.length) throw new Error("vacio");
    return { actualizado: txt(raw.actualizado, 40), productos: P, combos: C };
  }

  /* ---------- carga ---------- */
  function desdeFirestore() {
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, TIMEOUT_MS);
    return fetch(FUENTE, { signal: ctrl ? ctrl.signal : undefined, cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("http " + r.status);
        return r.json();
      })
      .then(function (doc) {
        var s = doc && doc.fields && doc.fields.json && doc.fields.json.stringValue;
        if (!s) throw new Error("sin json");
        return limpiar(JSON.parse(s));
      })
      .finally(function () { clearTimeout(timer); });
  }

  function cargar() {
    if (window.AMB_CATALOGO_DEMO) {
      return Promise.resolve({ data: limpiar(window.AMB_CATALOGO_DEMO), origen: "demo" });
    }
    return desdeFirestore().then(function (data) {
      lsSet(CACHE_KEY, { t: Date.now(), data: data });
      return { data: data, origen: "vivo" };
    }).catch(function (err) {
      if (window.console) console.warn("[catalogo] no se pudo cargar en vivo:", err && err.message);
      var c = lsGet(CACHE_KEY);
      if (c && c.data) {
        try { return { data: limpiar(c.data), origen: "cache", t: c.t }; } catch (e) { /* caché dañada */ }
      }
      throw err;
    });
  }

  /* ---------- catálogo completo del proveedor (bajo pedido) ---------- */
  function campo(f, k) {
    var v = f && f[k];
    if (!v) return "";
    return v.stringValue != null ? v.stringValue : v.integerValue != null ? v.integerValue : v.doubleValue != null ? v.doubleValue : "";
  }
  function getDoc(nombre) {
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 15000);
    return fetch(BASE_FS + nombre, { signal: ctrl ? ctrl.signal : undefined, cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); })
      .finally(function () { clearTimeout(timer); });
  }
  function limpiarProveedor(meta, filas) {
    var dias = txt(meta.dias, 40) || "10–12 días";
    var P = [], vistos = {};
    filas.forEach(function (f) {
      if (!Array.isArray(f)) return;
      var codigo = txt(f[0], 40), nombre = txt(f[2], 140), precio = num(f[4]);
      if (!codigo || !nombre || !precio) return;
      var sku = "p:" + codigo;
      if (vistos[sku]) return;
      vistos[sku] = 1;
      P.push({
        sku: sku, prov: true,
        marca: txt(f[1], 60), nombre: nombre, cat: txt(f[3], 40) || "Otros",
        precio: precio, pres: txt(f[5], 60),
        sabor: /^s\/?s$|^sin sabor$/i.test(txt(f[6], 80)) ? "" : txt(f[6], 80),
        nota: txt(f[7], 120),
        estado: "Bajo pedido", donde: "Llega en " + dias, foto: foto(f[8])
      });
    });
    return { productos: P, dias: dias, anticipo: txt(meta.anticipo, 10) || "50%", actualizado: txt(meta.actualizado, 40) };
  }
  function cargarProveedor() {
    return getDoc("proveedor").then(function (doc) {
      var f = doc.fields || {};
      var meta = { partes: Number(campo(f, "partes")) || 0, dias: campo(f, "dias"), anticipo: campo(f, "anticipo"), actualizado: campo(f, "actualizado") };
      if (!meta.partes || meta.partes > 20) throw new Error("sin partes");
      var pedidos = [];
      for (var i = 1; i <= meta.partes; i++) pedidos.push(getDoc("proveedor_" + i));
      return Promise.all(pedidos).then(function (docs) {
        var filas = [];
        docs.forEach(function (d) { var s = campo(d.fields || {}, "json"); if (s) filas = filas.concat(JSON.parse(s)); });
        var data = limpiarProveedor(meta, filas);
        if (!data.productos.length) throw new Error("vacio");
        lsSet(PROV_CACHE_KEY, { t: Date.now(), meta: meta, filas: filas });
        return { data: data, origen: "vivo" };
      });
    }).catch(function (err) {
      if (window.console) console.warn("[catalogo] proveedor:", err && err.message);
      var c = lsGet(PROV_CACHE_KEY);
      if (c && c.meta && Array.isArray(c.filas)) {
        var data = limpiarProveedor(c.meta, c.filas);
        if (data.productos.length) return { data: data, origen: "cache" };
      }
      throw err;
    });
  }

  /* ---------- agrupar sabores del mismo producto en una sola tarjeta ---------- */
  function agrupar(prods) {
    var grupos = {}, orden = [];
    prods.forEach(function (p) {
      var k = (p.marca + "|" + p.nombre + "|" + p.pres).toLowerCase();
      if (p.prov) k = "p|" + k; // lo del proveedor no se mezcla con lo que hay en bodega
      if (!grupos[k]) { grupos[k] = { key: k, cat: p.cat, marca: p.marca, nombre: p.nombre, pres: p.pres, vars: [] }; orden.push(k); }
      grupos[k].vars.push(p);
    });
    return orden.map(function (k) {
      var g = grupos[k];
      g.vars.sort(function (a, b) { return (ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]) || a.sabor.localeCompare(b.sabor, "es"); });
      g.mejor = ORDEN_ESTADO[g.vars[0].estado];
      g.texto = sinAcentos((g.marca + " " + g.nombre + " " + g.pres + " " + g.cat + " " + g.vars.map(function (v) { return v.sabor + " " + (v.nota || ""); }).join(" ")).toLowerCase());
      return g;
    }).sort(function (a, b) {
      var ca = ORDEN_CAT.indexOf(a.cat), cb = ORDEN_CAT.indexOf(b.cat);
      if (ca < 0) ca = 99; if (cb < 0) cb = 99;
      return (a.mejor - b.mejor) || (ca - cb) || a.marca.localeCompare(b.marca, "es") || a.nombre.localeCompare(b.nombre, "es");
    });
  }

  function sinAcentos(s) { return s.normalize ? s.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : s; }

  /* ---------- estado de la página ---------- */
  var DATA = null, GRUPOS = [], IDX = {}, FILTRO = "Todos", Q = "", MARCA = "", INMEDIATA = false, LIMITE = POR_PAGINA, LISTO = false, PROV = null;
  var cart = lsGet(CART_KEY) || {};
  if (typeof cart !== "object" || Array.isArray(cart)) cart = {};

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function badge(estado) {
    if (SOLO_PROVEEDOR && estado === "Bajo pedido") { var v = el("span", "cat-badge"); v.hidden = true; return v; }
    var map = { "Disponible": "ok", "Últimas piezas": "warn", "En tienda": "tienda", "Bajo pedido": "pedido" };
    return el("span", "cat-badge " + (map[estado] || "pedido"), estado);
  }

  /*
   * Foto del producto. Si no hay foto (o no carga), se dibuja una "etiqueta" con la
   * marca, el nombre y la presentación, en vez de un cuadro vacío o una imagen genérica.
   */
  function etiqueta(box, info) {
    box.classList.add("sin-foto");
    box.textContent = "";
    var t = el("div", "cat-etiqueta");
    t.appendChild(el("span", "cat-et-marca", info.marca || "AMB"));
    box.appendChild(t);
  }

  function imagen(src, info) {
    var box = el("div", "cat-foto");
    var alt = [info.marca, info.nombre, info.pres].filter(Boolean).join(" ");
    if (src) {
      var img = el("img");
      img.alt = alt; img.loading = "lazy"; img.decoding = "async";
      img.width = 400; img.height = 400;
      img.onerror = function () { etiqueta(box, info); };
      img.src = src;
      box.appendChild(img);
    } else {
      etiqueta(box, info);
      box.setAttribute("role", "img");
      box.setAttribute("aria-label", alt);
    }
    return box;
  }

  function tarjetaProducto(g) {
    var card = el("article", "cat-card");
    var sel = g.vars[0];
    var alt = (g.marca ? g.marca + " " : "") + g.nombre;
    var fotoBox = imagen(sel.foto || (g.vars.filter(function (v) { return v.foto; })[0] || {}).foto, g);
    card.appendChild(fotoBox);

    var body = el("div", "cat-body");
    var top = el("div", "cat-top");
    top.appendChild(el("span", "k", g.marca || g.cat));
    var b = badge(sel.estado); top.appendChild(b);
    body.appendChild(top);
    body.appendChild(el("h3", null, g.nombre));

    // presentación y sabor en una sola línea; si hay varios sabores, un menú compacto
    var saborSel = null;
    if (g.vars.length > 1) {
      var lab = el("label", "cat-sabor");
      lab.appendChild(el("span", "sr-only", "Sabor de " + alt));
      saborSel = el("select");
      g.vars.forEach(function (v) {
        var o = el("option", null, (g.pres ? g.pres + " · " : "") + (v.sabor || "Sin sabor") + (v.estado !== "Disponible" && !(SOLO_PROVEEDOR && v.estado === "Bajo pedido") ? " · " + v.estado : ""));
        o.value = v.sku;
        saborSel.appendChild(o);
      });
      lab.appendChild(saborSel);
      body.appendChild(lab);
    } else {
      var meta = [g.pres, sel.sabor].filter(Boolean).join(" · ");
      body.appendChild(el("p", "cat-pres", meta || "\u00a0"));
    }

    var pie = el("div", "cat-pie");
    var precio = el("span", "cat-precio");
    pie.appendChild(precio);
    var btn = el("button", "cat-add");
    btn.type = "button";
    pie.appendChild(btn);
    body.appendChild(pie);
    card.appendChild(body);

    function pintar() {
      precio.textContent = sel.precio ? money(sel.precio) : "Precio por WhatsApp";
      precio.classList.toggle("sin-precio", !sel.precio);
      var nb = badge(sel.estado); top.replaceChild(nb, top.lastChild);
      if (sel.foto) {
        var img = fotoBox.querySelector("img");
        if (img) { if (img.getAttribute("src") !== sel.foto) img.src = sel.foto; }
        else { var nuevo = imagen(sel.foto, g); card.replaceChild(nuevo, fotoBox); fotoBox = nuevo; }
      }
      var q = cart[sel.sku] || 0;
      if (!sel.precio) { btn.textContent = "?"; }
      else { btn.textContent = q ? String(q) : "+"; }
      btn.classList.toggle("en-pedido", q > 0);
      btn.setAttribute("aria-label", (sel.precio ? "Agregar al pedido: " : "Preguntar precio por WhatsApp: ") + alt + (sel.sabor ? " sabor " + sel.sabor : "") + (q ? " (llevas " + q + ")" : ""));
      btn.title = sel.precio ? (q ? "Llevas " + q + " · toca para agregar otro" : "Agregar al pedido") : "Preguntar precio";
    }
    if (saborSel) saborSel.addEventListener("change", function () { sel = IDX[saborSel.value] || g.vars[0]; pintar(); });
    btn.addEventListener("click", function () {
      if (!sel.precio) {
        window.open(waLink("Hola, vi el catálogo de su página web. ¿Qué precio tiene " + nombreItem(sel) + "?"), "_blank", "noopener");
        track("whatsapp_click", { wa_origen: "catalogo_preguntar", link_text: nombreItem(sel), link_url: "wa.me" });
        return;
      }
      agregar(sel.sku);
      track("catalogo_agregar", { sku: sel.sku, producto: nombreItem(sel), precio: sel.precio });
      pintar();
    });
    card._pintar = pintar;
    pintar();
    return card;
  }

  function tarjetaCombo(k) {
    var card = el("article", "cat-card cat-combo");
    if (k.foto) card.appendChild(imagen(k.foto, { marca: "Combo AMB", nombre: k.nombre, pres: "" }));
    var body = el("div", "cat-body");
    var top = el("div", "cat-top");
    top.appendChild(el("span", "k", "COMBO"));
    top.appendChild(badge(/pedido/i.test(k.estado) ? "Bajo pedido" : "Disponible"));
    body.appendChild(top);
    body.appendChild(el("h3", null, k.nombre));
    if (k.incluye) body.appendChild(el("p", "cat-donde", k.incluye));
    var pie = el("div", "cat-pie");
    var pr = el("span", "cat-precio");
    pr.appendChild(document.createTextNode(money(k.precio)));
    if (k.lista > k.precio) {
      var s = el("s", null, money(k.lista));
      pr.appendChild(document.createTextNode(" "));
      pr.appendChild(s);
      body.appendChild(el("p", "cat-ahorro", "Ahorras " + money(k.lista - k.precio)));
    }
    pie.appendChild(pr);
    var btn = el("button", "btn cat-add"); btn.type = "button";
    pie.appendChild(btn);
    body.appendChild(pie);
    card.appendChild(body);
    function pintar() {
      var q = cart[k.id] || 0;
      btn.textContent = q ? String(q) : "+";
      btn.classList.toggle("en-pedido", q > 0);
      btn.setAttribute("aria-label", "Agregar al pedido: " + k.nombre + (q ? " (llevas " + q + ")" : ""));
    }
    btn.addEventListener("click", function () { agregar(k.id); track("catalogo_agregar", { sku: k.id, producto: k.nombre, precio: k.precio }); pintar(); });
    card._pintar = pintar;
    pintar();
    return card;
  }

  function chips() {
    var box = $("cat-chips");
    box.textContent = "";
    var cats = ["Todos"];
    GRUPOS.forEach(function (g) { if (cats.indexOf(g.cat) < 0) cats.push(g.cat); });
    cats.sort(function (a, b) {
      if (a === "Todos") return -1; if (b === "Todos") return 1;
      var ia = ORDEN_CAT.indexOf(a), ib = ORDEN_CAT.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    if (DATA.combos.length) cats.push("Combos");
    marcas();
    if (cats.indexOf(FILTRO) < 0) FILTRO = "Todos";
    cats.forEach(function (c) {
      var b = el("button", "chip cat-chip", c);
      b.type = "button";
      b.setAttribute("aria-pressed", String(c === FILTRO));
      b.addEventListener("click", function () {
        FILTRO = c;
        chips();
        pintarGrid();
        if (c === "Combos") { var s = $("combos"); if (s && s.scrollIntoView) s.scrollIntoView({ behavior: "smooth", block: "start" }); }
      });
      box.appendChild(b);
    });
  }

  function marcas() {
    var sel = $("cat-marca");
    if (!sel) return;
    var cuenta = {};
    GRUPOS.forEach(function (g) { if (g.marca) cuenta[g.marca] = (cuenta[g.marca] || 0) + 1; });
    var lista = Object.keys(cuenta).sort(function (a, b) { return a.localeCompare(b, "es"); });
    if (MARCA && !cuenta[MARCA]) MARCA = "";
    sel.textContent = "";
    var o = el("option", null, "Todas las marcas (" + lista.length + ")"); o.value = ""; sel.appendChild(o);
    lista.forEach(function (m) { var op = el("option", null, m + " (" + cuenta[m] + ")"); op.value = m; sel.appendChild(op); });
    sel.value = MARCA;
    sel.parentNode.hidden = lista.length < 2;
  }

  function pintarGrid(mantener) {
    var grid = $("cat-grid");
    grid.textContent = "";
    grid.removeAttribute("aria-busy");
    if (!mantener) LIMITE = POR_PAGINA;
    var q = sinAcentos(Q.toLowerCase().trim());
    var palabras = q.split(/\s+/).filter(Boolean);
    var lista = GRUPOS.filter(function (g) {
      if (FILTRO === "Combos") return false;
      if (FILTRO !== "Todos" && g.cat !== FILTRO) return false;
      if (MARCA && g.marca !== MARCA) return false;
      if (INMEDIATA && g.mejor >= ORDEN_ESTADO["Bajo pedido"]) return false;
      for (var i = 0; i < palabras.length; i++) if (g.texto.indexOf(palabras[i]) < 0) return false;
      return true;
    });
    lista.slice(0, LIMITE).forEach(function (g) { grid.appendChild(tarjetaProducto(g)); });
    var mas = $("cat-mas");
    if (mas) {
      var faltan = lista.length - Math.min(LIMITE, lista.length);
      mas.hidden = faltan <= 0;
      mas.textContent = "Ver más productos (" + faltan.toLocaleString("es-MX") + ")";
    }
    var res = $("cat-resultados");
    if (res) res.textContent = lista.length && (Q.trim() || MARCA || FILTRO !== "Todos" || INMEDIATA) ? plural(lista.length, "producto", "productos") + " con estos filtros" : "";

    var cs = $("combos"), cg = $("combo-grid");
    cg.textContent = "";
    var combos = DATA.combos.filter(function (k) {
      if (FILTRO !== "Todos" && FILTRO !== "Combos") return false;
      if (MARCA) return false;
      var t = sinAcentos((k.nombre + " " + k.incluye).toLowerCase());
      for (var i = 0; i < palabras.length; i++) if (t.indexOf(palabras[i]) < 0) return false;
      return true;
    });
    combos.forEach(function (k) { cg.appendChild(tarjetaCombo(k)); });
    cs.hidden = !combos.length;

    grid.hidden = FILTRO === "Combos";
    if (!lista.length && !combos.length) {
      grid.hidden = false;
      var vacio = el("div", "cat-vacio");
      vacio.appendChild(el("p", null, q ? "No encontramos \u201c" + Q.trim() + "\u201d en el catálogo." : "No hay productos con estos filtros por ahora."));
      var a = el("a", "btn", "Preguntar por WhatsApp");
      a.href = waLink("Hola, vi el catálogo de su página web y busco: " + (Q.trim() || FILTRO));
      a.target = "_blank"; a.rel = "noopener"; a.setAttribute("data-wa", "catalogo_sin_resultados");
      vacio.appendChild(a);
      grid.appendChild(vacio);
    }
  }

  /* ---------- pedido ---------- */
  function itemDe(id) {
    if (id.indexOf("combo:") === 0) {
      for (var i = 0; i < DATA.combos.length; i++) if (DATA.combos[i].id === id) return { id: id, nombre: DATA.combos[i].nombre, precio: DATA.combos[i].precio };
      return null;
    }
    var p = IDX[id];
    return p && p.precio ? { id: id, nombre: nombreItem(p), precio: p.precio, pedido: p.estado === "Bajo pedido" } : null;
  }
  function nombreItem(p) {
    return [p.marca, p.nombre, p.pres].filter(Boolean).join(" ") + (p.sabor ? " (" + p.sabor + ")" : "");
  }
  // Folio corto para identificar el pedido en el chat (sin letras que se confunden: 0/O, 1/I/L)
  function nuevoFolio() {
    var c = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", s = "";
    for (var i = 0; i < 4; i++) s += c.charAt(Math.floor(Math.random() * c.length));
    return s;
  }
  var FOLIO = nuevoFolio();
  // Código con el que el dueño busca el producto (los combos no tienen)
  function codigoItem(id) {
    if (id.indexOf("combo:") === 0) return "";
    return id.indexOf("p:") === 0 ? id.slice(2) : id;
  }
  function waLink(msg) { return "https://wa.me/" + WA + "?text=" + encodeURIComponent(msg); }

  function agregar(id) {
    cart[id] = Math.min(MAX_QTY, (cart[id] || 0) + 1);
    guardarCart();
  }
  function cambiar(id, d) {
    var q = (cart[id] || 0) + d;
    if (q <= 0) delete cart[id]; else cart[id] = Math.min(MAX_QTY, q);
    guardarCart();
    refrescarTarjetas();
  }
  function refrescarTarjetas() {
    document.querySelectorAll(".cat-card").forEach(function (c) { if (c._pintar) c._pintar(); });
  }

  function guardarCart() {
    // Quita lo que ya no existe en el catálogo (o se quedó sin precio)
    var items = [];
    Object.keys(cart).forEach(function (id) {
      var q = Math.floor(Number(cart[id]));
      var it = DATA ? itemDe(id) : null;
      if (!(q > 0)) { delete cart[id]; return; }
      if (!it) { if (LISTO) delete cart[id]; return; } // el catálogo completo aún carga: no borrar
      cart[id] = Math.min(MAX_QTY, q);
      it.q = cart[id];
      items.push(it);
    });
    lsSet(CART_KEY, cart);
    pintarCart(items);
  }

  function pintarCart(items) {
    var n = 0, total = 0;
    items.forEach(function (it) { n += it.q; total += it.q * it.precio; });
    $("cart-bar").hidden = n === 0;
    $("fab-wa").hidden = n > 0;
    $("cart-count").textContent = n;
    $("cart-open").setAttribute("aria-label", "Ver mi pedido: " + plural(n, "pieza", "piezas") + ", total " + money(total));
    $("cart-total").textContent = money(total);
    $("cart-sum").textContent = money(total);

    var ul = $("cart-list");
    ul.textContent = "";
    items.forEach(function (it) {
      var li = el("li", "cart-item");
      var info = el("div", "cart-info");
      info.appendChild(el("span", "cart-nombre", it.nombre));
      info.appendChild(el("span", "cart-precio", money(it.precio) + " c/u"));
      li.appendChild(info);
      var qty = el("div", "cart-qty");
      var menos = el("button", null, "−"); menos.type = "button"; menos.setAttribute("aria-label", "Quitar uno: " + it.nombre);
      var mas = el("button", null, "+"); mas.type = "button"; mas.setAttribute("aria-label", "Agregar uno: " + it.nombre);
      mas.disabled = it.q >= MAX_QTY;
      menos.addEventListener("click", function () { cambiar(it.id, -1); });
      mas.addEventListener("click", function () { cambiar(it.id, 1); });
      qty.appendChild(menos); qty.appendChild(el("b", null, String(it.q))); qty.appendChild(mas);
      li.appendChild(qty);
      ul.appendChild(li);
    });
    if (!items.length) ul.appendChild(el("li", "cart-vacio", "Tu pedido está vacío."));

    var hayPedido = items.some(function (it) { return it.pedido; });
    if (!items.length) FOLIO = nuevoFolio(); // pedido nuevo, folio nuevo
    var lineas = items.map(function (it, i) {
      var cod = codigoItem(it.id);
      return (i + 1) + ". " + it.q + " × " + it.nombre + (it.pedido && !SOLO_PROVEEDOR ? " [bajo pedido]" : "") +
        " — " + money(it.q * it.precio) + (cod ? "\n    Código: " + cod : "");
    });
    var msg = "🧾 *Pedido web #" + FOLIO + "*  (" + new Date().toLocaleDateString("es-MX") + ")\n\n" +
      lineas.join("\n") +
      "\n\n*Piezas:* " + n + "\n*Total estimado:* " + money(total) +
      "\n\n¿Me confirman disponibilidad y entrega?";
    var notaPed = $("cart-pedido");
    if (notaPed) {
      notaPed.hidden = !hayPedido;
      notaPed.textContent = hayPedido ? "Los productos bajo pedido llegan en " + ((PROV && PROV.dias) || "10–12 días") + " y se apartan con " + ((PROV && PROV.anticipo) || "50%") + " de anticipo." : "";
    }
    var send = $("cart-send");
    send.href = waLink(msg);
    send.classList.toggle("deshabilitado", !items.length);
    send.setAttribute("aria-disabled", String(!items.length));
    if (!items.length) cerrarCart();
  }

  function abrirCart() {
    var d = $("cart");
    if (typeof d.showModal === "function") { if (!d.open) d.showModal(); }
    else d.setAttribute("open", "");
  }
  function cerrarCart() {
    var d = $("cart");
    if (typeof d.close === "function" && d.open) d.close();
    else d.removeAttribute("open");
  }


  /* Datos estructurados con los precios en vivo (Google ejecuta JavaScript y los lee) */
  var DISP = { "Disponible": "InStock", "Últimas piezas": "LimitedAvailability", "En tienda": "InStoreOnly", "Bajo pedido": "BackOrder" };
  function schemaEnVivo() {
    try {
      var items = [];
      DATA.productos.forEach(function (p) {
        if (!p.precio || p.prov) return;
        var prod = {
          "@type": "Product",
          name: [p.marca, p.nombre, p.pres].filter(Boolean).join(" ") + (p.sabor ? " sabor " + p.sabor : ""),
          sku: p.sku,
          category: p.cat,
          offers: { "@type": "Offer", price: String(p.precio), priceCurrency: "MXN", availability: "https://schema.org/" + DISP[p.estado], url: "https://ambsuplementos.com/catalogo/", seller: { "@id": "https://ambsuplementos.com/#negocio" } }
        };
        if (p.marca) prod.brand = { "@type": "Brand", name: p.marca };
        if (/^https:/.test(p.foto)) prod.image = p.foto;
        items.push({ "@type": "ListItem", position: items.length + 1, item: prod });
      });
      var s = $("cat-schema");
      if (!s) { s = document.createElement("script"); s.type = "application/ld+json"; s.id = "cat-schema"; document.head.appendChild(s); }
      s.textContent = JSON.stringify({ "@context": "https://schema.org", "@type": "ItemList", name: "Catálogo AMB Mind and Body", itemListElement: items });
    } catch (e) { /* nunca romper la página por esto */ }
  }

  /* ---------- arranque ---------- */
  function plural(n, uno, varios) { return n + " " + (n === 1 ? uno : varios); }
  function estado(msg) { $("cat-estado").textContent = msg; }

  function fechaBonita(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    try { return d.toLocaleDateString("es-MX", { day: "numeric", month: "long" }); } catch (e) { return ""; }
  }

  function error() {
    var grid = $("cat-grid");
    if (grid.querySelector("article.cat-card")) {
      // La página ya trae los productos de la última publicación: se quedan, sin carrito.
      grid.removeAttribute("aria-busy");
      estado("No pudimos cargar los precios en vivo. Estos son los de la última actualización; confírmalos por WhatsApp.");
      return;
    }
    grid.textContent = "";
    grid.removeAttribute("aria-busy");
    $("cat-chips").textContent = "";
    estado("");
    var box = el("div", "cat-vacio");
    box.appendChild(el("p", null, "No pudimos cargar el catálogo en este momento."));
    var a = el("a", "btn", "Pedir la lista por WhatsApp");
    a.href = waLink("Hola, vi su página web y quiero la lista de precios.");
    a.target = "_blank"; a.rel = "noopener"; a.setAttribute("data-wa", "catalogo_error");
    box.appendChild(a);
    var r = el("button", "btn ghost", "Reintentar");
    r.type = "button";
    r.addEventListener("click", function () { location.reload(); });
    box.appendChild(r);
    grid.appendChild(box);
  }

  function iniciar() {
    $("cart-open").addEventListener("click", abrirCart);
    $("cart-close").addEventListener("click", cerrarCart);
    $("cart").addEventListener("click", function (e) { if (e.target === this) cerrarCart(); });
    $("cart-clear").addEventListener("click", function () { cart = {}; guardarCart(); refrescarTarjetas(); });
    $("cart-send").addEventListener("click", function (e) {
      if (this.getAttribute("aria-disabled") === "true") { e.preventDefault(); return; }
      track("catalogo_pedido", { piezas: Number($("cart-count").textContent) || 0 });
    });
    var selMarca = $("cat-marca");
    if (selMarca) selMarca.addEventListener("change", function () { MARCA = this.value; if (DATA) pintarGrid(); });
    var inm = $("cat-inmediata");
    if (inm) inm.addEventListener("click", function () { INMEDIATA = !INMEDIATA; this.setAttribute("aria-pressed", String(INMEDIATA)); if (DATA) pintarGrid(); });
    var mas = $("cat-mas");
    if (mas) mas.addEventListener("click", function () {
      var antes = document.querySelectorAll("#cat-grid .cat-card").length;
      LIMITE += POR_PAGINA * 2;
      pintarGrid(true);
      var nueva = document.querySelectorAll("#cat-grid .cat-card")[antes];
      if (nueva) { var b = nueva.querySelector("button, select"); if (b) b.focus({ preventScroll: true }); }
    });
    var qTimer;
    $("cat-q").addEventListener("input", function () {
      var v = this.value;
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { Q = v; if (DATA) pintarGrid(); }, 150);
    });

    var bodega = null;
    function armar() {
      var base = bodega ? bodega.data : { productos: [], combos: [], actualizado: "" };
      DATA = { productos: base.productos.concat(PROV ? PROV.productos : []), combos: base.combos, actualizado: base.actualizado };
      IDX = {};
      DATA.productos.forEach(function (p) { IDX[p.sku] = p; });
      GRUPOS = agrupar(DATA.productos);
      chips();
      pintarGrid();
      guardarCart();
    }
    function textoEstado(origenProv) {
      var nb = GRUPOS.filter(function (g) { return g.mejor < ORDEN_ESTADO["Bajo pedido"]; }).length;
      var np = GRUPOS.length - nb;
      var f = fechaBonita((PROV && PROV.actualizado) || DATA.actualizado);
      var partes = [];
      if (nb) partes.push(plural(nb, "producto", "productos") + " con entrega inmediata");
      if (np) partes.push(nb ? np.toLocaleString("es-MX") + " más bajo pedido" : np.toLocaleString("es-MX") + " productos · llegan en " + ((PROV && PROV.dias) || "10–12 días"));
      var t = partes.join(" y ") + (DATA.combos.length ? " · " + plural(DATA.combos.length, "combo", "combos") : "") + (f ? " · precios del " + f : "") + ".";
      if ((bodega && bodega.origen === "cache") || origenProv === "cache") t += " Sin conexión: es la última lista guardada; confirma precios por WhatsApp.";
      return t;
    }
    // El catálogo es solo la lista del proveedor (el inventario propio ya no se muestra aquí)
    Promise.resolve(SOLO_PROVEEDOR ? null : cargar().then(function (r) { return r; }, function () { return null; })).then(function (r) { bodega = r; }).then(function () {
      if (bodega) {
        armar();
        if (bodega.origen === "vivo") schemaEnVivo();
        estado(textoEstado() + " Cargando el catálogo completo…");
      }
      return cargarProveedor().then(function (r) { PROV = r.data; return r.origen; }, function () { return null; });
    }).then(function (origenProv) {
      LISTO = true;
      if (!bodega && !PROV) { error(); return; }
      armar();
      estado(textoEstado(origenProv) + (PROV ? "" : " No pudimos cargar el catálogo completo; inténtalo más tarde."));
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
