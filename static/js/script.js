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
