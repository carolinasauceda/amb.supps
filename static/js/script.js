var WA_NUMBER = "528683627506";
function link(m){return "https://wa.me/"+WA_NUMBER+"?text="+encodeURIComponent(m)}
document.querySelectorAll("a.wa[data-msg]").forEach(function(a){
  a.href=link(a.getAttribute("data-msg"));a.target="_blank";a.rel="noopener";
});

/*
 * Medición de clics hacia WhatsApp (Google Tag Manager).
 * Cada clic manda el evento "whatsapp_click" al dataLayer con:
 *   wa_origen   -> de dónde vino el clic: el atributo data-wa del botón
 *                  (hero, catalogo_creatina, promo_combo, boton_flotante...).
 *                  Si un botón nuevo no tiene data-wa, se usa el id de su sección.
 *   page_path   -> la página donde se hizo el clic (útil cuando haya más páginas).
 *   link_text, link_url -> texto y enlace del botón.
 * Al agregar un botón de WhatsApp nuevo, ponle data-wa="nombre_corto".
 */
function waTrack(e){
  var a = e.target.closest && e.target.closest('a[href*="wa.me"]');
  if (!a) return;
  if (e.type === "auxclick" && e.button !== 1) return; // solo clic con la rueda (abrir en pestaña nueva)
  var sec = a.closest("section[id]");
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: "whatsapp_click",
    wa_origen: a.getAttribute("data-wa") || (sec ? sec.id : "sin_etiqueta"),
    page_path: location.pathname,
    link_text: (a.textContent || "").trim(),
    link_url: a.href
  });
}
document.addEventListener("click", waTrack);
document.addEventListener("auxclick", waTrack);

/*
 * Medición de clics hacia las reseñas de Google (Google Tag Manager).
 * Cada clic en un enlace con data-resena manda el evento "resena_click" con:
 *   resena_origen -> el valor de data-resena (inicio, puntos_venta...).
 *   page_path     -> la página donde se hizo el clic.
 * Los enlaces apuntan a /resena, una página que manda al formulario de reseñas de Google (resena/index.html).
 */
function resenaTrack(e){
  var a = e.target.closest && e.target.closest("a[data-resena]");
  if (!a) return;
  if (e.type === "auxclick" && e.button !== 1) return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: "resena_click",
    resena_origen: a.getAttribute("data-resena"),
    page_path: location.pathname
  });
}
document.addEventListener("click", resenaTrack);
document.addEventListener("auxclick", resenaTrack);

/* Menú principal en celular: abre y cierra la lista con el botón ☰ */
(function () {
  var t = document.querySelector(".nav-toggle"), l = document.getElementById("nav-links");
  if (!t || !l) return;
  function set(abierto) {
    l.classList.toggle("abierto", abierto);
    t.setAttribute("aria-expanded", String(abierto));
    t.setAttribute("aria-label", abierto ? "Cerrar menú" : "Abrir menú");
    t.textContent = abierto ? "✕" : "☰";
  }
  t.addEventListener("click", function (e) { e.stopPropagation(); set(!l.classList.contains("abierto")); });
  document.addEventListener("click", function (e) { if (!l.contains(e.target)) set(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") set(false); });
  l.addEventListener("click", function (e) { if (e.target.closest("a")) set(false); });
})();

/* Submenú "Productos": abre con clic o teclado en computadora */
(function () {
  var sub = document.querySelector(".nav-sub"), b = sub && sub.querySelector(".nav-sub-toggle");
  if (!b) return;
  function set(abierto) {
    sub.classList.toggle("abierto", abierto);
    b.setAttribute("aria-expanded", String(abierto));
  }
  b.addEventListener("click", function (e) {
    e.stopPropagation();
    if (window.matchMedia("(max-width: 760px)").matches) return;
    set(!sub.classList.contains("abierto"));
  });
  document.addEventListener("click", function (e) { if (!sub.contains(e.target)) set(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") { set(false); } });
})();

/*
 * Carrusel del héroe (solo en el inicio). Cambian la foto, la frase y el segundo botón;
 * el título y el botón de WhatsApp quedan fijos.
 * La primera foto carga con la página; las demás (data-src) después, para no hacerla lenta.
 * Espera mientras el cursor, el dedo o el teclado están sobre la frase o los botones.
 * Se detiene con el botón de pausa o al elegir una foto, y no avanza sola si la persona
 * pidió menos animaciones en su equipo. Sin JavaScript se queda la primera foto.
 */
(function () {
  var caja = document.querySelector(".hero-fotos"), cuerpo = document.querySelector(".hero-carrusel .hero-body");
  if (!caja || !cuerpo) return;
  var SEGUNDOS = 8;
  var PAUSA = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 1h3.5v12H2zM8.5 1H12v12H8.5z"/></svg>';
  var SEGUIR = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 1l10 6-10 6z"/></svg>';
  var fotos = [caja.querySelector("img.activa")], puntos = [], actual = 0, reloj = null;
  var controles, boton, espera = false;
  var frases = cuerpo.querySelectorAll(".hero-frases > *"), enlaces = cuerpo.querySelectorAll(".hero-enlaces > *");

  // Muestra la frase o el botón de la foto "orden"; si a esa foto le falta, deja el primero.
  function mostrar(lista, orden) {
    var cual = lista[orden] ? orden : 0;
    [].forEach.call(lista, function (el, i) { el.classList.toggle("activa", i === cual); });
  }

  function ver(i) {
    fotos[actual].classList.remove("activa");
    puntos[actual].removeAttribute("aria-current");
    actual = i;
    fotos[actual].classList.add("activa");
    puntos[actual].setAttribute("aria-current", "true");
    var orden = [].indexOf.call(caja.querySelectorAll("img"), fotos[actual]);
    mostrar(frases, orden);
    mostrar(enlaces, orden);
  }
  function andar(si) {
    clearInterval(reloj);
    reloj = si ? setInterval(function () {
      if (!document.hidden && !espera) ver((actual + 1) % fotos.length);
    }, SEGUNDOS * 1000) : null;
    boton.innerHTML = si ? PAUSA : SEGUIR;
    boton.setAttribute("aria-label", si ? "Pausar el cambio de fotos" : "Reanudar el cambio de fotos");
  }
  function armar() {
    if (fotos.length < 2) return;
    controles = document.createElement("div");
    controles.className = "hero-controles";
    controles.setAttribute("role", "group");
    controles.setAttribute("aria-label", "Fotos de portada");
    boton = document.createElement("button");
    boton.type = "button";
    boton.className = "hero-pausa";
    boton.addEventListener("click", function () { andar(!reloj); });
    controles.appendChild(boton);
    fotos.forEach(function (f, i) {
      var p = document.createElement("button");
      p.type = "button";
      p.className = "hero-punto";
      p.setAttribute("aria-label", "Ver foto " + (i + 1) + " de " + fotos.length);
      p.addEventListener("click", function () { ver(i); andar(false); });
      controles.appendChild(p);
      puntos.push(p);
    });
    puntos[0].setAttribute("aria-current", "true");
    cuerpo.appendChild(controles);
    function detener() { espera = true; }
    function soltar() { espera = false; if (reloj) andar(true); } // vuelve a contar desde cero
    [cuerpo.querySelector(".hero-frases"), cuerpo.querySelector(".cta")].forEach(function (zona) {
      if (!zona) return;
      zona.addEventListener("pointerenter", detener);
      zona.addEventListener("pointerleave", soltar);
      zona.addEventListener("focusin", function (e) { if (e.target.matches(":focus-visible")) detener(); });
      zona.addEventListener("focusout", soltar);
    });
    andar(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  function cargar() {
    var resto = [].slice.call(caja.querySelectorAll("img[data-src]")), faltan = resto.length;
    function lista() {
      if (--faltan) return;
      // Si una foto no cargó, se deja fuera del carrusel
      fotos = fotos.concat(resto.filter(function (f) { return f.naturalWidth > 0; }));
      armar();
    }
    resto.forEach(function (f) {
      f.onload = f.onerror = lista;
      f.src = f.getAttribute("data-src");
    });
  }
  if (document.readyState === "complete") cargar();
  else window.addEventListener("load", cargar);
})();

/*
 * Medición del segundo botón del héroe: manda "hero_click" con hero_boton (data-hero: catalogo, proteina, preentreno, linea_mujer).
 * Sirve para saber qué foto y frase del carrusel funcionan mejor.
 */
document.addEventListener("click", function (e) {
  var a = e.target.closest && e.target.closest("a[data-hero]");
  if (!a) return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event: "hero_click", hero_boton: a.getAttribute("data-hero"), link_url: a.href });
});

/*
 * Medición de los botones al catálogo en las páginas de producto: manda "catalogo_click"
 * con catalogo_origen (data-catalogo: proteina_arriba, proteina_final, creatina_arriba, ...).
 */
document.addEventListener("click", function (e) {
  var a = e.target.closest && e.target.closest("a[data-catalogo]");
  if (!a) return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event: "catalogo_click", catalogo_origen: a.getAttribute("data-catalogo"), link_url: a.href });
});

/*
 * Lote semanal: los pedidos de lunes a sábado se piden al proveedor el domingo.
 * window.AMB_LOTE() da la fecha de cierre (sábado) del lote actual; los domingos ya cuenta el lote siguiente.
 * Llena cualquier elemento con data-lote="frase" | "cierre".
 */
// AJUSTE INTERNO: si el proveedor viene atrasado, poner 7 y publicar. Suma esos días a la fecha estimada que ve el
// cliente en toda la página (sin decirle por qué). Los comprobantes ya enviados conservan su fecha. Normal: 0.
var AMB_DIAS_EXTRA = 0;
window.AMB_LOTE = function (hoy) {
  hoy = hoy || new Date();
  var d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  var faltan = (6 - d.getDay() + 7) % 7; // días para el sábado (0 si hoy es sábado)
  if (d.getDay() === 0) faltan = 6; // domingo: ya es el lote siguiente
  var cierre = new Date(d.getFullYear(), d.getMonth(), d.getDate() + faltan);
  var fecha = cierre.toLocaleDateString("es-MX", { day: "numeric", month: "long" });
  var cuando = faltan === 0 ? "hoy sábado " + fecha : (faltan === 1 ? "mañana sábado " + fecha : "el sábado " + fecha);
  // Entrega estimada: 10 a 12 días después del cierre del lote (lo mismo que dicen las condiciones de compra)
  var a = new Date(cierre.getFullYear(), cierre.getMonth(), cierre.getDate() + 10 + AMB_DIAS_EXTRA), b = new Date(cierre.getFullYear(), cierre.getMonth(), cierre.getDate() + 12 + AMB_DIAS_EXTRA);
  function dm(x) { return x.toLocaleDateString("es-MX", { day: "numeric", month: "long" }); }
  var llega = "entre el " + (a.getMonth() === b.getMonth() ? a.getDate() : dm(a)) + " y el " + dm(b);
  return { cierre: cierre, fecha: fecha, cuando: cuando, llega: llega, extra: AMB_DIAS_EXTRA, frase: "Pide a más tardar " + cuando + "." };
};
(function () {
  var l = window.AMB_LOTE();
  document.querySelectorAll("[data-lote]").forEach(function (e) {
    var k = e.getAttribute("data-lote");
    if (k === "frase") e.textContent = l.frase;
    else if (k === "cierre") e.textContent = l.cuando;
    else if (k === "llega") e.textContent = "Pide a más tardar " + l.cuando + " y llega " + l.llega + ". Puede llegar antes.";
  });
})();

/* Carruseles del inicio (combos y ofertas): flechas en computadora (se desliza a mano; no se mueve solo).
   Cada carrusel usa las flechas de su propia sección. */
[].forEach.call(document.querySelectorAll(".cmb-carril, .dest-carril"), function (carril) {
  var seccion = carril.closest("section") || document;
  var flechas = [].slice.call(seccion.querySelectorAll(".cmb-flecha"));
  function paso() { var it = carril.querySelector("li"); return it ? it.getBoundingClientRect().width + 18 : 300; }
  function revisar() {
    var max = carril.scrollWidth - carril.clientWidth - 2;
    flechas.forEach(function (b) {
      b.hidden = max <= 0;
      b.disabled = b.dataset.dir === "-1" ? carril.scrollLeft <= 2 : carril.scrollLeft >= max;
    });
  }
  flechas.forEach(function (b) {
    b.addEventListener("click", function () {
      var suave = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      carril.scrollBy({ left: Number(b.dataset.dir) * paso() * Math.max(1, Math.floor(carril.clientWidth / paso())), behavior: suave ? "smooth" : "auto" });
    });
  });
  carril.addEventListener("scroll", revisar, { passive: true });
  window.addEventListener("resize", revisar);
  revisar();
  // Si destacados.js quita tarjetas (ofertas que ya terminaron), se revisan de nuevo las flechas
  carril.addEventListener("carril-cambio", revisar);
});

/* Combos y ofertas del inicio se deslizan solos, una tarjeta cada pocos segundos.
   - Se detienen si la persona toca, pasa el mouse o usa las flechas (siguen solos 8 s después),
     si el carrusel no está en pantalla o si la pestaña está escondida.
   - Al llegar al final regresan al inicio. Si casi todo cabe en pantalla, no se mueven.
   - En equipos modestos o con ahorro de datos avanzan más despacio; con "reducir movimiento" no se mueven.
   (Las demás animaciones del sitio están en static/js/animaciones.js.) */
(function () {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var n = navigator, c = n.connection || {};
  var modesto = c.saveData || /(^|-)2g|3g/.test(c.effectiveType || "") || (n.hardwareConcurrency || 4) <= 2 || (n.deviceMemory || 4) <= 2;
  var espera = modesto ? 5000 : 3500;
  [].forEach.call(document.querySelectorAll(".cmb-carril, .dest-carril"), function (carril) {
    var visible = false, pausaHasta = 0;
    function paso() { var it = carril.querySelector("li"); return it ? it.getBoundingClientRect().width + 18 : 300; }
    function avanzar() {
      if (!visible || document.hidden || Date.now() < pausaHasta) return;
      var max = carril.scrollWidth - carril.clientWidth - 2;
      if (max < paso() * 0.5) return;
      var destino = carril.scrollLeft >= max ? 0 : carril.scrollLeft + paso();
      carril.scrollTo({ left: destino, behavior: "smooth" });
    }
    function pausar() { pausaHasta = Date.now() + 8000; }
    ["pointerdown", "touchstart", "wheel", "focusin", "keydown"].forEach(function (ev) { carril.addEventListener(ev, pausar, { passive: true }); });
    carril.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") pausaHasta = Infinity; });
    carril.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") pausar(); });
    var sec = carril.closest("section");
    if (sec) [].forEach.call(sec.querySelectorAll(".cmb-flecha"), function (b) { b.addEventListener("click", pausar); });
    if ("IntersectionObserver" in window) new IntersectionObserver(function (es) { visible = es[0].isIntersecting; }, { threshold: 0.4 }).observe(carril);
    else visible = true;
    setInterval(avanzar, espera);
  });
})();

/* Pedido a la vista en todas las páginas: si hay productos guardados, aparece "Mi pedido" junto al menú y abre el pedido en el catálogo.
   En el catálogo no hace falta: ahí está su propia barra. También enseña "Mi último pedido" en el pie (comprobante y seguimiento). */
(function () {
  function leer(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  var u = leer("amb_ultimo_pedido"), a = document.querySelector("[data-ultimo-pedido]");
  if (a && u && typeof u.u === "string" && u.u.indexOf(location.origin + "/pedido/#") === 0) { a.href = u.u; a.textContent = "Mi último pedido (#" + String(u.f).replace(/\D/g, "") + ")"; a.hidden = false; }
  var nav = document.querySelector(".site-nav");
  if (!nav || document.body.classList.contains("pagina-catalogo")) return;
  function pintar() {
    var c = leer("amb_pedido_v1"), n = 0;
    if (c && typeof c === "object") Object.keys(c).forEach(function (k) { n += Math.max(0, Math.floor(Number(c[k])) || 0); });
    var b = nav.querySelector(".nav-pedido");
    if (!n) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement("a"); b.className = "nav-pedido"; b.href = "/catalogo/?pedido=1"; b.setAttribute("data-catalogo", "mi_pedido");
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1.2 11.2a1 1 0 0 1-1 .8H7.2a1 1 0 0 1-1-.8L5 8zM8.5 8V7a3.5 3.5 0 0 1 7 0v1"/></svg><span></span>';
      nav.insertBefore(b, nav.querySelector(".nav-cta"));
    }
    b.querySelector("span").textContent = n;
    b.setAttribute("aria-label", "Ver mi pedido: " + n + (n === 1 ? " pieza" : " piezas"));
  }
  pintar();
  window.addEventListener("pageshow", pintar); // al regresar con el botón Atrás
})();

/* Si una foto de producto no carga (algunas vienen de otro servidor), se deja el cuadro limpio en vez del ícono roto */
document.addEventListener("error", function (e) {
  var i = e.target;
  if (i && i.tagName === "IMG" && i.closest && i.closest(".dest-foto, .prod-foto")) i.style.visibility = "hidden";
}, true);
