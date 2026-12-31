/*
 * Destacados (inicio y páginas de producto): las tarjetas las escribe scripts/build-catalogo.js al publicar.
 * Como los precios cambian en AMB Control sin volver a publicar el sitio, aquí se actualizan en vivo
 * con la misma lista del proveedor que usa el catálogo (y se guarda en la misma caché, así el catálogo abre más rápido).
 * Si un producto ya no está en la lista, su tarjeta se quita. Si Firebase no responde, se queda el precio publicado.
 */
(function () {
  "use strict";
  var tarjetas = document.querySelectorAll(".dest-card[data-linea], .prod[data-linea]");
  if (!tarjetas.length || !window.fetch) return;

  var BASE = "https://firestore.googleapis.com/v1/projects/amb-control/databases/(default)/documents/publico/";
  var KEY = "amb_proveedor_v1"; // misma caché que static/js/catalogo.js
  var VIGENCIA = 10 * 60 * 1000;
  var NO_VENDER = /quemad|abiert|s\/cad|sell?o int\b|bolsa (poco )?rota/i;
  var CON_DETALLE = /golpe|rot[ao]s?\b|sin sello|abiert|\bcad\.?\s*\d/i; // van al Outlet: no cuentan para el "Desde"

  function lsGet() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function lsSet(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* sin espacio: no pasa nada */ } }
  function campo(f, k) { var v = f && f[k]; return !v ? "" : v.stringValue != null ? v.stringValue : v.integerValue != null ? v.integerValue : ""; }
  function doc(n) {
    return fetch(BASE + n).then(function (r) { if (!r.ok) throw new Error(n + " " + r.status); return r.json(); });
  }
  function pesos(n) { return "$" + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ","); }

  function filas() {
    var c = lsGet();
    if (c && Array.isArray(c.filas) && Date.now() - c.t < VIGENCIA) return Promise.resolve(c.filas);
    return doc("proveedor").then(function (d) {
      var f = d.fields || {};
      var meta = { partes: Number(campo(f, "partes")) || 0, dias: campo(f, "dias"), anticipo: campo(f, "anticipo"), actualizado: campo(f, "actualizado") };
      if (!meta.partes || meta.partes > 20) throw new Error("sin partes");
      var pedidos = [];
      for (var i = 1; i <= meta.partes; i++) pedidos.push(doc("proveedor_" + i));
      return Promise.all(pedidos).then(function (docs) {
        var todas = [];
        docs.forEach(function (x) { var s = campo(x.fields || {}, "json"); if (s) todas = todas.concat(JSON.parse(s)); });
        if (!todas.length) throw new Error("vacio");
        lsSet({ t: Date.now(), meta: meta, filas: todas });
        return todas;
      });
    });
  }

  // Igual que unirOfertas en static/js/catalogo.js: por sabor y tamaño queda el renglón más barato; es oferta si su nota
  // dice "oferta"/"rebajado", y el precio normal es el renglón más caro o la columna 10. Regresa la de mayor ahorro.
  var RE_OFERTA = /oferta|rebajad/i;
  function mejorOferta(renglones) {
    var porSabor = {}, mejor = null;
    renglones.forEach(function (f) {
      var k = (String(f[5] || "") + "|" + String(f[6] || "")).toLowerCase(), precio = Number(f[4]);
      var o = porSabor[k] || (porSabor[k] = { f: f, caro: precio });
      if (precio > o.caro) o.caro = precio;
      if (precio < Number(o.f[4])) o.f = f;
    });
    Object.keys(porSabor).forEach(function (k) {
      var o = porSabor[k], precio = Number(o.f[4]);
      if (!RE_OFERTA.test(String(o.f[7] || ""))) return;
      var antes = Math.max(o.caro, Number(o.f[9]) || 0), ahorro = antes > precio ? antes - precio : 0;
      if (ahorro && (!mejor || ahorro > mejor.ahorro)) mejor = { precio: precio, antes: ahorro ? antes : 0, ahorro: ahorro };
    });
    return mejor;
  }

  function quitar(a) { var li = a.parentNode; if (li && li.parentNode) li.parentNode.removeChild(li); }

  function actualizar(lista) {
    var porLinea = {};
    lista.forEach(function (f) {
      if (!Array.isArray(f) || /^outlet$/i.test(String(f[3] || "").trim())) return;
      var sabor = String(f[6] || ""), precio = Number(f[4]);
      if (!(precio > 0) || NO_VENDER.test(sabor) || CON_DETALLE.test(sabor)) return;
      var k = (String(f[1] || "").trim() + "|" + String(f[2] || "").trim()).toLowerCase();
      (porLinea[k] = porLinea[k] || []).push(f);
    });
    Array.prototype.forEach.call(tarjetas, function (a) {
      var renglones = porLinea[a.getAttribute("data-linea")];
      // Página de producto: si ya no viene en la lista, se queda la página pero sin precio
      if (!renglones && a.classList.contains("prod")) { var pp = a.querySelector(".dest-precio"); if (pp) pp.textContent = "Pregunta disponibilidad"; return; }
      if (!renglones) { quitar(a); return; }
      var el = a.querySelector(".dest-precio");
      if (a.hasAttribute("data-oferta")) {
        // Tarjeta de oferta: si ya no está en oferta se quita; si cambió, se actualizan precio, tachado y ahorro
        var o = mejorOferta(renglones);
        if (!o) { quitar(a); return; }
        if (el) {
          el.textContent = pesos(o.precio);
          if (o.antes) { var s = document.createElement("s"); s.textContent = pesos(o.antes); el.appendChild(document.createTextNode(" ")); el.appendChild(s); }
        }
        var ah = a.querySelector(".dest-ahorro");
        if (ah) ah.textContent = o.ahorro ? "Ahorras " + pesos(o.ahorro) : "Oferta";
        return;
      }
      var p = renglones.map(function (f) { return Number(f[4]); });
      var min = Math.min.apply(null, p), varios = p.some(function (x) { return x !== min; });
      if (el) el.textContent = (varios ? "Desde " : "") + pesos(min);
    });
    // Si se quitaron todas, se oculta la sección
    Array.prototype.forEach.call(document.querySelectorAll(".dest"), function (s) {
      if (!s.querySelector(".dest-card")) s.hidden = true;
    });
    // Avisa al carrusel (static/js/script.js) para que revise sus flechas
    Array.prototype.forEach.call(document.querySelectorAll(".dest-carril"), function (c) {
      try { c.dispatchEvent(new Event("carril-cambio")); } catch (e) { /* navegador viejo: no pasa nada */ }
    });
  }

  function iniciar() { filas().then(actualizar).catch(function (e) { if (window.console) console.warn("[destacados]", e && e.message); }); }

  // Se carga cuando la sección está por verse, para no gastar datos si nadie baja hasta ahí
  var seccion = tarjetas[0].closest ? tarjetas[0].closest(".dest, .prod") : null;
  if (seccion && "IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (e) {
      if (e.some(function (x) { return x.isIntersecting; })) { io.disconnect(); iniciar(); }
    }, { rootMargin: "400px 0px" });
    io.observe(seccion);
  } else {
    iniciar();
  }
})();
