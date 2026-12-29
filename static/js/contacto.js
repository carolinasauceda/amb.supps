/*
 * Formulario de /contacto/: arma el mensaje y abre WhatsApp con el texto listo.
 * No manda ni guarda nada: lo que escribe la persona solo viaja en el link de WhatsApp.
 * Manda el evento "whatsapp_click" (wa_origen: contacto_formulario) igual que los demás botones de WhatsApp.
 */
(function () {
  "use strict";
  var form = document.getElementById("cto-form");
  if (!form) return;
  var WA = "528683627506";
  var $ = function (id) { return document.getElementById(id); };

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var nombre = $("cto-nombre").value.trim();
    var motivo = $("cto-motivo").value;
    var texto = $("cto-texto").value.trim();
    var msg = $("cto-msg");
    if (!nombre || !texto) {
      msg.textContent = !nombre ? "Escribe tu nombre." : "Escribe tu mensaje.";
      (!nombre ? $("cto-nombre") : $("cto-texto")).focus();
      return;
    }
    msg.textContent = "";
    var mensaje = "Hola, soy " + nombre + ". Les escribo desde la página de contacto.\n" + motivo + ".\n\n" + texto;
    var url = "https://wa.me/" + WA + "?text=" + encodeURIComponent(mensaje);
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: "whatsapp_click", wa_origen: "contacto_formulario", wa_motivo: motivo, page_path: location.pathname, link_url: "https://wa.me/" + WA });
    // (con "noopener" window.open siempre regresa null; por eso se corta el vínculo a mano)
    var w = window.open(url, "_blank");
    if (w) w.opener = null;
    else location.href = url; // si el navegador bloqueó la pestaña nueva, se abre aquí mismo
  });
})();
