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

  var FUENTE = "https://firestore.googleapis.com/v1/projects/amb-control/databases/(default)/documents/publico/catalogo";
  var WA = "528683627506";
  var CACHE_KEY = "amb_catalogo_v1";
  var CART_KEY = "amb_pedido_v1";
  var TIMEOUT_MS = 9000;
  var MAX_QTY = 20;

  var ORDEN_ESTADO = { "Disponible": 0, "Últimas piezas": 1, "En tienda": 2, "Bajo pedido": 3 };
  var ORDEN_CAT = ["Proteínas", "Preentrenos", "Creatinas", "Quemadores", "Aminoácidos", "Vitaminas", "Accesorios", "Otros"];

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

  /* ---------- agrupar sabores del mismo producto en una sola tarjeta ---------- */
  function agrupar(prods) {
    var grupos = {}, orden = [];
    prods.forEach(function (p) {
      var k = (p.marca + "|" + p.nombre + "|" + p.pres).toLowerCase();
      if (!grupos[k]) { grupos[k] = { key: k, cat: p.cat, marca: p.marca, nombre: p.nombre, pres: p.pres, vars: [] }; orden.push(k); }
      grupos[k].vars.push(p);
    });
    return orden.map(function (k) {
      var g = grupos[k];
      g.vars.sort(function (a, b) { return (ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]) || a.sabor.localeCompare(b.sabor, "es"); });
      g.mejor = ORDEN_ESTADO[g.vars[0].estado];
      g.texto = (g.marca + " " + g.nombre + " " + g.pres + " " + g.cat + " " + g.vars.map(function (v) { return v.sabor; }).join(" ")).toLowerCase();
      return g;
    }).sort(function (a, b) {
      var ca = ORDEN_CAT.indexOf(a.cat), cb = ORDEN_CAT.indexOf(b.cat);
      if (ca < 0) ca = 99; if (cb < 0) cb = 99;
      return (a.mejor - b.mejor) || (ca - cb) || a.marca.localeCompare(b.marca, "es") || a.nombre.localeCompare(b.nombre, "es");
    });
  }

  function sinAcentos(s) { return s.normalize ? s.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : s; }

  /* ---------- estado de la página ---------- */
  var DATA = null, GRUPOS = [], IDX = {}, FILTRO = "Todos", Q = "";
  var cart = lsGet(CART_KEY) || {};
  if (typeof cart !== "object" || Array.isArray(cart)) cart = {};

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function badge(estado) {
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
    if (info.marca) t.appendChild(el("span", "cat-et-marca", info.marca));
    t.appendChild(el("span", "cat-et-nombre", info.nombre));
    if (info.pres) t.appendChild(el("span", "cat-et-pres", info.pres));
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
    top.appendChild(el("span", "k", (g.marca || g.cat).toUpperCase()));
    var b = badge(sel.estado); top.appendChild(b);
    body.appendChild(top);
    body.appendChild(el("h3", null, g.nombre));
    if (g.pres) body.appendChild(el("p", "cat-pres", g.pres));

    var saborSel = null;
    if (g.vars.length > 1) {
      var lab = el("label", "cat-sabor");
      lab.appendChild(el("span", "sr-only", "Sabor de " + alt));
      saborSel = el("select");
      g.vars.forEach(function (v) {
        var o = el("option", null, (v.sabor || "Sin sabor") + (v.estado !== "Disponible" ? " · " + v.estado : ""));
        o.value = v.sku;
        saborSel.appendChild(o);
      });
      lab.appendChild(saborSel);
      body.appendChild(lab);
    } else if (sel.sabor) {
      body.appendChild(el("p", "cat-pres", sel.sabor));
    }

    var donde = el("p", "cat-donde", sel.donde);
    body.appendChild(donde);

    var pie = el("div", "cat-pie");
    var precio = el("span", "cat-precio");
    pie.appendChild(precio);
    var btn = el("button", "btn cat-add");
    btn.type = "button";
    pie.appendChild(btn);
    body.appendChild(pie);
    card.appendChild(body);

    function pintar() {
      precio.textContent = sel.precio ? money(sel.precio) : "Precio por WhatsApp";
      precio.classList.toggle("sin-precio", !sel.precio);
      var nb = badge(sel.estado); top.replaceChild(nb, top.lastChild);
      donde.textContent = sel.donde || "";
      donde.hidden = !sel.donde;
      if (sel.foto) {
        var img = fotoBox.querySelector("img");
        if (img) { if (img.getAttribute("src") !== sel.foto) img.src = sel.foto; }
        else { var nuevo = imagen(sel.foto, g); card.replaceChild(nuevo, fotoBox); fotoBox = nuevo; }
      }
      var q = cart[sel.sku] || 0;
      if (!sel.precio) { btn.textContent = "Preguntar"; }
      else { btn.textContent = q ? "Agregado (" + q + ")" : "Agregar"; }
      btn.classList.toggle("en-pedido", q > 0);
      btn.setAttribute("aria-label", (sel.precio ? "Agregar al pedido: " : "Preguntar por: ") + alt + (sel.sabor ? " sabor " + sel.sabor : ""));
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
      btn.textContent = q ? "Agregado (" + q + ")" : "Agregar";
      btn.classList.toggle("en-pedido", q > 0);
      btn.setAttribute("aria-label", "Agregar al pedido: " + k.nombre);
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

  function pintarGrid() {
    var grid = $("cat-grid");
    grid.textContent = "";
    grid.removeAttribute("aria-busy");
    var q = sinAcentos(Q.toLowerCase().trim());
    var lista = GRUPOS.filter(function (g) {
      if (FILTRO !== "Todos" && FILTRO !== "Combos" && g.cat !== FILTRO) return false;
      if (FILTRO === "Combos") return false;
      return !q || sinAcentos(g.texto).indexOf(q) >= 0;
    });
    lista.forEach(function (g) { grid.appendChild(tarjetaProducto(g)); });

    var cs = $("combos"), cg = $("combo-grid");
    cg.textContent = "";
    var combos = DATA.combos.filter(function (k) {
      if (FILTRO !== "Todos" && FILTRO !== "Combos") return false;
      return !q || sinAcentos((k.nombre + " " + k.incluye).toLowerCase()).indexOf(q) >= 0;
    });
    combos.forEach(function (k) { cg.appendChild(tarjetaCombo(k)); });
    cs.hidden = !combos.length;

    grid.hidden = FILTRO === "Combos";
    if (!lista.length && !combos.length) {
      grid.hidden = false;
      var vacio = el("div", "cat-vacio");
      vacio.appendChild(el("p", null, q ? "No encontramos \u201c" + Q.trim() + "\u201d en el catálogo." : "No hay productos en esta categoría por ahora."));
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
    return p && p.precio ? { id: id, nombre: nombreItem(p), precio: p.precio } : null;
  }
  function nombreItem(p) {
    return [p.marca, p.nombre, p.pres].filter(Boolean).join(" ") + (p.sabor ? " (" + p.sabor + ")" : "");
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
      if (!it || !(q > 0)) { delete cart[id]; return; }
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

    var lineas = items.map(function (it) { return "• " + it.q + " × " + it.nombre + " — " + money(it.q * it.precio); });
    var msg = "Hola, quiero hacer este pedido desde la página:\n" + lineas.join("\n") +
      "\n\nTotal estimado: " + money(total) + "\n¿Me confirman disponibilidad y entrega?";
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
        if (!p.precio) return;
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
    var qTimer;
    $("cat-q").addEventListener("input", function () {
      var v = this.value;
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { Q = v; if (DATA) pintarGrid(); }, 150);
    });

    cargar().then(function (r) {
      DATA = r.data;
      IDX = {};
      DATA.productos.forEach(function (p) { IDX[p.sku] = p; });
      GRUPOS = agrupar(DATA.productos);
      chips();
      pintarGrid();
      guardarCart();
      if (r.origen === "vivo") schemaEnVivo();
      var f = fechaBonita(DATA.actualizado);
      if (r.origen === "cache") estado("Sin conexión con el catálogo en vivo. Mostramos la última lista guardada" + (f ? " (" + f + ")" : "") + ". Confirma precios por WhatsApp.");
      else estado(plural(GRUPOS.length, "producto", "productos") + (DATA.combos.length ? " y " + plural(DATA.combos.length, "combo", "combos") : "") + (f ? " · precios actualizados el " + f : "") + ".");
    }).catch(function () { error(); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
