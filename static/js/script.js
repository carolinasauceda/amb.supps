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
 * Los enlaces apuntan a /resena, que Netlify redirige al formulario de reseñas (ver netlify.toml).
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
 * Menú lateral (botón "Menú" arriba a la izquierda, en todas las páginas).
 * Se arma aquí para no repetir el mismo HTML en cada página.
 * Para cambiar las secciones, edita la lista MENU_AMB.
 * En el catálogo, los links ?cat=... filtran sin recargar (catalogo.js escucha "amb:filtro").
 */
var MENU_AMB = [
  { titulo: "Tienda", links: [
    ["Inicio", "/"],
    ["Destacados", "/catalogo/?cat=destacados"],
    ["Todo el catálogo", "/catalogo/"]
  ]},
  { titulo: "Categorías", links: [
    ["Proteínas", "/catalogo/?cat=proteinas"],
    ["Creatinas", "/catalogo/?cat=creatinas"],
    ["Preentrenos", "/catalogo/?cat=preentrenos"],
    ["Aminoácidos", "/catalogo/?cat=aminoacidos"],
    ["Quemadores", "/catalogo/?cat=quemadores"],
    ["Vitaminas y salud", "/catalogo/?cat=vitaminasysalud"],
    ["Snacks y bebidas", "/catalogo/?cat=snacksybebidas"],
    ["Accesorios", "/catalogo/?cat=accesorios"],
    ["Outlet", "/catalogo/?cat=outlet"]
  ]},
  { titulo: "AMB", links: [
    ["Línea mujer", "/productos/suplementos-mujer/"],
    ["Puntos de venta", "/puntos-de-venta/"],
    ["Preguntas frecuentes", "/#preguntas"]
  ]}
];
(function () {
  var header = document.querySelector(".site-header");
  if (!header) return;
  function mk(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

  var btn = mk("button", "menu-btn");
  btn.type = "button";
  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-controls", "menu-amb");
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-label", "Abrir menú");
  var ico = mk("i"); ico.setAttribute("aria-hidden", "true");
  ico.appendChild(mk("b")); ico.appendChild(mk("b")); ico.appendChild(mk("b"));
  btn.appendChild(ico); btn.appendChild(mk("span", null, "Menú"));
  header.insertBefore(btn, header.firstChild);

  var d = mk("div", "drawer"); d.id = "menu-amb";
  d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", "Menú");
  var fondo = mk("div", "drawer-fondo");
  var panel = mk("div", "drawer-panel");
  var head = mk("div", "drawer-head");
  head.appendChild(mk("b", null, "AMB SUPLEMENTOS"));
  var x = mk("button", "drawer-x", "✕"); x.type = "button"; x.setAttribute("aria-label", "Cerrar menú");
  head.appendChild(x);
  panel.appendChild(head);
  var nav = mk("nav"); nav.setAttribute("aria-label", "Secciones");
  var aqui = location.pathname + location.search;
  MENU_AMB.forEach(function (grupo) {
    nav.appendChild(mk("h3", null, grupo.titulo));
    var ul = mk("ul");
    grupo.links.forEach(function (l) {
      var li = mk("li"), a = mk("a", null, l[0]);
      a.href = l[1];
      if (l[1] === aqui || (l[1] === "/catalogo/" && aqui === "/catalogo/")) a.setAttribute("aria-current", "page");
      li.appendChild(a); ul.appendChild(li);
    });
    nav.appendChild(ul);
  });
  var wa = mk("a", "drawer-wa", "Escríbenos por WhatsApp");
  wa.href = link("Hola, vi su página web y tengo una pregunta.");
  wa.target = "_blank"; wa.rel = "noopener"; wa.setAttribute("data-wa", "menu_lateral");
  nav.appendChild(wa);
  panel.appendChild(nav);
  d.appendChild(fondo); d.appendChild(panel);
  document.body.appendChild(d);

  var ultimoFoco = null;
  function abrir() {
    ultimoFoco = document.activeElement;
    d.classList.add("abierto"); document.body.classList.add("drawer-abierto");
    btn.setAttribute("aria-expanded", "true");
    setTimeout(function () { x.focus(); }, 30);
  }
  function cerrar() {
    if (!d.classList.contains("abierto")) return;
    d.classList.remove("abierto"); document.body.classList.remove("drawer-abierto");
    btn.setAttribute("aria-expanded", "false");
    if (ultimoFoco && ultimoFoco.focus) ultimoFoco.focus();
  }
  btn.addEventListener("click", abrir);
  x.addEventListener("click", cerrar);
  fondo.addEventListener("click", cerrar);
  document.addEventListener("keydown", function (e) {
    if (!d.classList.contains("abierto")) return;
    if (e.key === "Escape") { cerrar(); return; }
    if (e.key === "Tab") { // el foco no se sale del menú
      var f = panel.querySelectorAll("a, button"), a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  });
  nav.addEventListener("click", function (e) {
    var a = e.target.closest("a");
    if (!a) return;
    // Ya estamos en el catálogo: filtrar sin recargar
    if (location.pathname === "/catalogo/" && a.pathname === "/catalogo/" && window.CustomEvent) {
      e.preventDefault();
      var cat = new URLSearchParams(a.search).get("cat") || "";
      document.dispatchEvent(new CustomEvent("amb:filtro", { detail: { cat: cat } }));
      nav.querySelectorAll("a[aria-current]").forEach(function (o) { o.removeAttribute("aria-current"); });
      a.setAttribute("aria-current", "page");
    }
    cerrar();
  });
})();
