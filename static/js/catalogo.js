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
  // Piezas con detalle (bolsa rota, golpe, por caducar; y la categoría "Outlet" del proveedor).
  // true: se ven aparte en la sección Outlet, con el detalle escrito y sin contar para el "Desde".
  // false: no se muestran en la página.
  var MOSTRAR_OUTLET = true;
  var CATS_OCULTAS = MOSTRAR_OUTLET ? /^$/ : /^outlet$/i;
  var WA = "528683627506";
  var CACHE_KEY = "amb_catalogo_v1";
  var CART_KEY = "amb_pedido_v1";
  var TIMEOUT_MS = 9000;
  var MAX_QTY = 20;

  var ORDEN_ESTADO = { "Disponible": 0, "Últimas piezas": 1, "En tienda": 2, "Bajo pedido": 3 };
  var DESTACADOS = "Destacados";
  var OFERTAS = "Ofertas";
  // Nombres cortos en las pestañas (la categoría completa queda en aria-label)
  var ETIQUETA_CAT = { "Vitaminas y salud": "Salud", "Snacks y bebidas": "Snacks", "Aminoácidos": "Aminos" };
  // Marcas que salen primero en Destacados y en las recomendaciones
  var MARCAS_TOP = ["Raw Nutrition", "Dymatize", "Optimum Nutrition", "Ghost", "Cellucor", "BHP", "Dragon Pharma", "Mutant", "Insane Labz", "MuscleTech", "Blackbear", "Bucked Up", "Ronnie Coleman", "Universal Nutrition"];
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
    if (/^\/static\/img\/productos\/[\w.-]+\.(webp|jpe?g|png)$/i.test(v)) return v;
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
  var FOTOS_LOCALES = {}; // código → foto de ese sabor/tamaño (GitHub o link del Excel)
  var FOTOS_LINEA = {};   // "marca|producto" → foto general de la línea
  var MOSTRAR = null;     // productos elegidos para la página ("marca|producto"); null = se muestra todo
  var OCULTOS = [];
  var COMBOS_MARCA = [];  // combos de una sola marca (content/combos.json)       // el resto de la lista del proveedor: no se muestra, pero se ofrece por WhatsApp al buscarlo
  /*
   * Cada sabor y tamaño usa su propia foto. Si no la tiene, se usa (en este orden):
   * la de otro tamaño del mismo sabor → la de otro sabor del mismo tamaño → la general de la línea.
   * Así, al cambiar de sabor o tamaño en la tarjeta o en la ficha, cambia la foto.
   */
  function fotosPorLinea(P) {
    var porSabor = {}, porPres = {}, porLinea = {};
    function lin(p) { return (p.marca + "|" + p.nombre).toLowerCase(); }
    P.forEach(function (p) {
      if (!p.foto) return;
      var k = lin(p);
      if (p.sabor && !porSabor[k + "|" + p.sabor.toLowerCase()]) porSabor[k + "|" + p.sabor.toLowerCase()] = p.foto;
      if (p.pres && !porPres[k + "|" + p.pres.toLowerCase()]) porPres[k + "|" + p.pres.toLowerCase()] = p.foto;
      if (!porLinea[k]) porLinea[k] = p.foto;
    });
    P.forEach(function (p) {
      if (p.foto) return;
      var k = lin(p);
      p.foto = (p.sabor && porSabor[k + "|" + p.sabor.toLowerCase()]) || (p.pres && porPres[k + "|" + p.pres.toLowerCase()]) || foto(FOTOS_LINEA[k]) || porLinea[k] || "";
    });
  }
  // Líneas que no se venden ni se ofrecen al buscarlas. Black Viper: su fórmula lleva efedra y yohimbe, no permitidos en suplementos en México
  var LINEAS_FUERA = ["dragon pharma|black viper"];
  // Productos que el proveedor manda en una categoría que no es ("marca|producto" → categoría de la página)
  var CAT_FIJA = {
    "ghost|whey protein": "Proteínas", "ghost|vegan protein": "Proteínas", "dymatize|iso 100": "Proteínas", "bsn|syntha-6": "Proteínas",
    "blackbear|zero protein": "Proteínas", "dragon pharma|isophorm": "Proteínas", "raw nutrition|cbum itholate": "Proteínas",
    "optimum nutrition|100% whey gold std": "Proteínas", "musclemeds|carnivor": "Proteínas", "musclemeds|carnivor lean meal": "Proteínas",
    "mutant|creakong": "Creatinas", "mutant|creakong cx8": "Creatinas", "insane labz|insane cutz": "Quemadores",
    "insane labz|insane brainz": "Vitaminas y salud", "raw nutrition|my cookie dealer": "Snacks y bebidas"
  };
  // Bebidas listas y galletas: el proveedor las vende por paquete; se dice en la presentación para que no parezca precio por pieza
  function presDe(marca, nombre, pres, precio) {
    var t = pres ? " · " + pres : "";
    if (/^my cookie dealer$/i.test(nombre)) return (precio > 300 ? "Caja de 12" : "1 galleta") + t;
    if (!/\brtd\b/i.test(nombre) || /pack|paquete/i.test(pres)) return pres;
    // Confirmado en la lista del proveedor (12PK). Los demás dicen solo "Paquete" hasta saber cuántas piezas traen.
    var doce = /^(cellucor\|c4 (energy|smart.*|clear protein)|ghost\|energy|raw nutrition\|bum (energy|thavage)) rtd$/i.test(marca + "|" + nombre);
    return (doce ? "12 piezas" : "Paquete") + t;
  }
  // Nombre para mostrar: la lista del proveedor viene abreviada ("Gold Std", "PWO"). Solo cambia lo que se lee en la página;
  // el pedido, los códigos y las claves "marca|producto" siguen usando el nombre original. La usa también scripts/build-catalogo.js.
  function bonito(marca, nombre) {
    var n = String(nombre || "");
    if (/^bucked up$/i.test(marca)) n = n.replace(/^up\s+/i, "");
    [[/\bgold std\b/i, "Gold Standard"], [/\bpre-work(out)?\b/i, "Pre-Workout"], [/\bpwo\b/i, "Pre-Workout"], [/\bcbum\b/i, "CBUM"], [/\bbcaa\b/i, "BCAA"],
      [/\bwoke af\b/i, "Woke AF"], [/\bbamf\b/i, "BAMF"], [/\bevp\b/i, "EVP"], [/\bxl\b/i, "XL"], [/\bcla\b/i, "CLA"], [/\brtd\b/i, "(lista para tomar)"], [/\bhmb\b/i, "HMB"], [/\batp\b/i, "ATP"],
      [/\bcolageno\b/gi, "Colágeno"], [/\bpeptidos\b/gi, "Péptidos"], [/\s*\+\s*/g, " + "], [/\bunflavored\b/i, "sin sabor"], [/\bfunnel clasic\b/i, "Funnel Classic"]
    ].forEach(function (r) { n = n.replace(r[0], r[1]); });
    return n.trim();
  }
  // Errores de dedo en los sabores de la lista del proveedor (solo cambia lo que se lee; el código es el mismo)
  var ERRATAS = [[/sheer ?bet/gi, "Sherbet"], [/\bshort cake\b/gi, "Shortcake"], [/\bmapple\b/gi, "Maple"], [/\bstrawbery\b/gi, "Strawberry"], [/\bcapuccino\b/gi, "Cappuccino"], [/´/g, "'"], [/\bcoffe\b/gi, "Coffee"],
    [/\bpupm n\b/gi, "Pump N"], [/\bwharheads\b/gi, "Warheads"], [/\bstufff\b/gi, "Stuff"], [/\blimade\b/gi, "Limeade"], [/\bmagnecio\b/gi, "Magnesio"], [/^\/\s*/, ""]];
  function sinErratas(s) { ERRATAS.forEach(function (e) { s = s.replace(e[0], e[1]); }); return s; }
  function limpiarProveedor(meta, filas) {
    var dias = txt(meta.dias, 40) || "10–12 días";
    var P = [], vistos = {};
    filas.forEach(function (f) {
      if (!Array.isArray(f) || CATS_OCULTAS.test(txt(f[3], 40))) return;
      var codigo = txt(f[0], 40), nombre = txt(f[2], 140), precio = num(f[4]);
      if (!codigo || !nombre || !precio) return;
      if (LINEAS_FUERA.indexOf((txt(f[1], 60) + "|" + nombre).toLowerCase()) >= 0) return;
      var sku = "p:" + codigo;
      if (vistos[sku]) return;
      vistos[sku] = 1;
      P.push({
        sku: sku, prov: true,
        marca: txt(f[1], 60), nombre: nombre, cat: (!/^outlet$/i.test(txt(f[3], 40)) && CAT_FIJA[(txt(f[1], 60) + "|" + nombre).toLowerCase()]) || txt(f[3], 40) || "Otros",
        precio: precio, pres: presDe(txt(f[1], 60), nombre, txt(f[5], 60), precio),
        sabor: /^s\/?s$|^sin sabor$/i.test(txt(f[6], 80)) ? "" : sinErratas(txt(f[6], 80)),
        nota: txt(f[7], 120), antesFila: num(f[9]),
        estado: "Bajo pedido", donde: "Llega en " + dias, foto: foto(FOTOS_LOCALES[codigo]) || foto(f[8])
      });
      var q = P[P.length - 1], o = outletDe(q.sabor);
      if (o && !MOSTRAR_OUTLET) { P.pop(); return; }
      if (RE_NO_VENDER.test(q.sabor)) { P.pop(); return; } // ver RE_NO_VENDER
      if (o) { q.outlet = o.detalle; q.sabor = (o.sabor ? o.sabor + " · " : "") + "Outlet (" + o.detalle + ")"; }
      else if (/^outlet$/i.test(q.cat)) q.outlet = "pieza con detalle";
    });
    P = unirOfertas(P);
    fotosPorLinea(P);
    return { productos: P, dias: dias, anticipo: txt(meta.anticipo, 10) || "50%", actualizado: txt(meta.actualizado, 40) };
  }
  // El proveedor manda algunos sabores dos veces: precio normal y *OFERTA*. Queda uno solo (el más barato)
  // y, si es oferta, guarda el precio normal para mostrarlo tachado.
  var RE_OFERTA = /oferta|rebajad/i;
  function unirOfertas(P) {
    var mejor = {}, caro = {}, orden = [];
    P.forEach(function (p) {
      p.oferta = RE_OFERTA.test(p.nota || "");
      var k = (p.marca + "|" + p.nombre + "|" + p.pres + "|" + p.sabor + "|" + (p.outlet ? 1 : 0)).toLowerCase();
      if (!mejor[k]) { mejor[k] = p; caro[k] = p.precio; orden.push(k); return; }
      if (p.precio > caro[k]) caro[k] = p.precio;
      if (p.precio < mejor[k].precio) mejor[k] = p;
    });
    return orden.map(function (k) {
      var p = mejor[k];
      // AMB Control ya manda un solo renglón por sabor con su precio normal en la columna 10; si no, se toma del renglón repetido
      var normal = Math.max(caro[k], p.antesFila || 0);
      if (p.oferta && normal > p.precio) p.antes = normal;
      else p.oferta = false; // "Oferta" solo si hay un precio anterior que enseñar
      return p;
    });
  }
  function cargarFotosLocales() {
    return fetch("/static/img/productos/index.json", { cache: "no-cache" })
      .then(function (r) { ponerReloj(r); return r.ok ? r.json() : {}; })
      .then(function (m) {
        if (!m || typeof m !== "object" || Array.isArray(m)) return;
        if (m.productos || m.lineas) {
          FOTOS_LOCALES = m.productos && typeof m.productos === "object" ? m.productos : {};
          var L = m.lineas && typeof m.lineas === "object" ? m.lineas : {};
          FOTOS_LINEA = {};
          Object.keys(L).forEach(function (k) { FOTOS_LINEA[k.toLowerCase()] = L[k]; });
          if (Array.isArray(m.combos)) COMBOS_MARCA = m.combos;
          if (Array.isArray(m.mostrar) && m.mostrar.length) {
            MOSTRAR = {};
            m.mostrar.forEach(function (k) { MOSTRAR[String(k).toLowerCase()] = 1; });
          }
        } else FOTOS_LOCALES = m; // formato anterior
      })
      .catch(function () { /* sin fotos locales: no pasa nada */ });
  }
  function cargarProveedor() {
    return cargarFotosLocales().then(function () { return getDoc("proveedor"); }).then(function (doc) {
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
      // Una tarjeta por producto: tamaños y sabores van dentro (1 lb, 5 lb… · fresa, vainilla…)
      var k = (p.marca + "|" + p.nombre).toLowerCase();
      if (p.prov) k = "p|" + k; // lo del proveedor no se mezcla con lo que hay en bodega
      if (p.outlet) k = "o|" + k; // piezas con detalle: tarjeta aparte en Outlet (no cuentan para el "Desde")
      if (!grupos[k]) { grupos[k] = { key: k, cat: p.outlet ? "Outlet" : p.cat, marca: p.marca, nombre: p.nombre, pres: p.pres, outlet: !!p.outlet, vars: [] }; orden.push(k); }
      grupos[k].vars.push(p);
    });
    return orden.map(function (k) {
      var g = grupos[k];
      // tamaños del más barato al más caro; dentro de cada tamaño, sabores en orden alfabético
      var minPres = {};
      g.vars.forEach(function (v) { if (!(v.pres in minPres) || (v.precio && v.precio < minPres[v.pres])) minPres[v.pres] = v.precio || 1e9; });
      g.vars.sort(function (a, b) { return (ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]) || (minPres[a.pres] - minPres[b.pres]) || a.pres.localeCompare(b.pres, "es") || a.sabor.localeCompare(b.sabor, "es"); });
      g.presList = Object.keys(minPres).sort(function (a, b) { return minPres[a] - minPres[b]; });
      g.pres = g.presList.length === 1 ? g.presList[0] : "";
      var precios = g.vars.map(function (v) { return v.precio; }).filter(Boolean);
      g.desde = precios.length ? Math.min.apply(null, precios) : 0;
      g.varios = precios.some(function (x) { return x !== g.desde; });
      g.oferta = g.vars.some(function (v) { return v.oferta; });
      g.ahorro = Math.max.apply(null, g.vars.map(function (v) { return v.antes ? v.antes - v.precio : 0; }).concat(0));
      g.mejor = ORDEN_ESTADO[g.vars[0].estado];
      g.conFoto = g.vars.some(function (v) { return v.foto; }) ? 0 : 1;
      g.top = MARCAS_TOP.indexOf(g.marca); if (g.top < 0) g.top = 99;
      g.linea = (g.marca + "|" + g.nombre).toLowerCase();
      g.texto = textoBusqueda(g.marca + " " + g.nombre + " " + bonito(g.marca, g.nombre) + " " + g.presList.join(" ") + " " + g.cat + " " + g.vars.map(function (v) { return v.sabor + " " + (v.nota || ""); }).join(" "));
      g.objetivos = objetivosDe(g);
      return g;
    }).sort(function (a, b) {
      var ca = ORDEN_CAT.indexOf(a.cat), cb = ORDEN_CAT.indexOf(b.cat);
      if (ca < 0) ca = 99; if (cb < 0) cb = 99;
      // dentro de cada categoría, primero las marcas más conocidas (MARCAS_TOP)
      return (a.mejor - b.mejor) || (a.conFoto - b.conFoto) || (ca - cb) || (a.top - b.top) || a.marca.localeCompare(b.marca, "es") || a.nombre.localeCompare(b.nombre, "es");
    });
  }

  function sinAcentos(s) { return s.normalize ? s.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : s; }

  /* ---------- buscador: otras formas de escribir lo mismo ---------- */
  // Si el texto del producto coincide con lo de la izquierda, también se encuentra con las palabras de la derecha
  var ALIAS = [
    [/gold std/, "gold standard"],
    [/\bmass\b|gainer/, "ganador de peso ganar masa volumen subir"],
    [/she fit|wom[ae]n|mujer|inositol|up babe/, "mujer mujeres dama femenino"],
    [/preentreno|pre-?work|\bpwo\b/, "pre entreno pre-entreno preworkout pre workout"],
    [/quemador/, "quemador de grasa"],
    [/cbum/, "chris bumstead"],
    [/protein/, "proteina"],
    [/creatine/, "creatina"]
  ];
  var RE_VACIAS = /^(de|del|la|el|los|las|para|con|y|un|una)$/;
  function textoBusqueda(s) {
    var t = sinAcentos(String(s).toLowerCase());
    ALIAS.forEach(function (a) { if (a[0].test(t)) t += " " + a[1]; });
    return t + " " + t.replace(/[^a-z0-9]+/g, ""); // al final va todo pegado: "iso100" encuentra "ISO 100"
  }
  function palabrasDe(q) {
    var p = sinAcentos(String(q).toLowerCase().trim()).split(/\s+/).filter(Boolean), utiles = p.filter(function (x) { return !RE_VACIAS.test(x); });
    return utiles.length ? utiles : p;
  }
  // Letras de diferencia entre dos palabras (se detiene al pasar de max)
  function distancia(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var ant = [], i, j;
    for (j = 0; j <= b.length; j++) ant[j] = j;
    for (i = 1; i <= a.length; i++) {
      var fila = [i];
      for (j = 1; j <= b.length; j++) fila[j] = Math.min(ant[j] + 1, fila[j - 1] + 1, ant[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      ant = fila;
    }
    return ant[b.length];
  }
  // parecido = true acepta errores de dedo ("dimatize", "psicotic"); solo se usa si la búsqueda normal no encuentra nada
  function coincide(texto, palabras, parecido) {
    return palabras.every(function (p) {
      if (texto.indexOf(p) >= 0) return true;
      if (!parecido || p.length < 5) return false;
      var max = p.length >= 7 ? 2 : 1;
      return texto.split(/[^a-z0-9]+/).some(function (t) { return t.charAt(0) === p.charAt(0) && distancia(p, t, max) <= max; });
    });
  }

  /* ---------- objetivos: para qué lo busca el cliente ---------- */
  // Se decide por la categoría y el nombre del producto; no promete resultados. "id" es lo que va en la dirección (?obj=musculo).
  var RE_PESO = /\bmass\b|gainer|full carb/i, RE_AISLADA = /\biso|itholate|clear|hydro whey/i, RE_MUJER = /she fit|wom[ae]n|mujer|inositol|up babe/i;
  var OBJETIVOS = [
    { id: "musculo", nombre: "Ganar músculo", va: function (g) { return (g.cat === "Proteínas" && !RE_PESO.test(g.nombre)) || g.cat === "Creatinas"; } },
    { id: "peso", nombre: "Subir de peso", va: function (g) { return g.cat === "Proteínas" && RE_PESO.test(g.nombre); } },
    { id: "energia", nombre: "Energía para entrenar", va: function (g) { return (g.cat === "Preentrenos" && !/stim free/i.test(g.nombre)) || /energy.* rtd/i.test(g.nombre); } },
    { id: "definicion", nombre: "Definición", va: function (g) { return g.cat === "Quemadores" || (g.cat === "Proteínas" && RE_AISLADA.test(g.nombre)); } },
    { id: "recuperacion", nombre: "Hidratación y recuperación", va: function (g) { return g.cat === "Aminoácidos"; } },
    { id: "mujer", nombre: "Línea mujer", va: function (g) { return RE_MUJER.test(g.nombre); } },
    { id: "salud", nombre: "Salud y bienestar", va: function (g) { return g.cat === "Vitaminas y salud"; } }
  ];
  function objetivosDe(g) { return OBJETIVOS.filter(function (o) { return o.va(g); }).map(function (o) { return o.id; }); }
  var PRECIOS = [["0-400", "Hasta $400"], ["400-700", "$400 a $700"], ["700-1000", "$700 a $1,000"], ["1000-", "Más de $1,000"]];
  function enPrecio(n) { if (!PRECIO) return true; var r = PRECIO.split("-"); return n >= Number(r[0]) && (!r[1] || n <= Number(r[1])); }
  var ORDENES = [["", "Recomendados"], ["precio", "Menor precio"], ["-precio", "Mayor precio"], ["ahorro", "Mayor ahorro"]];
  var OBJ = "", PRECIO = "", DISP = "", ORDEN = "";
  function valido(lista, v) { return lista.some(function (x) { return (x.id || x[0]) === v; }) ? v : ""; }

  /* ---------- estado de la página ---------- */
  var DATA = null, GRUPOS = [], IDX = {}, FILTRO = "Todos", Q = "", MARCA = "", INMEDIATA = false, LIMITE = POR_PAGINA, LISTO = false, PROV = null;
  var cart = lsGet(CART_KEY) || {};
  if (typeof cart !== "object" || Array.isArray(cart)) cart = {};

  // Piezas con detalle (bolsa rota, golpe, por caducar): van a Outlet con el detalle a la vista
  var RE_NO_VENDER = /quemad|abiert|s\/cad|sell?o int\b|bolsa (poco )?rota/i; // quemado, abierto, bolsa rota, sin fecha de caducidad o con el sello interior roto
  var RE_DEFECTO = /golpe|rot[ao]s?\b|sin sello|abiert|\bcad\.?\s*\d/i;
  var RE_CORTE = /\s*\b(bolsa|bote|caja|tapa|sello|sin sello|etiq\w*|poco|golpead\w*|rot[ao]s?|abiert\w*|cad\.?\s*\d)/i;
  function outletDe(sabor) {
    if (!sabor || !RE_DEFECTO.test(sabor)) return null;
    var m = RE_CORTE.exec(sabor); if (!m) return null;
    var limpio = sabor.slice(0, m.index).replace(/[\s\-·,]+$/, "");
    var det = sabor.slice(m.index).trim().toLowerCase()
      .replace(/\bcad\.?\s*(\d)/g, "caduca $1").replace(/\betiq\b\.?/g, "etiqueta").replace(/\bext\b/g, "exterior")
      .replace(/\bint\b/g, "interior").replace(/\bpaq\b/g, "paquete").replace(/\s+y\s+/g, " y ").replace(/\s*-\s*/g, ", ").replace(/\s+/g, " ")
      .replace(/ (caduca)/, ", $1");
    return { sabor: limpio, detalle: det };
  }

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
    // arranca en la opción más barata (el precio que se ve es el "desde")
    var sel = g.vars.filter(function (v) { return v.precio === g.desde; })[0] || g.vars[0];
    // en Ofertas arranca en el sabor con más descuento
    if (FILTRO === OFERTAS && g.oferta) sel = g.vars.filter(function (v) { return v.oferta; }).sort(function (a, b) { return ((b.antes || 0) - b.precio) - ((a.antes || 0) - a.precio); })[0] || sel;
    // Con varias opciones, el cliente elige antes de agregar (en Ofertas ya viene elegido el sabor rebajado que se anuncia)
    var elegido = g.vars.length === 1 || (FILTRO === OFERTAS && sel.oferta);
    var alt = (g.marca ? g.marca + " " : "") + g.nombre;
    var fotoBox = imagen(sel.foto || (g.vars.filter(function (v) { return v.foto; })[0] || {}).foto, g);
    var abrirFoto = el("a", "cat-abrir");
    abrirFoto.href = urlFicha(sel.sku);
    abrirFoto.tabIndex = -1;
    abrirFoto.setAttribute("aria-hidden", "true");
    abrirFoto.appendChild(fotoBox);
    card.appendChild(abrirFoto);

    var body = el("div", "cat-body");
    var top = el("div", "cat-top");
    top.appendChild(el("span", "k", g.marca || g.cat));
    var b = g.outlet ? el("span", "cat-badge warn", "Outlet") : sel.oferta ? el("span", "cat-badge oferta", "Oferta") : badge(sel.estado); top.appendChild(b);
    body.appendChild(top);
    var h3 = el("h3"), aNom = el("a", "cat-nombre", bonito(g.marca, g.nombre));
    aNom.href = urlFicha(sel.sku);
    h3.appendChild(aNom);
    body.appendChild(h3);
    function verFicha(e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return; // abrir en pestaña nueva
      e.preventDefault();
      abrirFicha(sel.sku, false, false, !elegido);
    }
    abrirFoto.addEventListener("click", verFicha);
    aNom.addEventListener("click", verFicha);

    // presentación y sabor en una sola línea; si hay varios sabores, un menú compacto
    var saborSel = null;
    if (g.vars.length > 1) {
      var lab = el("label", "cat-sabor");
      lab.appendChild(el("span", "sr-only", "Sabor de " + alt));
      saborSel = el("select");
      if (!elegido) {
        var haySabor = g.vars.some(function (x) { return x.sabor !== sel.sabor; }), hayTam = g.presList.length > 1;
        var o0 = el("option", null, "Elige " + (haySabor && hayTam ? "sabor y tamaño" : hayTam ? "tamaño" : "sabor") + "…");
        o0.value = ""; o0.disabled = true; saborSel.appendChild(o0);
      }
      g.vars.forEach(function (v) {
        var o = el("option", null, [v.pres, v.sabor || (g.vars.some(function (x) { return x.sabor; }) ? "Sin sabor" : "")].filter(Boolean).join(" · ") + (v.estado !== "Disponible" && !(SOLO_PROVEEDOR && v.estado === "Bajo pedido") ? " · " + v.estado : ""));
        o.value = v.sku;
        saborSel.appendChild(o);
      });
      saborSel.value = elegido ? sel.sku : "";
      lab.appendChild(saborSel);
      body.appendChild(lab);
    } else {
      var meta = [sel.pres, sel.sabor].filter(Boolean).join(" · ");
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
      precio.textContent = sel.precio ? (!elegido && g.varios ? "Desde " : "") + money(sel.precio) : "Precio por WhatsApp";
      if (sel.antes) { precio.appendChild(document.createTextNode(" ")); var tach = el("s", null, money(sel.antes)); tach.setAttribute("aria-label", "antes " + money(sel.antes)); precio.appendChild(tach); }
      // La foto puede ser de otro tamaño: el precio siempre dice de cuál es
      if (sel.precio && sel.pres && g.presList.length > 1) precio.appendChild(el("small", "cat-tam", sel.pres));
      precio.classList.toggle("sin-precio", !sel.precio);
      var nb = g.outlet ? el("span", "cat-badge warn", "Outlet") : sel.oferta ? el("span", "cat-badge oferta", "Oferta") : badge(sel.estado); top.replaceChild(nb, top.lastChild);
      if (sel.foto) {
        var img = fotoBox.querySelector("img");
        if (img) { if (img.getAttribute("src") !== sel.foto) img.src = sel.foto; }
        else { var nuevo = imagen(sel.foto, g); abrirFoto.replaceChild(nuevo, fotoBox); fotoBox = nuevo; }
      }
      var q = elegido ? cart[sel.sku] || 0 : 0;
      abrirFoto.href = aNom.href = urlFicha(sel.sku);
      if (!sel.precio) { btn.textContent = "Preguntar"; }
      else { btn.textContent = !elegido ? "Elegir" : q ? "✓ " + q : "Agregar"; }
      btn.classList.toggle("en-pedido", q > 0);
      btn.setAttribute("aria-label", (sel.precio ? "Agregar al pedido: " : "Preguntar precio por WhatsApp: ") + alt + (sel.sabor ? " sabor " + sel.sabor : "") + (q ? " (llevas " + q + ")" : ""));
      if (sel.precio && !elegido) { btn.setAttribute("aria-label", "Elegir opción de " + alt); btn.title = "Elige una opción para agregarla"; return; }
      btn.title = sel.precio ? (q ? "Llevas " + q + " · toca para agregar otro" : "Agregar al pedido") : "Preguntar precio";
    }
    if (saborSel) saborSel.addEventListener("change", function () { if (!IDX[saborSel.value]) return; sel = IDX[saborSel.value]; elegido = true; pintar(); });
    btn.addEventListener("click", function () {
      if (!sel.precio) {
        window.open(waLink("Hola, vi el catálogo de su página web. ¿Qué precio tiene " + nombreItem(sel) + "?"), "_blank", "noopener");
        track("whatsapp_click", { wa_origen: "catalogo_preguntar", link_text: nombreItem(sel), link_url: "wa.me" });
        return;
      }
      if (!elegido) { abrirFicha(sel.sku, false, false, true); return; }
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
    if (k.promo || k.imagen) {
      // Arte del combo hecho en Canva (ya trae nombre, marca, precio y % de descuento); el vertical (promo) va primero
      var arte = el("div", "cat-foto combo-arte" + (k.promo ? " vertical" : ""));
      var ia = el("img"); ia.src = k.promo || k.imagen; ia.alt = k.nombre + ": " + k.incluye; ia.loading = "lazy"; ia.decoding = "async"; ia.width = k.promo ? 810 : 600; ia.height = k.promo ? 1080 : 600;
      ia.onerror = function () { arte.remove(); };
      arte.appendChild(ia); card.appendChild(arte);
    } else if (k.fotos && k.fotos.length) {
      var box = el("div", "cat-foto combo-fotos n" + k.fotos.length);
      box.setAttribute("role", "img"); box.setAttribute("aria-label", k.nombre + ": " + k.incluye);
      k.fotos.forEach(function (f) { var im = el("img"); im.src = f; im.alt = ""; im.loading = "lazy"; im.decoding = "async"; box.appendChild(im); });
      if (k.lista > k.precio) box.appendChild(el("span", "combo-pct", "−" + Math.round((1 - k.precio / k.lista) * 100) + "%"));
      card.appendChild(box);
    } else if (k.foto) card.appendChild(imagen(k.foto, { marca: "Combo AMB", nombre: k.nombre, pres: "" }));
    var body = el("div", "cat-body");
    var top = el("div", "cat-top");
    top.appendChild(el("span", "k", k.marca ? "Combo " + k.marca : "Combo"));
    if (!k.fotos) top.appendChild(badge(/pedido/i.test(k.estado) ? "Bajo pedido" : "Disponible"));
    body.appendChild(top);
    var h3 = el("h3"), lk = el("a", "cat-abrir-txt", k.nombre);
    lk.href = "/catalogo/?combo=" + encodeURIComponent(k.id.replace(/^combo:/, ""));
    lk.addEventListener("click", function (e) { e.preventDefault(); abrirCombo(k.id); });
    h3.appendChild(lk); body.appendChild(h3);
    if (k.incluye) body.appendChild(el("p", "cat-donde", k.incluye));
    var ver = el("button", "cat-ver-combo", "Ver qué incluye →"); ver.type = "button";
    ver.addEventListener("click", function () { abrirCombo(k.id); });
    body.appendChild(ver);
    var fotoBox = card.querySelector(".cat-foto");
    if (fotoBox) { fotoBox.classList.add("cat-abrible"); fotoBox.addEventListener("click", function () { abrirCombo(k.id); }); }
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
      var q = cantCombo(k.id);
      btn.textContent = q ? "✓ " + q : "Agregar combo";
      btn.classList.toggle("en-pedido", q > 0);
      btn.setAttribute("aria-label", "Agregar al pedido: " + k.nombre + (q ? " (llevas " + q + ")" : ""));
    }
    btn.addEventListener("click", function () { agregar(k.id); track("catalogo_agregar", { sku: k.id, producto: k.nombre, precio: k.precio }); pintar(); });
    card._pintar = pintar;
    pintar();
    return card;
  }

  /* ---------- links directos: /catalogo/?cat=Creatinas&marca=Raw Nutrition&q=cbum ---------- */
  var URL_INICIAL = (function () {
    try { var p = new URLSearchParams(location.search); return { cat: p.get("cat") || "", marca: p.get("marca") || "", q: p.get("q") || "", p: p.get("p") || "", combo: p.get("combo") || "",
      obj: p.get("obj") || "", precio: p.get("precio") || "", disp: p.get("disp") || "", orden: p.get("orden") || "", stack: p.has("stack"), pedido: p.has("pedido") }; }
    catch (e) { return { cat: "", marca: "", q: "", p: "", combo: "" }; }
  })();
  var URL_APLICADA = false;
  function clave(s) { return sinAcentos(String(s || "").toLowerCase()).replace(/[^a-z0-9]+/g, ""); }
  function aplicarURL() {
    if (URL_APLICADA) return;
    URL_APLICADA = true;
    if (URL_INICIAL.cat) {
      var c = clave(URL_INICIAL.cat), cats = [DESTACADOS, OFERTAS].concat(GRUPOS.map(function (g) { return g.cat; })).concat(DATA.combos.length ? ["Combos"] : []);
      for (var i = 0; i < cats.length; i++) if (clave(cats[i]) === c) { FILTRO = cats[i]; break; }
    }
    OBJ = valido(OBJETIVOS, URL_INICIAL.obj); PRECIO = valido(PRECIOS, URL_INICIAL.precio); ORDEN = valido(ORDENES, URL_INICIAL.orden);
    DISP = /^(hoy|pedido)$/.test(URL_INICIAL.disp || "") ? URL_INICIAL.disp : "";
    if (URL_INICIAL.marca) {
      var m = clave(URL_INICIAL.marca);
      for (var j = 0; j < GRUPOS.length; j++) if (clave(GRUPOS[j].marca) === m) { MARCA = GRUPOS[j].marca; break; }
    }
    if (URL_INICIAL.q) { Q = URL_INICIAL.q.slice(0, 80); var inp = $("cat-q"); if (inp) inp.value = Q; }
  }
  function escribirURL() {
    if (!URL_APLICADA || !window.history || !history.replaceState) return;
    var p = [];
    if (FILTRO !== "Todos") p.push("cat=" + encodeURIComponent(FILTRO === DESTACADOS ? "destacados" : FILTRO === OFERTAS ? "ofertas" : FILTRO));
    if (MARCA) p.push("marca=" + encodeURIComponent(MARCA));
    if (OBJ) p.push("obj=" + OBJ);
    if (PRECIO) p.push("precio=" + PRECIO);
    if (DISP) p.push("disp=" + DISP);
    if (ORDEN) p.push("orden=" + ORDEN);
    if (Q.trim()) p.push("q=" + encodeURIComponent(Q.trim()));
    if (FICHA_SKU) p.push("p=" + encodeURIComponent(codigoItem(FICHA_SKU)));
    if (COMBO_ID) p.push("combo=" + encodeURIComponent(COMBO_ID.replace(/^combo:/, "")));
    try { history.replaceState(history.state, "", location.pathname + (p.length ? "?" + p.join("&") : "") + location.hash); } catch (e) { /* sin historial: no pasa nada */ }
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
    if (GRUPOS.some(function (g) { return !g.conFoto; })) cats.splice(1, 0, DESTACADOS);
    if (DATA.combos.length) cats.splice(cats.indexOf(DESTACADOS) >= 0 ? cats.indexOf(DESTACADOS) + 1 : 1, 0, "Combos");
    var nOfertas = GRUPOS.filter(function (g) { return g.oferta; }).length;
    if (nOfertas) cats.splice(1, 0, OFERTAS);
    marcas(); filtros();
    if (cats.indexOf(FILTRO) < 0) FILTRO = "Todos";
    cats.forEach(function (c) {
      var b = el("button", "chip cat-chip" + (c === OFERTAS ? " cat-chip-oferta" : ""), ETIQUETA_CAT[c] || c);
      b.type = "button";
      if (ETIQUETA_CAT[c]) b.setAttribute("aria-label", c);
      if (c === OFERTAS) { b.appendChild(el("span", "cat-chip-n", String(nOfertas))); b.setAttribute("aria-label", "Ofertas, " + nOfertas + " productos"); }
      b.setAttribute("aria-pressed", String(c === FILTRO));
      b.addEventListener("click", function () {
        FILTRO = c;
        track("catalogo_categoria", { categoria: c });
        chips();
        pintarGrid();
        if (c === "Combos") { var s = $("combos"); if (s && s.scrollIntoView) s.scrollIntoView({ behavior: "smooth", block: "start" }); }
      });
      box.appendChild(b);
    });
    var activo = box.querySelector('[aria-pressed="true"]');
    if (activo && activo.offsetLeft + activo.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = activo.offsetLeft - 16;
    bordeChips();
  }
  // Desvanecido a la derecha solo cuando hay más pestañas escondidas
  function bordeChips() {
    var box = $("cat-chips"); if (!box) return;
    box.classList.toggle("hay-mas", box.scrollLeft + box.clientWidth < box.scrollWidth - 4);
    box.classList.toggle("hay-antes", box.scrollLeft > 4);
  }

  // Objetivo, precio, disponibilidad y orden. En celular van plegados detrás del botón "Filtros".
  function opciones(id, lista, actual, primera) {
    var s = $(id); if (!s) return;
    s.textContent = "";
    if (primera) { var o0 = el("option", null, primera); o0.value = ""; s.appendChild(o0); }
    lista.forEach(function (x) { var o = el("option", null, x.nombre || x[1]); o.value = x.id || x[0]; s.appendChild(o); });
    s.value = actual;
    s.classList.toggle("activo", !!actual);
  }
  function filtros() {
    opciones("cat-obj", OBJETIVOS.filter(function (o) { return GRUPOS.some(function (g) { return g.objetivos.indexOf(o.id) >= 0; }); }), OBJ, "Objetivo");
    opciones("cat-precio", PRECIOS, PRECIO, "Precio");
    opciones("cat-disp", [["pedido", "Sobre pedido"], ["hoy", "Para llevar hoy"]], DISP, "Disponibilidad");
    opciones("cat-orden", ORDENES, ORDEN);
    var sm = $("cat-marca"); if (sm) sm.classList.toggle("activo", !!MARCA);
    var n = [OBJ, MARCA, PRECIO, DISP].filter(Boolean).length, b = $("cat-filtros-btn"), q = $("cat-quitar");
    if (b) b.textContent = "Filtros" + (n ? " (" + n + ")" : "");
    if (q) q.hidden = !n;
  }
  function quitarFiltros() { OBJ = MARCA = PRECIO = DISP = ""; }
  function iniciarFiltros() {
    [["cat-obj", function (v) { OBJ = v; }], ["cat-precio", function (v) { PRECIO = v; }], ["cat-disp", function (v) { DISP = v; }], ["cat-orden", function (v) { ORDEN = v; }]].forEach(function (x) {
      var s = $(x[0]); if (!s) return;
      s.addEventListener("change", function () {
        x[1](s.value);
        track("catalogo_filtro", { filtro: x[0].slice(4), valor: s.value });
        if (DATA) { filtros(); pintarGrid(); }
      });
    });
    var b = $("cat-filtros-btn"), caja = $("cat-filtros");
    if (b && caja) b.addEventListener("click", function () { var a = caja.classList.toggle("abierto"); b.setAttribute("aria-expanded", String(a)); });
    var q = $("cat-quitar");
    if (q) q.addEventListener("click", function () { quitarFiltros(); chips(); pintarGrid(); });
  }

  function marcas() {
    var sel = $("cat-marca");
    if (!sel) return;
    var cuenta = {};
    GRUPOS.forEach(function (g) { if (g.marca) cuenta[g.marca] = (cuenta[g.marca] || 0) + 1; });
    var lista = Object.keys(cuenta).sort(function (a, b) { return a.localeCompare(b, "es"); });
    if (MARCA && !cuenta[MARCA]) MARCA = "";
    sel.textContent = "";
    var o = el("option", null, window.matchMedia && matchMedia("(max-width: 560px)").matches ? "Marcas" : "Todas las marcas"); o.value = ""; sel.appendChild(o);
    lista.forEach(function (m) { var op = el("option", null, m + " (" + cuenta[m] + ")"); op.value = m; sel.appendChild(op); });
    sel.value = MARCA;
    sel.parentNode.hidden = lista.length < 2;
  }

  function pintarGrid(mantener) {
    var grid = $("cat-grid");
    grid.textContent = "";
    grid.removeAttribute("aria-busy");
    if (!mantener) { LIMITE = POR_PAGINA; escribirURL(); }
    var q = sinAcentos(Q.toLowerCase().trim());
    var palabras = palabrasDe(Q);
    function textoCombo(k) { return k.texto || (k.texto = textoBusqueda(k.nombre + " " + (k.marca || "") + " " + k.incluye)); }
    // Si nada coincide tal cual, se aceptan errores de dedo
    var parecido = palabras.length > 0 && !GRUPOS.concat(OCULTOS).some(function (g) { return coincide(g.texto, palabras); }) && !DATA.combos.some(function (k) { return coincide(textoCombo(k), palabras); });
    var lista = GRUPOS.filter(function (g) {
      if (FILTRO === "Combos") return false;
      if (FILTRO === DESTACADOS) { if (g.conFoto) return false; }
      else if (FILTRO === OFERTAS) { if (!g.oferta) return false; }
      else if (FILTRO !== "Todos" && g.cat !== FILTRO) return false;
      if (MARCA && g.marca !== MARCA) return false;
      if (OBJ && g.objetivos.indexOf(OBJ) < 0) return false;
      if (!enPrecio(g.desde)) return false;
      if (DISP === "hoy" && g.mejor >= ORDEN_ESTADO["Bajo pedido"]) return false;
      if (DISP === "pedido" && g.mejor < ORDEN_ESTADO["Bajo pedido"]) return false;
      if (INMEDIATA && g.mejor >= ORDEN_ESTADO["Bajo pedido"]) return false;
      return coincide(g.texto, palabras, parecido);
    });
    if (FILTRO === OFERTAS) lista.sort(function (a, b) { return (b.ahorro - a.ahorro) || (a.top - b.top); });
    if (FILTRO === DESTACADOS) lista.sort(function (a, b) { return (a.top - b.top) || (ORDEN_CAT.indexOf(a.cat) - ORDEN_CAT.indexOf(b.cat)); });
    if (ORDEN === "precio") lista.sort(function (a, b) { return a.desde - b.desde; });
    if (ORDEN === "-precio") lista.sort(function (a, b) { return b.desde - a.desde; });
    if (ORDEN === "ahorro") lista.sort(function (a, b) { return b.ahorro - a.ahorro; });
    lista.slice(0, LIMITE).forEach(function (g) { grid.appendChild(tarjetaProducto(g)); });
    var mas = $("cat-mas");
    if (mas) {
      var faltan = lista.length - Math.min(LIMITE, lista.length);
      mas.hidden = faltan <= 0;
      mas.textContent = "Ver más productos (" + faltan.toLocaleString("es-MX") + ")";
    }
    var res = $("cat-resultados");
    if (res) res.textContent = lista.length && (Q.trim() || MARCA || OBJ || PRECIO || DISP || FILTRO !== "Todos" || INMEDIATA) ? plural(lista.length, "producto", "productos") + " con estos filtros" : "";

    var cs = $("combos"), cg = $("combo-grid");
    cg.textContent = "";
    var combos = DATA.combos.filter(function (k) {
      if (FILTRO !== "Todos" && FILTRO !== "Combos") return false;
      if (MARCA || OBJ || DISP === "hoy" || !enPrecio(k.precio)) return false;
      return coincide(textoCombo(k), palabras, parecido);
    });
    var todosCombos = combos.length;
    if (FILTRO === "Todos" && !palabras.length && !PRECIO) {
      var dest = combos.filter(function (k) { return k.destacado; });
      if (dest.length) combos = dest;
    }
    combos.forEach(function (k) { cg.appendChild(tarjetaCombo(k)); });
    if (combos.length < todosCombos) {
      var ver = el("button", "cat-mas combo-ver", "Ver los " + todosCombos + " combos →"); ver.type = "button";
      ver.addEventListener("click", function () { FILTRO = "Combos"; chips(); pintarGrid(); var s = $("combos"); if (s && s.scrollIntoView) s.scrollIntoView({ behavior: "smooth", block: "start" }); });
      cg.appendChild(ver);
    }
    cs.hidden = !combos.length;

    grid.hidden = FILTRO === "Combos";
    // ¿Lo que busca está en la lista completa del proveedor aunque no se muestre? Se lo ofrecemos.
    var extra = !palabras.length ? [] : OCULTOS.filter(function (g) {
      return coincide(g.texto, palabras, parecido);
    });
    if (extra.length && lista.length) {
      var aviso = el("div", "cat-extra");
      aviso.appendChild(el("p", null, "¿Buscas otra versión? Conseguimos " + plural(extra.length, "producto más", "productos más") + " de \u201c" + Q.trim() + "\u201d bajo pedido."));
      var w = el("a", null, "Pregúntanos por WhatsApp →");
      w.href = waLink("Hola, vi el catálogo de su página web. Busco " + Q.trim() + ", ¿qué opciones tienen?");
      w.target = "_blank"; w.rel = "noopener"; w.setAttribute("data-wa", "catalogo_bajo_pedido");
      aviso.appendChild(w);
      grid.appendChild(aviso);
    }
    var hoy = $("cat-hoy"); if (hoy) hoy.hidden = DISP !== "hoy";
    if (!lista.length && !combos.length && DISP !== "hoy") {
      grid.hidden = false;
      var vacio = el("div", "cat-vacio");
      vacio.appendChild(el("p", null, extra.length
        ? "\u201c" + Q.trim() + "\u201d no está en la página, pero lo conseguimos bajo pedido (" + plural(extra.length, "opción", "opciones") + "). Escríbenos y te pasamos precio y sabores."
        : q ? "No encontramos \u201c" + Q.trim() + "\u201d en el catálogo, pero pregúntanos: conseguimos más de 3,000 productos." : "No hay productos con estos filtros por ahora."));
      var a = el("a", "btn", extra.length ? "Pedir precio por WhatsApp" : "Preguntar por WhatsApp");
      a.href = waLink("Hola, vi el catálogo de su página web y busco: " + (Q.trim() || FILTRO));
      a.target = "_blank"; a.rel = "noopener"; a.setAttribute("data-wa", "catalogo_sin_resultados");
      vacio.appendChild(a);
      grid.appendChild(vacio);
    }
  }



  /* ---------- ficha del combo: qué producto es cada cosa, presentación y sabores ---------- */
  var COMBO_ID = "";
  function comboDe(id) {
    id = String(id || "");
    if (id.indexOf("combo:") !== 0) id = "combo:" + id;
    var l = (DATA && DATA.combos) || [];
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }
  function grupoTodo(sku) {
    var g = grupoDe(sku);
    if (g) return g;
    for (var i = 0; i < OCULTOS.length; i++) for (var j = 0; j < OCULTOS[i].vars.length; j++) if (OCULTOS[i].vars[j].sku === sku) return OCULTOS[i];
    return null;
  }
  function primeraFrase(t) { var m = String(t || "").match(/^[^.]*\./); return m ? m[0] : String(t || ""); }
  function filaCombo(code, i, k) {
    var sku = skuDeCodigo(code), v = sku ? IDX[sku] : null, g = sku ? grupoTodo(sku) : null;
    var li = el("li", "cmbf-item");
    var foto = el("div", "cmbf-foto");
    var src = (v && v.foto) || (g && g.vars.filter(function (x) { return x.foto; }).map(function (x) { return x.foto; })[0]) || "";
    if (src) { var im = el("img"); im.src = src; im.alt = v ? nombreItem(v) : ""; im.loading = "lazy"; im.decoding = "async"; im.onerror = function () { foto.classList.add("sin"); im.remove(); }; foto.appendChild(im); }
    else foto.classList.add("sin");
    li.appendChild(foto);
    var info = el("div", "cmbf-txt");
    if (!v) {
      var partes = String(k.incluye || "").split("+").map(function (x) { return x.trim(); });
      info.appendChild(el("p", "cmbf-n", partes[i] || "Producto " + (i + 1)));
      li.appendChild(info); return li;
    }
    info.appendChild(el("p", "cmbf-tipo", (v.cat || "").replace(/s$/, "") + (v.marca ? " · " + v.marca : "")));
    info.appendChild(el("p", "cmbf-n", bonito(v.marca, v.nombre)));
    var datos = el("ul", "cmbf-datos");
    if (v.pres) datos.appendChild(el("li", null, "Presentación: " + v.pres));
    var sabores = [];
    var tope = topeCombo(k, code);
    if (g) g.vars.forEach(function (x) { if (x.sabor && !x.outlet && !(x.precio > tope) && (!v.pres || x.pres === v.pres) && sabores.indexOf(x.sabor) < 0) sabores.push(x.sabor); });
    if (sabores.length > 1) {
      var muestra = sabores.slice(0, 4).join(", ") + (sabores.length > 4 ? " y " + (sabores.length - 4) + " más" : "");
      datos.appendChild(el("li", null, "Sabores: " + sabores.length + " a elegir (" + muestra + ")"));
    } else if (v.sabor) datos.appendChild(el("li", null, "Sabor: " + v.sabor));
    if (v.precio) datos.appendChild(el("li", null, "Por separado: " + money(v.precio)));
    info.appendChild(datos);
    if (DESC[v.cat]) info.appendChild(el("p", "cmbf-desc", primeraFrase(DESC[v.cat])));
    if (g && grupoDe(sku)) {
      var b = el("button", "cmbf-verp", "Ver producto →"); b.type = "button";
      b.addEventListener("click", function () { cerrarCombo(true); abrirFicha(sku, false, false, true); });
      info.appendChild(b);
    }
    li.appendChild(info);
    return li;
  }
  function pintarCombo(k) {
    var arte = $("cmbf-arte"); arte.textContent = ""; arte.className = "cmbf-arte";
    var src = k.promo || k.imagen;
    if (src) { var im = el("img"); im.src = src; im.alt = k.nombre + ": " + (k.incluye || ""); im.decoding = "async"; arte.appendChild(im); if (!k.promo) arte.classList.add("cuadrada"); }
    else if (k.fotos && k.fotos.length) { arte.classList.add("combo-fotos", "n" + k.fotos.length); k.fotos.forEach(function (f) { var i2 = el("img"); i2.src = f; i2.alt = ""; arte.appendChild(i2); }); }
    $("cmbf-marca").textContent = k.marca ? "Combo " + k.marca : "Combo";
    $("cmbf-nombre").textContent = k.nombre;
    var pr = $("cmbf-precio"); pr.textContent = money(k.precio);
    if (k.lista > k.precio) { pr.appendChild(document.createTextNode(" ")); pr.appendChild(el("s", null, money(k.lista))); }
    $("cmbf-ahorro").textContent = k.lista > k.precio ? "Ahorras " + money(k.lista - k.precio) + " (−" + Math.round((1 - k.precio / k.lista) * 100) + "%) contra comprarlos por separado." : "";
    $("cmbf-llega").textContent = "Producto original · " + sobrePedido() + " Se paga completo al pedir. Los sabores los eliges en tu pedido.";
    $("cmbf-wa").href = waLink("Hola, me interesa el " + k.nombre + " (" + money(k.precio) + "). ¿Qué sabores tienen disponibles?");
    var ol = $("cmbf-lista"); ol.textContent = "";
    var codes = k.codigos && k.codigos.length ? k.codigos : String(k.incluye || "").split("+").map(function () { return ""; });
    codes.forEach(function (c, i) { ol.appendChild(filaCombo(c, i, k)); });
    pintarBotonCombo(k);
  }
  function pintarBotonCombo(k) {
    var q = cantCombo(k.id), b = $("cmbf-add");
    b.textContent = q ? "✓ En tu pedido (" + q + ") · agregar otro" : "Agregar combo al pedido";
  }
  function abrirCombo(id, desdeHistorial) {
    var k = comboDe(id);
    if (!k) return;
    if (FICHA_SKU) cerrarFicha(true);
    COMBO_ID = k.id;
    pintarCombo(k);
    var d = $("cmbf");
    var sc = d.querySelector(".ficha-scroll"); if (sc) sc.scrollTop = 0;
    if (!d.open) {
      if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", "");
      document.body.classList.add("ficha-abierta");
      track("catalogo_combo", { sku: k.id, producto: k.nombre, precio: k.precio });
    }
    document.title = k.nombre + " | AMB Mind and Body";
    if (!desdeHistorial) escribirURL();
  }
  function cerrarCombo(sinURL) {
    var d = $("cmbf");
    if (!d || (!COMBO_ID && !d.open)) return;
    COMBO_ID = "";
    if (typeof d.close === "function" && d.open) d.close(); else d.removeAttribute("open");
    document.body.classList.remove("ficha-abierta");
    document.title = TITULO;
    if (!sinURL) escribirURL();
  }
  function iniciarCombo() {
    var d = $("cmbf");
    if (!d) return;
    $("cmbf-x").addEventListener("click", function () { cerrarCombo(); });
    d.addEventListener("cancel", function (e) { e.preventDefault(); cerrarCombo(); });
    d.addEventListener("click", function (e) { if (e.target === d) cerrarCombo(); });
    $("cmbf-ruta").addEventListener("click", function (e) { e.preventDefault(); cerrarCombo(); filtrarDesdeFuera("Combos"); });
    $("cmbf-add").addEventListener("click", function () {
      var k = comboDe(COMBO_ID); if (!k) return;
      agregar(k.id); track("catalogo_agregar", { sku: k.id, producto: k.nombre, precio: k.precio });
      pintarBotonCombo(k); refrescarTarjetas();
    });
  }

  /* ---------- ficha del producto (se abre al tocar la foto o el nombre) ---------- */
  var FICHA_FALTA = false; // falta elegir el sabor
  var FICHA_SKU = "", FICHA_Q = 1, FICHA_EMPUJO = false;
  function urlFicha(sku) { return "/catalogo/?p=" + encodeURIComponent(codigoItem(sku)); }
  function grupoDe(sku) {
    for (var i = 0; i < GRUPOS.length; i++) for (var j = 0; j < GRUPOS[i].vars.length; j++) if (GRUPOS[i].vars[j].sku === sku) return GRUPOS[i];
    return null;
  }
  // Sabores que entran en un combo. "topes" (content/combos.json) = precio suelto máximo por producto:
  // los sabores más caros se venden aparte, porque dentro del combo se venderían por debajo del costo.
  function topeCombo(k, code) { return (k && k.topes && Number(k.topes[code])) || Infinity; }
  function opsCombo(k, code, sku) {
    var tope = topeCombo(k, code);
    return sabOpciones(sku).filter(function (o) { return !IDX[o.sku].outlet && IDX[o.sku].precio <= tope; }); // sin piezas de Outlet: tienen otro precio y detalle
  }
  function mapa(o) { return o && typeof o === "object" && !Array.isArray(o) ? o : null; }
  // Si el sabor con el que se armó el combo ya no viene en la lista, usa otro del mismo producto y presentación
  function otroSabor(k) {
    if (!k.lineas || !k.codigos) return;
    k.codigos = k.codigos.map(function (c) {
      if (skuDeCodigo(c) || !k.lineas[c]) return c;
      var l = String(k.lineas[c]).toLowerCase();
      var p = DATA.productos.filter(function (x) { return !x.outlet && x.precio && (x.marca + "|" + x.nombre + "|" + x.pres).toLowerCase() === l; })[0];
      if (!p) return c;
      var n = codigoItem(p.sku);
      ["topes", "base", "sinOferta", "lineas"].forEach(function (m) {
        if (!k[m] || k[m][c] === undefined) return;
        var copia = {}; Object.keys(k[m]).forEach(function (x) { copia[x] = k[m][x]; }); copia[n] = k[m][c]; k[m] = copia;
      });
      return n;
    });
  }
  // Cuida la ganancia del combo cuando cambia la lista del proveedor: si un producto subió (o se acabó su oferta),
  // el combo sube lo mismo. Regresa false (el combo no se muestra) si falta un producto o ya casi no hay ahorro.
  // Misma regla en scripts/build-catalogo.js (cuidarPrecio).
  function cuidarPrecio(k) {
    if (!k.base || !k.codigos) return true;
    var extra = 0, falta = false;
    k.codigos.forEach(function (c) {
      var sku = skuDeCodigo(c);
      if (!sku) { falta = true; return; }
      var ops = opsCombo(k, c, sku).map(function (o) { return IDX[o.sku]; });
      if (!ops.length) ops = [IDX[sku]];
      var hoy = Math.max.apply(null, ops.map(function (p) { return p.precio; }));
      var sube = k.base[c] ? Math.max(0, hoy - Number(k.base[c])) : 0;
      if (k.sinOferta && k.sinOferta[c] && ops.some(function (p) { return !RE_OFERTA.test(p.nota || ""); })) sube = Math.max(sube, Number(k.sinOferta[c]) || 0);
      extra += sube;
    });
    if (extra > 0) k.precio = Math.ceil((k.precio + extra + 1) / 10) * 10 - 1;
    return !falta && k.precio <= k.lista * 0.96;
  }
  function skuDeCodigo(c) {
    c = String(c || "").trim();
    if (!c) return "";
    if (IDX[c]) return c;
    if (IDX["p:" + c]) return "p:" + c;
    return "";
  }
  // Textos cortos y honestos por categoría: no prometen resultados.
  var DESC = {
    "Proteínas": "Proteína en polvo para completar lo que comes en el día. Se toma después de entrenar o entre comidas, con agua o leche.",
    "Creatinas": "Creatina, uno de los suplementos más estudiados para el entrenamiento de fuerza. Se toma diario en una porción pequeña, entrenes o no.",
    "Preentrenos": "Preentreno para tomar unos 20 a 30 minutos antes de entrenar. La mayoría lleva cafeína: revisa la etiqueta, empieza con media porción y no lo tomes de noche.",
    "Aminoácidos": "Aminoácidos para tomar durante o después del entrenamiento. Prácticos para hidratarte mientras entrenas.",
    "Quemadores": "Apoyo para tu etapa de definición: funciona junto con tu alimentación y tu entrenamiento, no en lugar de ellos. Suele llevar estimulantes, revisa la etiqueta.",
    "Vitaminas y salud": "Suplemento para complementar tu alimentación. No sustituye una dieta variada ni el consejo de tu médico.",
    "Snacks y bebidas": "Snack o bebida práctica para llevar al gym o al trabajo. Si es bebida energética, revisa la cafeína en la etiqueta.",
    "Accesorios": "Accesorio para tu entrenamiento.",
    "Outlet": "Producto en outlet: precio especial. Pregúntanos por la fecha de caducidad o el detalle del empaque antes de pedirlo."
  };
  var COMBINA = {
    "Proteínas": ["Creatinas", "Preentrenos"],
    "Creatinas": ["Proteínas", "Preentrenos"],
    "Preentrenos": ["Creatinas", "Aminoácidos"],
    "Aminoácidos": ["Proteínas", "Creatinas"],
    "Quemadores": ["Proteínas", "Aminoácidos"],
    "Vitaminas y salud": ["Proteínas", "Creatinas"],
    "Snacks y bebidas": ["Proteínas", "Creatinas"],
    "Accesorios": ["Proteínas", "Creatinas"],
    "Outlet": ["Proteínas", "Creatinas"]
  };
  // "Cad 04/27 Rebajado 30%" → "abril de 2027": la caducidad se dice en la ficha y junto al sabor en el pedido
  var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  function cadDe(v) {
    var m = /\bcad\.?\s*(\d{1,2})\/(\d{2,4})/i.exec((v && v.nota) || ""), mes = m ? Number(m[1]) : 0;
    return mes >= 1 && mes <= 12 ? MESES[mes - 1] + " de " + (m[2].length === 2 ? "20" + m[2] : m[2]) : "";
  }
  function descripcion(g, v) {
    var base = [g.marca, bonito(g.marca, g.nombre)].filter(Boolean).join(" ") + (v.pres ? ", presentación de " + v.pres : "") + ".";
    var unicos = {}; g.vars.forEach(function (x) { if (x.sabor) unicos[x.sabor.toLowerCase()] = 1; });
    var sab = Object.keys(unicos).length; // sabores distintos, no sabor x tamaño
    var extra = sab > 1 ? " Disponible en " + sab + " sabores." : "";
    if (/^Paquete/.test(v.pres)) extra += " El precio es por paquete, no por pieza: pregúntanos cuántas piezas trae.";
    else if (/^(12 piezas|Caja de 12)/.test(v.pres)) extra += " El precio es por las 12 piezas.";
    return base + " " + (DESC[g.cat] || "Producto original de marca reconocida.") + extra;
  }
  // Puntaje para elegir recomendaciones: con foto, marca conocida y precio parecido salen primero
  function puntaje(g, ref, mismaMarca) {
    var s = 0;
    if (!g.conFoto) s += 4;
    // las marcas conocidas pesan más que repetir la misma marca (no recomendar marcas desconocidas)
    if (g.top < 99) s += 4 - g.top / 5;
    if (mismaMarca && g.marca === ref.marca) s += 1.5;
    var pr = g.vars[0].precio, pref = ref.vars[0].precio;
    if (pr && pref) s += Math.max(0, 1.5 - Math.abs(pr - pref) / pref);
    return s;
  }
  function mejores(lista, ref, n, mismaMarca) {
    var vistos = {};
    return lista.map(function (g) { return { g: g, s: puntaje(g, ref, mismaMarca) }; })
      .sort(function (a, b) { return b.s - a.s; })
      .filter(function (x) { // una sola por línea y como máximo una por marca, para variar
        var kb = "m:" + x.g.marca;
        if (vistos[x.g.linea] || vistos[kb]) return false;
        vistos[x.g.linea] = 1; vistos[kb] = 1; return true;
      })
      .slice(0, n).map(function (x) { return x.g; });
  }
  function recomendar(g) {
    var combina = [];
    (COMBINA[g.cat] || []).forEach(function (cat) {
      var c = mejores(GRUPOS.filter(function (o) { return o.cat === cat && o.vars[0].precio; }), g, 2, true);
      combina = combina.concat(c);
    });
    var rel = mejores(GRUPOS.filter(function (o) { return o.cat === g.cat && o.linea !== g.linea && o.vars[0].precio; }), g, 8, true);
    return { combina: combina.slice(0, 4), rel: rel };
  }
  function mini(g) {
    var v = g.vars[0];
    var a = el("a", "mini");
    a.href = urlFicha(v.sku);
    a.appendChild(imagen((g.vars.filter(function (x) { return x.foto; })[0] || {}).foto, g));
    var t = el("span", "mini-txt");
    t.appendChild(el("span", "mini-marca", g.marca || g.cat));
    t.appendChild(el("span", "mini-nombre", bonito(g.marca, g.nombre) + (g.pres ? " · " + g.pres : "")));
    t.appendChild(el("b", "mini-precio", g.desde ? (g.varios ? "Desde " : "") + money(g.desde) : "Pregunta"));
    a.appendChild(t);
    a.addEventListener("click", function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      track("catalogo_recomendacion", { desde: FICHA_SKU, hacia: v.sku });
      abrirFicha(v.sku, false, false, true);
      var sc = document.querySelector("#ficha .ficha-scroll"); if (sc) sc.scrollTop = 0;
    });
    return a;
  }
  function pintarFicha() {
    var v = IDX[FICHA_SKU], g = v && grupoDe(FICHA_SKU);
    if (!g) return;
    var nombreCompleto = [g.marca, bonito(g.marca, g.nombre)].filter(Boolean).join(" ");
    var catA = $("ficha-cat");
    catA.textContent = g.cat;
    catA.setAttribute("data-ficha-cat", g.cat);
    catA.href = "/catalogo/?cat=" + encodeURIComponent(g.cat);
    var fb = $("ficha-foto"); fb.textContent = "";
    fb.appendChild(imagen(v.foto || (g.vars.filter(function (x) { return x.foto; })[0] || {}).foto, g));
    $("ficha-marca").textContent = g.marca || "";
    $("ficha-nombre").textContent = bonito(g.marca, g.nombre);
    var fp = $("ficha-precio"); fp.textContent = v.precio ? money(v.precio) : "Precio por WhatsApp";
    if (v.antes) { fp.appendChild(document.createTextNode(" ")); fp.appendChild(el("s", null, money(v.antes))); fp.appendChild(el("span", "ficha-ahorro", "Oferta · ahorras " + money(v.antes - v.precio))); }

    // tamaños del producto (1 lb, 2 lb, 5 lb…) y sabores de ese tamaño
    var pw = $("ficha-pres-wrap"), pb = $("ficha-pres");
    pb.textContent = "";
    pw.hidden = !g.presList.length || (g.presList.length === 1 && !g.presList[0]);
    g.presList.forEach(function (pr) {
      var b = el("button", "ficha-pres-btn", pr || "Única");
      b.type = "button";
      b.setAttribute("aria-pressed", String(pr === v.pres));
      b.addEventListener("click", function () {
        if (pr === v.pres) return;
        var deEse = g.vars.filter(function (x) { return x.pres === pr; });
        var mismo = deEse.filter(function (x) { return x.sabor === v.sabor; })[0];
        abrirFicha((mismo || deEse[0]).sku, true, false, FICHA_FALTA || !mismo);
      });
      pb.appendChild(b);
    });

    var sw = $("ficha-sabor-wrap"), ss = $("ficha-sabor");
    var sabores = g.vars.filter(function (x) { return x.pres === v.pres; });
    ss.textContent = "";
    sw.hidden = !sabores.some(function (x) { return x.sabor; }); // también se ve cuando solo hay uno
    sw.classList.toggle("falta", FICHA_FALTA);
    if (FICHA_FALTA) { var o0 = el("option", null, "Elige sabor…"); o0.value = ""; o0.disabled = true; ss.appendChild(o0); }
    sabores.forEach(function (x) { var o = el("option", null, x.sabor || "Sin sabor"); o.value = x.sku; ss.appendChild(o); });
    ss.value = FICHA_FALTA ? "" : v.sku;

    var q = cart[v.sku] || 0;
    $("ficha-q").textContent = String(FICHA_Q);
    var add = $("ficha-add");
    add.textContent = v.precio ? (FICHA_FALTA ? "Elige un sabor" : q ? "Agregar otro (llevas " + q + ")" : "Agregar al pedido") : "Preguntar precio por WhatsApp";
    $("ficha-llega").textContent = v.precio ? "Producto original · " + sobrePedido() + " Se aparta con " + ((PROV && PROV.anticipo) || "50%") + " de anticipo." + (cadDe(v) ? " Caduca en " + cadDe(v) + "." : "") : "";
    $("ficha-desc").textContent = descripcion(g, v);
    $("ficha-asesor").href = waLink("Hola, estoy viendo " + (FICHA_FALTA ? [v.marca, v.nombre, v.pres].filter(Boolean).join(" ") : nombreItem(v)) + " en su página. ¿Me ayudas a saber si me conviene para mi objetivo?");

    var vp = $("ficha-ver"); if (vp) { var np = Object.keys(cart).reduce(function (a, k) { return a + (cart[k] || 0); }, 0); vp.hidden = !np; vp.textContent = "Ver mi pedido (" + np + ")"; }

    var r = recomendar(g);
    [["ficha-combina", "ficha-combina-sec", r.combina], ["ficha-rel", "ficha-rel-sec", r.rel]].forEach(function (x) {
      var box = $(x[0]); box.textContent = "";
      x[2].forEach(function (o) { box.appendChild(mini(o)); });
      $(x[1]).hidden = !x[2].length;
    });
    document.title = nombreCompleto + (v.pres ? " " + v.pres : "") + " | AMB Mind and Body";
  }
  var TITULO = document.title;
  // pideSabor: el cliente todavía no elige sabor (llegó desde una tarjeta sin elegir, una recomendación o un link)
  function abrirFicha(sku, reemplazar, desdeHistorial, pideSabor) {
    if (!IDX[sku] || !grupoDe(sku)) return;
    var cambio = sku !== FICHA_SKU;
    FICHA_SKU = sku;
    FICHA_FALTA = !!pideSabor && grupoDe(sku).vars.filter(function (x) { return x.pres === IDX[sku].pres; }).length > 1;
    if (cambio) FICHA_Q = 1;
    pintarFicha();
    var d = $("ficha");
    if (!d.open) {
      if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", "");
      document.body.classList.add("ficha-abierta");
      track("catalogo_ficha", { sku: sku, producto: nombreItem(IDX[sku]) });
    }
    if (!desdeHistorial && window.history && history.pushState) {
      try {
        if (reemplazar || FICHA_EMPUJO) history.replaceState({ ficha: sku }, "", urlConFicha(sku));
        else { history.pushState({ ficha: sku }, "", urlConFicha(sku)); FICHA_EMPUJO = true; }
      } catch (e) { /* sin historial */ }
    }
  }
  function urlConFicha(sku) {
    var p = new URLSearchParams(location.search);
    p.set("p", codigoItem(sku));
    return location.pathname + "?" + p.toString();
  }
  function cerrarFicha(desdeHistorial) {
    var d = $("ficha");
    if (!FICHA_SKU && !d.open) return;
    FICHA_SKU = "";
    if (typeof d.close === "function" && d.open) d.close(); else d.removeAttribute("open");
    document.body.classList.remove("ficha-abierta");
    document.title = TITULO;
    if (!desdeHistorial) {
      if (FICHA_EMPUJO && history.state && history.state.ficha) { FICHA_EMPUJO = false; history.back(); return; }
      escribirURL();
    }
    FICHA_EMPUJO = false;
  }
  function iniciarFicha() {
    var d = $("ficha");
    if (!d) return;
    $("ficha-x").addEventListener("click", function () { cerrarFicha(); });
    d.addEventListener("cancel", function (e) { e.preventDefault(); cerrarFicha(); });
    d.addEventListener("click", function (e) { if (e.target === d) cerrarFicha(); });
    $("ficha-sabor").addEventListener("change", function () { abrirFicha(this.value, true); });
    $("ficha-menos").addEventListener("click", function () { FICHA_Q = Math.max(1, FICHA_Q - 1); $("ficha-q").textContent = String(FICHA_Q); });
    $("ficha-mas").addEventListener("click", function () { FICHA_Q = Math.min(MAX_QTY, FICHA_Q + 1); $("ficha-q").textContent = String(FICHA_Q); });
    $("ficha-add").addEventListener("click", function () {
      var v = IDX[FICHA_SKU];
      if (!v) return;
      if (!v.precio) {
        window.open(waLink("Hola, vi el catálogo de su página web. ¿Qué precio tiene " + nombreItem(v) + "?"), "_blank", "noopener");
        return;
      }
      if (FICHA_FALTA) { $("ficha-sabor").focus(); try { $("ficha-sabor").showPicker(); } catch (e) { /* el navegador no lo abre solo */ } return; }
      cart[v.sku] = Math.min(MAX_QTY, (cart[v.sku] || 0) + FICHA_Q);
      guardarCart();
      refrescarTarjetas();
      track("catalogo_agregar", { sku: v.sku, producto: nombreItem(v), precio: v.precio, desde: "ficha", piezas: FICHA_Q });
      FICHA_Q = 1;
      pintarFicha();
      var b = $("ficha-add"); b.classList.add("ok"); setTimeout(function () { b.classList.remove("ok"); }, 900);
    });
    var vp = $("ficha-ver"); if (vp) vp.addEventListener("click", function () { cerrarFicha(); abrirCart(); });
    // "Catálogo" y la categoría de la ruta filtran sin recargar
    d.querySelector(".ficha-ruta").addEventListener("click", function (e) {
      var a = e.target.closest("a[data-ficha-cat]");
      if (!a) return;
      e.preventDefault();
      var cat = a.getAttribute("data-ficha-cat");
      cerrarFicha();
      filtrarDesdeFuera(cat);
    });
    window.addEventListener("popstate", function () {
      var c = "";
      try { c = new URLSearchParams(location.search).get("p") || ""; } catch (e) { /* nada */ }
      var sku = skuDeCodigo(c);
      if (sku) abrirFicha(sku, false, true, !IDX[sku].oferta); else cerrarFicha(true);
      var cb = ""; try { cb = new URLSearchParams(location.search).get("combo") || ""; } catch (e) { /* nada */ }
      if (cb && !sku) abrirCombo(cb, true); else cerrarCombo(true);
    });
  }
  // Filtros que llegan del menú lateral o de la ficha
  function filtrarDesdeFuera(cat) {
    if (!DATA) return;
    var k = clave(cat), nuevo = "Todos";
    if (k === "destacados") nuevo = DESTACADOS;
    else if (k === "ofertas") nuevo = OFERTAS;
    else if (k === "combos" && DATA.combos.length) nuevo = "Combos";
    else if (k) GRUPOS.forEach(function (g) { if (clave(g.cat) === k) nuevo = g.cat; });
    FILTRO = nuevo; quitarFiltros(); Q = "";
    var inp = $("cat-q"); if (inp) inp.value = "";
    chips(); pintarGrid();
    var sec = $("productos"); if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  document.addEventListener("amb:filtro", function (e) { filtrarDesdeFuera(e.detail && e.detail.cat); });

  /* ---------- Arma tu stack: el cliente junta sus productos y ve el total ---------- */
  // Suma precios normales, sin descuentos inventados. Si lo que eligió es igual a un combo publicado, se le avisa cuánto ahorra con él.
  var STACK = [
    { id: "proteina", nombre: "Proteína", cats: ["Proteínas"] },
    { id: "creatina", nombre: "Creatina", cats: ["Creatinas"] },
    { id: "pre", nombre: "Pre-entreno", cats: ["Preentrenos"] },
    { id: "extra", nombre: "Extra (opcional)", cats: ["Aminoácidos", "Quemadores", "Vitaminas y salud"] }
  ];
  function lineaPres(p) { return (p.marca + "|" + p.nombre + "|" + p.pres).toLowerCase(); }
  function comboIgual(elegidos) {
    var mio = elegidos.map(lineaPres).sort().join("~");
    return (DATA.combos || []).filter(function (k) {
      if (!k.codigos || k.codigos.length !== elegidos.length) return false;
      var ps = k.codigos.map(function (c) { return IDX[skuDeCodigo(c)]; });
      return ps.every(Boolean) && ps.map(lineaPres).sort().join("~") === mio;
    })[0] || null;
  }
  function pintarStack() {
    var caja = $("stk-pasos"); if (!caja) return;
    caja.textContent = "";
    STACK.forEach(function (s) {
      var fila = el("div", "stk-paso" + (s.g ? " lleno" : ""));
      var f = el("div", "stk-foto");
      var v = s.sku ? IDX[s.sku] : s.g ? s.g.vars[0] : null;
      var src = v && (v.foto || (s.g.vars.filter(function (x) { return x.foto; })[0] || {}).foto);
      if (src) { var im = el("img"); im.src = src; im.alt = ""; im.onerror = function () { im.remove(); }; f.appendChild(im); }
      fila.appendChild(f);
      var c = el("div", "stk-campos");
      var l1 = el("label", "stk-lbl", s.nombre), sp = el("select"); sp.id = "stk-" + s.id; l1.htmlFor = sp.id;
      var o0 = el("option", null, s.id === "extra" ? "Sin extra" : "Elige tu " + s.nombre.toLowerCase() + "…"); o0.value = ""; sp.appendChild(o0);
      var porMarca = {}, orden = [];
      GRUPOS.filter(function (g) { return !g.outlet && g.desde && s.cats.indexOf(g.cat) >= 0; }).forEach(function (g) {
        if (!porMarca[g.marca]) { porMarca[g.marca] = []; orden.push([g.top, g.marca]); }
        porMarca[g.marca].push(g);
      });
      orden.sort(function (a, b) { return a[0] - b[0] || a[1].localeCompare(b[1], "es"); }).forEach(function (m) {
        var og = el("optgroup"); og.label = m[1];
        porMarca[m[1]].forEach(function (g) { var o = el("option", null, bonito(g.marca, g.nombre) + " · " + (g.varios ? "desde " : "") + money(g.desde)); o.value = g.key; og.appendChild(o); });
        sp.appendChild(og);
      });
      sp.value = s.g ? s.g.key : "";
      sp.addEventListener("change", function () {
        s.g = GRUPOS.filter(function (g) { return g.key === sp.value; })[0] || null;
        s.sku = s.g && s.g.vars.length === 1 ? s.g.vars[0].sku : "";
        pintarStack();
        var sig = $("stk-" + s.id + "-v") || $("stk-" + s.id); if (sig) sig.focus();
      });
      c.appendChild(l1); c.appendChild(sp);
      if (s.g && s.g.vars.length > 1) {
        var sv = el("select", s.sku ? "" : "falta"); sv.id = "stk-" + s.id + "-v"; sv.setAttribute("aria-label", "Presentación y sabor de " + bonito(s.g.marca, s.g.nombre));
        var ov = el("option", null, "Elige presentación y sabor…"); ov.value = ""; ov.disabled = true; sv.appendChild(ov);
        s.g.vars.forEach(function (x) { var o = el("option", null, [x.pres, x.sabor].filter(Boolean).join(" · ") + " · " + money(x.precio)); o.value = x.sku; sv.appendChild(o); });
        sv.value = s.sku || "";
        sv.addEventListener("change", function () { s.sku = sv.value; pintarStack(); var y = $("stk-" + s.id + "-v"); if (y) y.focus(); });
        c.appendChild(sv);
      } else if (v) c.appendChild(el("p", "stk-var", [v.pres, v.sabor].filter(Boolean).join(" · ")));
      fila.appendChild(c);
      fila.appendChild(el("b", "stk-precio", s.sku ? money(IDX[s.sku].precio) : ""));
      caja.appendChild(fila);
    });
    var elegidos = STACK.filter(function (s) { return s.sku; }).map(function (s) { return IDX[s.sku]; });
    var faltan = STACK.filter(function (s) { return s.g && !s.sku; }).length;
    var total = elegidos.reduce(function (a, p) { return a + p.precio; }, 0);
    $("stk-total").textContent = money(total);
    var b = $("stk-add");
    b.disabled = !elegidos.length || !!faltan;
    b.textContent = faltan ? "Falta elegir sabor" : elegidos.length ? "Agregar " + plural(elegidos.length, "producto", "productos") + " al pedido" : "Elige tus productos";
    var k = !faltan && elegidos.length > 1 ? comboIgual(elegidos) : null, av = $("stk-combo");
    av.hidden = !(k && k.precio < total);
    if (!av.hidden) {
      av.textContent = "";
      av.appendChild(el("p", null, "Esto mismo es el " + k.nombre + ": " + money(k.precio) + ". Ahorras " + money(total - k.precio) + "."));
      var cb = el("button", "stk-cambiar", "Llevar el combo"); cb.type = "button";
      cb.addEventListener("click", function () { cerrarStack(); abrirCombo(k.id); });
      av.appendChild(cb);
    }
  }
  function abrirStack() {
    var d = $("stk"); if (!d || !DATA) return;
    pintarStack();
    if (!d.open) { if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", ""); }
    document.body.classList.add("ficha-abierta");
    track("stack_abrir", {});
  }
  function cerrarStack() {
    var d = $("stk"); if (!d) return;
    if (typeof d.close === "function" && d.open) d.close(); else d.removeAttribute("open");
    document.body.classList.remove("ficha-abierta");
  }
  function iniciarStack() {
    var d = $("stk"); if (!d) return;
    $("stk-x").addEventListener("click", cerrarStack);
    d.addEventListener("cancel", function (e) { e.preventDefault(); cerrarStack(); });
    d.addEventListener("click", function (e) { if (e.target === d) cerrarStack(); });
    $("stk-add").addEventListener("click", function () {
      var n = 0;
      STACK.forEach(function (s) { if (s.sku) { cart[s.sku] = Math.min(MAX_QTY, (cart[s.sku] || 0) + 1); n++; } s.g = null; s.sku = ""; });
      guardarCart(); refrescarTarjetas(); track("stack_agregar", { piezas: n });
      cerrarStack(); abrirCart();
    });
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("[data-stack]");
      if (!a || !DATA || e.metaKey || e.ctrlKey) return;
      e.preventDefault(); abrirStack();
    });
  }

  /* ---------- pedido ---------- */
  function itemDe(id) {
    if (id.indexOf("combo:") === 0) {
      var base = id.split("~")[0], sel = id.indexOf("~") > 0 ? id.split("~")[1].split(",") : [];
      for (var i = 0; i < DATA.combos.length; i++) if (DATA.combos[i].id === base) {
        var k = DATA.combos[i];
        var partes = (k.codigos || []).map(function (code, j) {
          var dsku = skuDeCodigo(code), dv = dsku ? IDX[dsku] : null;
          var ops = dsku ? opsCombo(k, code, dsku) : [];
          var elegido = sel[j] ? skuDeCodigo(sel[j]) : "";
          // un sabor que ya no entra en el combo (pedido guardado de antes) se vuelve a elegir
          if (elegido && !ops.some(function (o) { return o.sku === elegido; })) elegido = elegido === dsku && !ops.length ? dsku : "";
          if (!elegido && ops.length === 1) elegido = ops[0].sku; // un solo sabor: ya está elegido
          var ev = elegido ? IDX[elegido] : null;
          return { idx: j, sku: dsku, nombre: dv ? [dv.nombre, dv.pres].filter(Boolean).join(" ") : "Producto " + (j + 1),
            ops: ops, elegido: elegido, sabor: ev ? (ev.sabor || "") : "", codigo: elegido ? codigoItem(elegido) : (dsku ? codigoItem(dsku) : "") };
        });
        var faltan = partes.filter(function (p) { return p.ops.length > 1 && !p.elegido; }).length;
        var det = partes.length ? partes.map(function (p) { return p.nombre + " — " + (p.sabor || (p.ops.length > 1 ? "sabor por elegir" : "")) + (p.codigo ? " [" + p.codigo + "]" : ""); }).join(" + ") : (k.incluye || "");
        return { id: id, base: base, combo: true, partes: partes, faltan: faltan, nombre: k.nombre, corto: k.nombre, detalle: det, precio: k.precio, pedido: /pedido/i.test(k.estado) };
      }
      return null;
    }
    var p = IDX[id];
    return p && p.precio ? { id: id, nombre: nombreItem(p), sinSabor: [p.marca, p.nombre, p.pres].filter(Boolean).join(" "), ops: sabOpciones(id),
      corto: [p.nombre, p.pres].filter(Boolean).join(" ") + (p.sabor ? " (" + p.sabor + ")" : ""), titulo: [p.marca, p.nombre, p.pres].filter(Boolean).join(" "), sabor: p.sabor || "", precio: p.precio, pedido: p.estado === "Bajo pedido" } : null;
  }
  // Sabores disponibles de la misma línea y presentación (para cambiarlo desde "Mi pedido")
  function sabOpciones(sku) {
    var v = IDX[sku], g = v ? grupoTodo(sku) : null;
    if (!g) return v && v.sabor ? [{ sku: sku, sabor: v.sabor }] : [];
    var vistos = {}, out = [];
    g.vars.forEach(function (x) {
      if (!x.sabor || x.pres !== v.pres || !x.precio || vistos[x.sabor]) return;
      vistos[x.sabor] = 1; out.push({ sku: x.sku, sabor: x.sabor });
    });
    return out.sort(function (a, b) { return a.sabor.localeCompare(b.sabor, "es"); });
  }
  function selSabor(ops, actual, etiqueta, alCambiar, conNombre) {
    var lab = el("label", "cart-sabor" + (conNombre ? " parte" : ""));
    lab.appendChild(el("span", null, conNombre ? etiqueta : "Sabor"));
    var sel = el("select");
    if (!actual) { var o0 = el("option", null, "Elige sabor…"); o0.value = ""; o0.disabled = true; o0.selected = true; sel.appendChild(o0); lab.classList.add("falta"); }
    ops.forEach(function (o) { var cad = cadDe(IDX[o.sku]), op = el("option", null, o.sabor + (cad ? " · caduca " + cad : "")); op.value = o.sku; if (o.sku === actual) op.selected = true; sel.appendChild(op); });
    sel.setAttribute("aria-label", "Sabor de " + etiqueta);
    sel.addEventListener("change", function () { if (sel.value) alCambiar(sel.value); });
    lab.appendChild(sel);
    return lab;
  }
  function cantCombo(base) {
    var n = 0;
    Object.keys(cart).forEach(function (k) { if (k.split("~")[0] === base) n += cart[k] || 0; });
    return n;
  }
  // Cambia la clave de una línea del pedido (otro sabor) y suma si ya existía
  function moverClave(viejo, nuevo) {
    if (!cart[viejo] || viejo === nuevo) return;
    var q = cart[viejo]; delete cart[viejo];
    cart[nuevo] = Math.min(MAX_QTY, (cart[nuevo] || 0) + q);
    guardarCart(); refrescarTarjetas();
  }
  function nombreItem(p) {
    return [p.marca, p.nombre, p.pres].filter(Boolean).join(" ") + (p.sabor ? " (" + p.sabor + ")" : "");
  }
  // Folio del pedido: 5 números, fácil de dictar y de poner como concepto de transferencia
  function nuevoFolio() {
    var b = new Uint32Array(1); try { crypto.getRandomValues(b); } catch (e) { b[0] = Math.floor(Math.random() * 4294967295); }
    return String(10000 + b[0] % 90000);
  }
  var FOLIO = nuevoFolio();
  // Código con el que el dueño busca el producto (los combos no tienen)
  function codigoItem(id) {
    if (id.indexOf("combo:") === 0) return "";
    return id.indexOf("p:") === 0 ? id.slice(2) : id;
  }
  function loteCuando() { try { return window.AMB_LOTE ? window.AMB_LOTE().cuando : "el sábado"; } catch (e) { return "el sábado"; } }
  function llegaCuando() { try { var l = window.AMB_LOTE(); if (l.llega) return l.llega; } catch (e) { /* abajo */ } return "10 a 12 días después del sábado"; }
  function sobrePedido() { return "Sobre pedido: pide a más tardar " + loteCuando() + " y llega " + llegaCuando() + "; puede llegar antes."; }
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
    if (FICHA_SKU) pintarFicha();
  }
  function refrescarTarjetas() {
    document.querySelectorAll(".cat-card").forEach(function (c) { if (c._pintar) c._pintar(); });
  }


  /* ---------- Socios AMB (código de quien recomendó) ---------- */
  var RE_SOCIO = /^[A-Z]{2,6}-[A-Z0-9]{4}$/;
  var SOCIO = { c: "", ok: null }; // ok: true válido · false no existe · null sin revisar
  function socioGuardado() {
    var g = lsGet("amb_socio");
    return g && RE_SOCIO.test(g.c || "") && Date.now() - (g.t || 0) < 30 * 864e5 ? g.c : "";
  }
  function revisarSocio(c) {
    var ok = $("cart-socio-ok");
    SOCIO = { c: c, ok: null };
    if (ok) { ok.textContent = ""; ok.className = "cart-socio-ok"; }
    if (!c) { try { localStorage.removeItem("amb_socio"); } catch (e) { /* nada */ } guardarCart(); return; }
    if (!RE_SOCIO.test(c)) { if (ok && c.length >= 9) { ok.textContent = "Revisa el código (ej. LUIS-7K4Q)."; ok.className = "cart-socio-ok mal"; } guardarCart(); return; }
    fetch(FS_DOCS + "sociosPublico/" + encodeURIComponent(c)).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (SOCIO.c !== c) return;
      var activo = !!(d && d.fields && d.fields.activo && d.fields.activo.booleanValue);
      SOCIO.ok = activo;
      if (activo) lsSet("amb_socio", { c: c, t: Date.now() });
      if (ok) { ok.textContent = activo ? "Código aplicado." : "No encontramos ese código."; ok.className = "cart-socio-ok " + (activo ? "bien" : "mal"); }
      guardarCart();
    }).catch(function () { guardarCart(); });
  }
  function socioDelPedido() { return !EMP && SOCIO.c && SOCIO.ok !== false && RE_SOCIO.test(SOCIO.c) ? SOCIO.c : ""; }
  function iniciarSocio() {
    var inp = $("cart-socio"); if (!inp) return;
    var g = socioGuardado(); if (g) { inp.value = g; revisarSocio(g); }
    inp.addEventListener("input", function () {
      var v = inp.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 11);
      if (v !== inp.value) inp.value = v;
      clearTimeout(inp._t); inp._t = setTimeout(function () { revisarSocio(v); }, 350);
    });
  }

  /* ---------- Modo emprendedor (cuenta aprobada, compra de $5,000 o más) ---------- */
  var EMP = null; // { nombre, pisos: { código: precio mínimo } }
  var EMP_NIVELES = [{ desde: 20000, pct: .11 }, { desde: 10000, pct: .09 }, { desde: 5000, pct: .07 }];
  var EMP_MIN_PRODUCTOS = 3;
  function nivelEmp(totalLista) { for (var i = 0; i < EMP_NIVELES.length; i++) if (totalLista >= EMP_NIVELES[i].desde) return EMP_NIVELES[i]; return null; }
  function siguienteNivel(totalLista) { for (var i = EMP_NIVELES.length - 1; i >= 0; i--) if (totalLista < EMP_NIVELES[i].desde) return EMP_NIVELES[i]; return null; }
  // Aplica el descuento del nivel a cada producto suelto, sin bajar del precio mínimo (los combos ya traen su descuento)
  function preciosEmp(items) {
    var lista = items.reduce(function (a, it) { return a + it.q * it.precio; }, 0), nv = nivelEmp(lista);
    var out = items.map(function (it) {
      var c = Object.assign({}, it); c.precioLista = it.precio;
      var piso = !it.combo && EMP.pisos ? Number(EMP.pisos[codigoItem(it.id)]) : 0;
      if (nv && piso > 0) c.precio = Math.max(Math.round(it.precio * (1 - nv.pct)), Math.min(it.precio, Math.ceil(piso)));
      return c;
    });
    var distintos = {}; items.forEach(function (it) { distintos[it.combo ? it.base : (grupoDe(it.id) ? grupoDe(it.id).linea || it.id : it.id)] = 1; });
    return { items: out, lista: lista, nivel: nv, distintos: Object.keys(distintos).length };
  }
  function pintarEmpBanner() {
    var b = $("cat-emp-banner"); if (!b) return;
    b.hidden = !EMP; b.textContent = "";
    if (!EMP) return;
    b.appendChild(el("b", null, "Modo emprendedor" + (EMP.nombre ? " · " + EMP.nombre : "")));
    b.appendChild(el("span", null, "Compra desde $5,000 con 3 productos distintos: 7%, 9% u 11% menos según el total. El descuento se ve en tu pedido."));
    var s = el("button", "cat-emp-salir", "Salir"); s.type = "button";
    s.addEventListener("click", function () { window.AMBCuenta.salir(); EMP = null; pintarEmpBanner(); guardarCart(); });
    b.appendChild(s);
  }
  function iniciarEmp() {
    var C = window.AMBCuenta; if (!C || !C.sesion()) return;
    C.perfil().then(function (p) {
      if (!p || p.estado !== "activo") return null;
      return C.pisos().then(function (pisos) { if (pisos) EMP = { nombre: String(p.nombre || "").split(" ")[0].slice(0, 20), pisos: pisos }; });
    }).then(function () { pintarEmpBanner(); if (EMP) guardarCart(); }).catch(function () { /* sin modo emprendedor */ });
  }

  /* ---------- el pedido se guarda solo en AMB Control (Firestore: pedidosWeb + seguimiento) ---------- */
  var ULTIMO = null, FS_DOCS = "https://firestore.googleapis.com/v1/projects/amb-control/databases/(default)/documents/";
  function fsValor(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === "boolean") return { booleanValue: v };
    if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(fsValor) } };
    if (typeof v === "object") { var f = {}; Object.keys(v).forEach(function (k) { f[k] = fsValor(v[k]); }); return { mapValue: { fields: f } }; }
    return { stringValue: String(v) };
  }
  // Pedido + seguimiento + contador de la hora van JUNTOS en un solo envío (o entran todos o ninguno).
  // El contador (limite/<hora>) es el freno contra pedidos falsos en masa: las reglas de Firebase aceptan
  // hasta 30 pedidos por hora y uno por envío. Si se llega al tope, el pedido igual sale por WhatsApp.
  var RELOJ = 0; // diferencia con la hora del servidor, por si el teléfono tiene mal la hora
  function ponerReloj(r) {
    var t = Date.parse((r && r.headers && r.headers.get("date")) || "");
    if (t && Math.abs(t - Date.now()) > 60000) RELOJ = t - Date.now();
  }
  function fsPedido(id, doc, token, seg, sesion) {
    var raiz = FS_DOCS.slice(FS_DOCS.indexOf("projects/")), hora = String(Math.floor((Date.now() + RELOJ) / 3600000));
    function campos(o) { return fsValor(o).mapValue.fields; }
    var h = { "Content-Type": "application/json" };
    if (sesion && sesion.idToken) h.Authorization = "Bearer " + sesion.idToken;
    return fetch(FS_DOCS.replace(/\/$/, "") + ":commit", { method: "POST", keepalive: true, headers: h, body: JSON.stringify({ writes: [
      { update: { name: raiz + "pedidosWeb/" + id, fields: campos(doc) }, currentDocument: { exists: false } },
      { update: { name: raiz + "seguimiento/" + token, fields: campos(seg) }, currentDocument: { exists: false } },
      { update: { name: raiz + "limite/" + hora, fields: campos({ pedido: id, token: token }) }, updateMask: { fieldPaths: ["pedido", "token"] },
        updateTransforms: [{ fieldPath: "n", increment: { integerValue: "1" } }] }
    ] }) }).then(function (r) { if (!r.ok) throw new Error("pedido " + r.status); return r; });
  }
  function fechaISO(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  // Combos: cada producto va por separado (con su sabor y código) y el precio del combo se reparte
  function lineasPedido(items) {
    var out = [];
    items.forEach(function (it) {
      if (!it.combo) { out.push({ codigo: codigoItem(it.id), nombre: it.nombre, cantidad: it.q, precio: Math.round(it.precio) }); return; }
      var precios = it.partes.map(function (p) { var v = IDX[p.elegido || p.sku]; return (v && v.precio) || 1; });
      var suma = precios.reduce(function (a, b) { return a + b; }, 0), acc = 0;
      it.partes.forEach(function (p, i) {
        var ult = i === it.partes.length - 1, sub = ult ? it.precio - acc : Math.round(it.precio * precios[i] / suma);
        acc += sub;
        var v = IDX[p.elegido || p.sku];
        out.push({ codigo: p.elegido ? codigoItem(p.elegido) : (p.sku ? codigoItem(p.sku) : ""), cantidad: it.q, precio: sub, combo: it.nombre,
          nombre: (v ? [v.marca, v.nombre, v.pres].filter(Boolean).join(" ") : p.nombre) + (p.sabor ? " (" + p.sabor + ")" : (p.ops.length > 1 ? " (sabor por elegir)" : "")),
          saborPendiente: !p.elegido && p.ops.length > 1 });
      });
    });
    return out;
  }
  function registrarPedido() {
    if (!ULTIMO || !ULTIMO.items.length || !window.fetch) return;
    var u = ULTIMO, ahora = new Date(), lote = window.AMB_LOTE ? fechaISO(window.AMB_LOTE(ahora).cierre) : "";
    var id = FOLIO + "-" + ahora.getTime().toString(36);
    var doc = { folio: FOLIO, token: TOKEN, creado: ahora.toISOString(), lote: lote, nombre: u.datos.nombre, telefono: u.datos.telefono,
      entrega: u.datos.entrega, envio: u.envio, subtotal: u.total, total: u.total + u.envio, anticipo: u.anticipo, estado: "nuevo", items: lineasPedido(u.items) };
    if (u.socio) doc.socio = u.socio;
    var token = TOKEN, seg = { folio: FOLIO, estado: "recibido", actualizado: ahora.toISOString(), lote: lote };
    function mandar(ses) { return fsPedido(id, doc, token, seg, ses).catch(function () { /* sin red o tope por hora: el pedido igual va por WhatsApp */ }); }
    try {
      if (u.emp && window.AMBCuenta) {
        var s = window.AMBCuenta.sesion();
        doc.emp = true; doc.uid = s ? s.uid : ""; doc.nivel = u.emp.nivel ? Math.round(u.emp.nivel.pct * 100) : 0;
        window.AMBCuenta.token().then(mandar, function () { /* sesión vencida: va por WhatsApp */ });
      } else mandar(null);
    } catch (e) { /* nada */ }
  }

  /* ---------- datos del cliente y comprobante del pedido (/pedido/) ---------- */
  var DATOS_KEY = "amb_cliente_v1";
  var ENVIO_DOMICILIO = 100;
  function datosCliente() {
    var n = $("cart-nombre"), e = $("cart-entrega"), t = $("cart-tel"), pg = $("cart-pago");
    return { nombre: n ? n.value.trim().slice(0, 40) : "", entrega: e ? e.value : "",
      telefono: t ? t.value.replace(/[^\d+]/g, "").slice(0, 15) : "",
      completo: !!EMP || !!(pg && pg.value === "completo"),
      direccion: $("cart-dir") ? $("cart-dir").value.trim().slice(0, 200) : "" };
  }
  var FORANEO = "Fuera de Matamoros";
  // En Matamoros, el envío a domicilio es gratis si pagas el 100% al pedir y tus productos suman ENVIO_GRATIS_DESDE o más.
  // Mismo monto en AMB Control (revisión de pedidos web), condiciones/, index.html, llms.txt y catalogo/index.html.
  var ENVIO_GRATIS_DESDE = 1000;
  // Fuera de Matamoros: el proveedor lo manda por paquetería directo al cliente; envío fijo de $100 que se paga junto con los productos
  var ENVIO_FORANEO = 100;
  function envioDe(datos, total) { return esForaneo(datos) ? ENVIO_FORANEO : datos.entrega === "A domicilio" && !(datos.completo && total >= ENVIO_GRATIS_DESDE) ? ENVIO_DOMICILIO : 0; }
  function pagoCompleto(datos) { return esForaneo(datos) || datos.completo; }
  // En Matamoros se aparta con 50% y el resto al recibir; fuera de Matamoros se paga el 100% de los productos al pedir
  function esForaneo(datos) { return datos.entrega === FORANEO; }
  // Token secreto del seguimiento (va en el link del comprobante; sin él nadie ve el estado)
  function nuevoToken() {
    if (window.AMBCuenta) { try { return window.AMBCuenta.aleatorio(16); } catch (e) { /* abajo */ } }
    var c = "abcdefghijkmnpqrstuvwxyz23456789", s = ""; for (var i = 0; i < 16; i++) s += c.charAt(Math.floor(Math.random() * c.length)); return s;
  }
  var TOKEN = nuevoToken();
  // Link corto del comprobante: solo folio, fecha, entrega, nombre y "código:cantidad:precio" de cada línea.
  // Los nombres los pone /pedido/ desde nombres.json (los productos fuera de la página llevan su nombre en el link).
  // Sin "_", "~", "*" ni "`": WhatsApp los usa para dar formato y rompían el link.
  function enc(t) { return encodeURIComponent(t).replace(/[!'()*.,:_~-]/g, function (c) { return "%" + c.charCodeAt(0).toString(16).toUpperCase(); }); }
  function urlComprobante(items, total, datos) {
    if (!items.length) return "";
    var partes = items.map(function (it) {
      var base = it.combo ? it.base.replace(/^combo:/, "") : codigoItem(it.id);
      var x = base + ":" + it.q + ":" + Math.round(it.precio);
      if (it.combo) x += ":" + it.partes.map(function (p) { return p.elegido ? codigoItem(p.elegido) : ""; }).join("-");
      else if (!grupoDe(it.id)) x += ":!" + enc(it.nombre);
      return x;
    });
    var e = datos.entrega === "A domicilio" ? "d" : datos.entrega === "Recojo en persona" ? "r" : esForaneo(datos) ? "f" : "";
    if (datos.completo && (e === "d" || e === "r")) e = e.toUpperCase(); // mayúscula = pagó el 100% al pedir
    var marcas = (socioDelPedido() ? "|s=" + socioDelPedido() : "") + (EMP ? "|e" : "") + (datos.completo && !esForaneo(datos) && envioDe(datos, total) ? "|c" : "") + (window.AMB_LOTE && window.AMB_LOTE().extra ? "|x" + window.AMB_LOTE().extra : ""); // |c = pagó el 100% y también el envío · |x7 = la fecha prometida ya llevaba 7 días más
    return location.origin + "/pedido/#3." + FOLIO + "." + Date.now().toString(36) + "." + e + "." + enc(datos.nombre || "").replace(/%20/g, "+") + "." + TOKEN + "." + partes.join(",") + marcas;
  }
  function iniciarDatosCliente() {
    var n = $("cart-nombre"), e = $("cart-entrega");
    if (!n || !e) return;
    var g = lsGet(DATOS_KEY) || {};
    var tel = $("cart-tel");
    if (tel && g.telefono) tel.value = g.telefono;
    if (tel) { tel.addEventListener("change", function () { lsSet(DATOS_KEY, datosCliente()); guardarCart(); }); }
    if (g.nombre) n.value = g.nombre;
    if (g.entrega) e.value = g.entrega;
    var pg = $("cart-pago");
    var dir = $("cart-dir");
    if (dir) { if (g.direccion) dir.value = g.direccion; dir.addEventListener("input", function () { clearTimeout(dir._t); dir._t = setTimeout(function () { lsSet(DATOS_KEY, datosCliente()); guardarCart(); }, 400); }); }
    if (pg) { if (g.completo) pg.value = "completo"; pg.addEventListener("change", function () { lsSet(DATOS_KEY, datosCliente()); guardarCart(); }); }
    function cambio() { lsSet(DATOS_KEY, datosCliente()); guardarCart(); }
    n.addEventListener("change", cambio); n.addEventListener("input", function () { clearTimeout(n._t); n._t = setTimeout(cambio, 300); });
    e.addEventListener("change", cambio);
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

  function pintarCajaEmp(info) {
    var box = $("cart-emp"); if (!box) return;
    box.hidden = !EMP; box.textContent = "";
    if (!EMP) return;
    var lista = info ? info.lista : 0, nv = info && info.nivel, sig = siguienteNivel(lista), dist = info ? info.distintos : 0;
    box.appendChild(el("b", null, nv ? "Nivel emprendedor " + Math.round(nv.pct * 100) + "%" : "Pedido de emprendedor"));
    var t = [];
    if (!nv) t.push("Te faltan " + money(5000 - lista) + " para el mínimo de $5,000.");
    else if (sig) t.push("Agrega " + money(sig.desde - lista) + " más y bajas a " + Math.round(sig.pct * 100) + "%.");
    if (dist < EMP_MIN_PRODUCTOS) t.push("Lleva al menos " + EMP_MIN_PRODUCTOS + " productos distintos (llevas " + dist + ").");
    t.push("Pagas el 100% al pedir; entrega sobre pedido en Matamoros.");
    box.appendChild(el("span", null, t.join(" ")));
  }
  function pintarCart(items) {
    var empInfo = null;
    if (EMP && items.length) { empInfo = preciosEmp(items); items = empInfo.items; }
    var n = 0, total = 0;
    items.forEach(function (it) { n += it.q; total += it.q * it.precio; });
    $("cart-bar").hidden = n === 0;
    $("fab-wa").hidden = n > 0;
    $("cart-count").textContent = n;
    $("cart-open").setAttribute("aria-label", "Ver mi pedido: " + plural(n, "pieza", "piezas") + ", total " + money(total));
    $("cart-total").textContent = money(total);
    $("cart-sum").textContent = money(total);
    pintarCajaEmp(empInfo);

    var ul = $("cart-list");
    ul.textContent = "";
    items.forEach(function (it) {
      var li = el("li", "cart-item" + (it.combo ? " cart-combo" : ""));
      var info = el("div", "cart-info");
      info.appendChild(el("span", "cart-nombre", it.combo ? it.nombre : (it.ops && it.ops.length > 1 ? it.sinSabor : it.nombre)));
      var cp = el("span", "cart-precio", money(it.precio) + " c/u");
      if (it.precioLista && it.precioLista > it.precio) { var tach = el("s", null, money(it.precioLista)); cp.appendChild(document.createTextNode(" ")); cp.appendChild(tach); }
      info.appendChild(cp);
      if (!it.combo && it.ops && it.ops.length > 1) {
        info.appendChild(selSabor(it.ops, it.id, "Sabor", function (nuevo) { moverClave(it.id, nuevo); }));
      }
      if (it.combo) {
        var lista = el("div", "cart-partes");
        it.partes.forEach(function (p) {
          if (p.ops.length > 1) {
            lista.appendChild(selSabor(p.ops, p.elegido, p.nombre, function (nuevo) {
              var sel = it.partes.map(function (x) { return x.idx === p.idx ? codigoItem(nuevo) : (x.ops.length > 1 && x.elegido ? codigoItem(x.elegido) : ""); });
              moverClave(it.id, sel.some(Boolean) ? it.base + "~" + sel.join(",") : it.base);
            }, true));
          } else {
            var fijo = el("p", "cart-parte"); fijo.appendChild(el("span", null, p.nombre)); if (p.sabor) fijo.appendChild(el("b", null, p.sabor)); lista.appendChild(fijo);
          }
        });
        info.appendChild(lista);
      }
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
    var faltanTot = items.reduce(function (a, it) { return a + (it.faltan || 0); }, 0);
    var aviso = $("cart-faltan");
    if (aviso) { aviso.hidden = !faltanTot; aviso.textContent = faltanTot ? "Elige el sabor de " + plural(faltanTot, "producto", "productos") + " de tu combo para que tu pedido quede completo." : ""; }
    if (!items.length) ul.appendChild(el("li", "cart-vacio", "Tu pedido está vacío."));

    var hayPedido = items.some(function (it) { return it.pedido; });
    if (!items.length) { FOLIO = nuevoFolio(); TOKEN = nuevoToken(); } // pedido nuevo, folio nuevo
    // Mensaje corto y fácil de leer; el detalle completo (marcas y códigos) va en el comprobante
    var datos = datosCliente();
    // Los combos ya traen descuento: un pedido que lleva alguno se paga al 100% al pedir
    var llevaCombo = !EMP && items.some(function (it) { return it.combo; });
    if (llevaCombo) datos.completo = true;
    var envio = items.length ? envioDe(datos, total) : 0;
    var foraneo = esForaneo(datos), completo = pagoCompleto(datos);
    var anticipo = completo ? total + envio : Math.ceil(total / 2);
    var cpc = $("cart-pago-campo"); if (cpc) cpc.hidden = foraneo || !!EMP || llevaCombo; // fuera de Matamoros (y emprendedor) siempre es pago completo
    var csc = $("cart-socio-campo"); if (csc) csc.hidden = !!EMP;
    var ccd = $("cart-condiciones"); if (ccd) ccd.hidden = !!EMP;
    var domicilio = foraneo || datos.entrega === "A domicilio";
    var cd = $("cart-dir-campo"); if (cd) cd.hidden = !domicilio;
    $("cart-sum").textContent = money(total + envio);
    var ne = $("cart-envio"); if (ne) { ne.hidden = !envio && !completo; ne.textContent = (llevaCombo && !foraneo ? "Tu pedido lleva combo y se paga completo al pedir. " : "") + (foraneo ? "Fuera de Matamoros: pagas todo al pedir, productos más $100 de envío por paquetería. Llega a tu domicilio en 10–12 días." : completo ? (envio ? (llevaCombo ? "Incluye " : "Pagas todo al pedir: productos más ") + money(envio) + " de envío a domicilio. Agrega " + money(ENVIO_GRATIS_DESDE - total) + " y tu envío es gratis; recoger no tiene costo." : datos.entrega === "A domicilio" ? (llevaCombo ? "Tu envío a domicilio es gratis." : "Pagas el 100% al pedir: tu envío a domicilio es gratis.") : (llevaCombo ? "Tu pedido se entrega primero." : "Pagas el 100% al pedir: tu pedido se entrega primero.")) : envio ? "Incluye envío a domicilio: " + money(envio) + " (se paga al recibir). " + (total >= ENVIO_GRATIS_DESDE ? "Si pagas el 100% al pedir, el envío es gratis." : "Es gratis desde " + money(ENVIO_GRATIS_DESDE) + " si pagas el 100% al pedir.") : ""); }
    var comp = urlComprobante(items, total, datos);
    // Mensaje de WhatsApp: ordenado por bloques, sin símbolos raros (se ven mal en algunos teléfonos)
    var bloques = items.map(function (it) {
      var l = "*" + it.q + " x " + (it.combo ? it.nombre : (it.titulo || it.corto)) + "*";
      if (it.combo) it.partes.forEach(function (p) { l += "\n   " + p.nombre + ": " + (p.sabor || (p.ops.length > 1 ? "sabor por elegir" : "único")); });
      else if (it.sabor) l += "\n   Sabor: " + it.sabor;
      return l + "\n   " + money(it.q * it.precio);
    });
    var hoy = new Date().toLocaleDateString("es-MX", { day: "numeric", month: "short" });
    var socioMsg = socioDelPedido();
    var empAhorro = empInfo ? Math.max(0, empInfo.lista - total) : 0;
    var msg = (EMP ? "Hola AMB, quiero hacer este pedido de emprendedor:\n\n" : "Hola AMB, quiero hacer este pedido:\n\n") +
      "*PEDIDO " + (EMP ? "EMPRENDEDOR " : "") + "#" + FOLIO + "*  (" + hoy + ")\n" +
      (socioMsg ? "Código de socio: " + socioMsg + "\n" : "") +
      (datos.nombre ? "Nombre: " + datos.nombre + "\n" : "") +
      (datos.telefono ? "WhatsApp: " + datos.telefono + "\n" : "") +
      "Entrega: " + (datos.entrega || "por confirmar") + "\n" +
      (domicilio ? "Dirección: " + (datos.direccion || "te la mando por aquí") + "\n" : "") + "\n" +
      bloques.join("\n\n") +
      "\n\n----------------------------\n" +
      (envio ? "Productos: " + money(total) + "\nEnvío" + (foraneo ? " por paquetería" : "") + ": " + money(envio) + "\n" : "") +
      (empAhorro ? "Precio normal: " + money(empInfo.lista) + "\nDescuento emprendedor " + Math.round(empInfo.nivel.pct * 100) + "%: -" + money(empAhorro) + "\n" : "") +
      "*TOTAL: " + money(total + envio) + "*\n" +
      (completo && !foraneo && !envio && datos.entrega === "A domicilio" ? "Envío: gratis (pago completo)\n" : "") +
      (foraneo ? "Pago completo (fuera de Matamoros): " + money(anticipo) + "\n" : completo ? "Pago completo al pedir: " + money(anticipo) + "\n" : "Anticipo 50%: " + money(anticipo) + "\n") +
      "----------------------------\n\n" +
      "Sobre pedido. Entrega estimada: " + llegaCuando() + " (puede llegar antes).\n\n" +
      (comp ? "Datos de pago y comprobante:\n" + comp : "");
    ULTIMO = { link: comp, items: items, total: total, envio: envio, anticipo: anticipo, datos: datos, socio: socioMsg, emp: empInfo };
    var notaPed = $("cart-pedido");
    if (notaPed) {
      notaPed.hidden = !hayPedido;
      notaPed.textContent = hayPedido ? sobrePedido() + (completo ? " Pagas el 100% al pedir." : " Se aparta con " + ((PROV && PROV.anticipo) || "50%") + " de anticipo.") : "";
    }
    var fd = $("cart-falta-dato"); if (fd && !fd.hidden) { var fx = items.length ? faltaEnPedido() : null; fd.hidden = !fx; fd.textContent = fx ? fx.msg : ""; }
    var send = $("cart-send");
    var bloqueo = !items.length || (EMP && !(empInfo && empInfo.nivel && empInfo.distintos >= EMP_MIN_PRODUCTOS));
    send.href = bloqueo ? "#" : waLink(msg);
    send.classList.toggle("deshabilitado", bloqueo);
    send.setAttribute("aria-disabled", String(bloqueo));
    if (!items.length) cerrarCart();
  }

  // Lo mínimo para que el pedido llegue completo: sabores del combo, nombre, forma de entrega y dirección si es a domicilio
  function faltaEnPedido() {
    var d = datosCliente(), items = ULTIMO ? ULTIMO.items : [];
    if (items.some(function (it) { return it.faltan; })) return { dato: "sabor", msg: "Elige los sabores de tu combo.", campo: document.querySelector("#cart-list .cart-sabor.falta select") };
    if (!d.nombre) return { dato: "nombre", msg: "Escribe tu nombre.", campo: $("cart-nombre") };
    if (!d.entrega) return { dato: "entrega", msg: "Elige cómo quieres recibirlo.", campo: $("cart-entrega") };
    if (d.entrega === "A domicilio" && d.direccion.length < 8) return { dato: "direccion", msg: "Escribe tu dirección en Matamoros.", campo: $("cart-dir") };
    return null;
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
        // Google exige "image" en cada Product: sin foto no se publica (el producto sigue en la página)
        var img = /^https:/.test(p.foto) ? p.foto : (/^\//.test(p.foto) ? "https://ambsuplementos.com" + p.foto : "");
        if (!img) return;
        var prod = {
          "@type": "Product",
          name: [p.marca, p.nombre, p.pres].filter(Boolean).join(" ") + (p.sabor ? " sabor " + p.sabor : ""),
          sku: p.sku,
          category: p.cat,
          offers: { "@type": "Offer", price: String(p.precio), priceCurrency: "MXN", availability: "https://schema.org/" + DISP[p.estado], url: "https://ambsuplementos.com/catalogo/", seller: { "@id": "https://ambsuplementos.com/#negocio" } }
        };
        if (p.marca) prod.brand = { "@type": "Brand", name: p.marca };
        prod.image = img;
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
    iniciarFicha();
    iniciarDatosCliente();
    iniciarSocio();
    iniciarEmp();
    iniciarCombo();
    $("cart-open").addEventListener("click", abrirCart);
    $("cart-close").addEventListener("click", cerrarCart);
    $("cart").addEventListener("click", function (e) { if (e.target === this) cerrarCart(); });
    $("cart-clear").addEventListener("click", function () { cart = {}; guardarCart(); refrescarTarjetas(); });
    $("cart-send").addEventListener("click", function (e) {
      if (this.getAttribute("aria-disabled") === "true") { e.preventDefault(); return; }
      var falta = faltaEnPedido();
      if (falta) {
        e.preventDefault(); e.stopPropagation();
        var av = $("cart-falta-dato"); if (av) { av.textContent = falta.msg; av.hidden = false; }
        if (falta.campo) { falta.campo.focus(); if (falta.campo.scrollIntoView) falta.campo.scrollIntoView({ block: "center" }); }
        track("catalogo_falta_dato", { dato: falta.dato });
        return;
      }
      track("catalogo_pedido", { piezas: Number($("cart-count").textContent) || 0 });
      registrarPedido();
      // Para volver a abrir el comprobante y su seguimiento desde el pie de cualquier página (solo en este navegador)
      if (ULTIMO && ULTIMO.link) lsSet("amb_ultimo_pedido", { u: ULTIMO.link, f: FOLIO, t: Date.now() });
      // Cada envío es un pedido nuevo: folio y clave nuevos para el siguiente (si corrige y reenvía, no pisa el seguimiento del anterior)
      setTimeout(function () { FOLIO = nuevoFolio(); TOKEN = nuevoToken(); guardarCart(); }, 400);
    });
    var selMarca = $("cat-marca");
    if (selMarca) selMarca.addEventListener("change", function () { MARCA = this.value; if (DATA) { filtros(); pintarGrid(); } });
    iniciarFiltros(); iniciarStack();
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
    $("cat-chips").addEventListener("scroll", bordeChips, { passive: true });
    window.addEventListener("resize", bordeChips);
    $("cat-q").addEventListener("input", function () {
      var v = this.value;
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { Q = v; if (DATA) pintarGrid(); }, 150);
    });

    var bodega = null;
    function armarDatos() {
      var base = bodega ? bodega.data : { productos: [], combos: [], actualizado: "" };
      DATA = { productos: base.productos.concat(PROV ? PROV.productos : []), combos: base.combos.slice(), actualizado: base.actualizado };
      IDX = {};
      DATA.productos.forEach(function (p) { IDX[p.sku] = p; });
      // Combos de marca: la foto de cada producto sale del catálogo (cambia sola si cambia la foto)
      COMBOS_MARCA.forEach(function (k, i) {
        var nombre = txt(k.nombre), precio = num(k.precio);
        if (!nombre || !precio) return;
        var fotos = (Array.isArray(k.productos) ? k.productos : []).map(function (c) { var p = IDX["p:" + c] || IDX[String(c)]; return p && p.foto; }).filter(Boolean).slice(0, 3);
        DATA.combos.push({ id: "combo:" + (txt(k.id, 40) || "m" + i), nombre: nombre, marca: txt(k.marca, 40), incluye: txt(k.incluye, 300),
          precio: precio, lista: num(k.lista), estado: "Bajo pedido", destacado: !!k.destacado, fotos: fotos, foto: "", codigos: (Array.isArray(k.productos) ? k.productos : []).map(String).slice(0, 6), topes: mapa(k.topes), base: mapa(k.base), sinOferta: mapa(k.sinOferta), lineas: mapa(k.lineas),
          promo: /^\/static\/img\/combos\/[\w-]+\.(webp|jpg|png)$/.test(k.promo || "") ? k.promo : "", imagen: /^\/static\/img\/combos\/[\w-]+\.(webp|jpg|png)$/.test(k.imagen || "") ? k.imagen : "" });
      });
      var todos = agrupar(DATA.productos);
      if (MOSTRAR) {
        // Solo los productos elegidos en el Excel ("¿Mostrar en página?" = Sí); lo de bodega siempre se ve
        GRUPOS = []; OCULTOS = [];
        todos.forEach(function (g) {
          var propio = g.vars.some(function (v) { return v.sku.indexOf("p:") !== 0; });
          (propio || MOSTRAR[g.linea] ? GRUPOS : OCULTOS).push(g);
        });
      } else { GRUPOS = todos; OCULTOS = []; }
      if (PROV) DATA.combos.forEach(otroSabor);
      // "Por separado" del combo: suma de hoy con el sabor más barato de cada producto (así el ahorro nunca se exagera ni se queda viejo)
      DATA.combos.forEach(function (k) {
        if (!k.codigos || !k.codigos.length) return;
        var suma = k.codigos.reduce(function (a, c) {
          var sku = skuDeCodigo(c), pr = sku ? opsCombo(k, c, sku).map(function (o) { return IDX[o.sku].precio; }) : [];
          var min = pr.length ? Math.min.apply(null, pr) : sku ? IDX[sku].precio : NaN;
          return a + min;
        }, 0);
        if (suma > 0) k.lista = suma;
      });
      if (PROV) DATA.combos = DATA.combos.filter(cuidarPrecio);
    }
    function armar() {
      armarDatos();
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
      if (np) partes.push(nb ? np.toLocaleString("es-MX") + " más bajo pedido" : np.toLocaleString("es-MX") + " productos sobre pedido · si pides a más tardar " + loteCuando() + ", llegan " + llegaCuando() + " o antes");
      var t = partes.join(" y ") + (f ? " · precios del " + f : "") + ".";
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
      if (!URL_APLICADA) { DATA = DATA || { productos: [], combos: [] }; armarDatos(); aplicarURL(); }
      armar();
      estado(textoEstado(origenProv) + (PROV ? "" : " No pudimos cargar el catálogo completo; inténtalo más tarde."));
      var inicial = skuDeCodigo(URL_INICIAL.p);
      if (inicial) { FICHA_EMPUJO = false; abrirFicha(inicial, true, false, !IDX[inicial].oferta); } // las ofertas del inicio ya anuncian su sabor
      else if (URL_INICIAL.combo) abrirCombo(URL_INICIAL.combo);
      else if (URL_INICIAL.stack) abrirStack();
      else if (URL_INICIAL.pedido && Object.keys(cart).length) abrirCart();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
