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
