/*
 * Animaciones de la página de inicio (solo se carga ahí).
 *  - Las secciones y sus tarjetas aparecen al bajar (las tarjetas, una tras otra).
 *  - Los logos de marcas se deslizan solos en un ciclo continuo (se detienen al pasar el mouse).
 *  - Los efectos al pasar el mouse y la entrada de la portada están en style.css, bajo la clase .anima.
 * Si la persona pidió "reducir movimiento" en su equipo, no se activa nada.
 * Si este archivo no carga, todo se ve normal: nada se oculta sin esta clase.
 */
(function () {
  "use strict";
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var raiz = document.documentElement;
  raiz.classList.add("anima");
  var cada = function (sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); };

  /* ---------- Marcas en movimiento continuo ---------- */
  var lista = document.querySelector("#marcas .brands");
  if (lista && lista.children.length > 3) {
    var carril = document.createElement("div");
    carril.className = "brands-carril";
    lista.parentNode.insertBefore(carril, lista);
    carril.appendChild(lista);
    // Se duplican los logos para que el ciclo no tenga cortes; la copia no la leen los lectores de pantalla ni el tabulador
    Array.prototype.slice.call(lista.children).forEach(function (li) {
      var copia = li.cloneNode(true);
      copia.setAttribute("aria-hidden", "true");
      Array.prototype.forEach.call(copia.querySelectorAll("a"), function (a) { a.tabIndex = -1; });
      Array.prototype.forEach.call(copia.querySelectorAll("img"), function (img) { img.alt = ""; img.loading = "eager"; });
      lista.appendChild(copia);
    });
    lista.style.setProperty("--dur", Math.round(lista.children.length / 2 * 3.2) + "s");
    lista.classList.add("en-marcha");
  }

  /* ---------- Aparición al bajar ---------- */
  if (!("IntersectionObserver" in window)) return;
  var objetivos = [];
  function marcar(el, retraso, sinSubir) {
    el.classList.add("revela");
    if (retraso) el.style.setProperty("--d", retraso + "ms");
    if (sinSubir) el.style.setProperty("--y", "0px");
    objetivos.push(el);
  }
  // Cada sección debajo de la portada (la franja de confianza entra por sus tarjetas)
  cada("main section:not(.confianza-sec)", function (s) { marcar(s, 0); });
  // Tarjetas que entran una tras otra (máximo 5 escalones para que no tarde)
  var grupos = [
    [".confianza > li", false],
    [".steps > .step", false],
    [".por-que-lista > li", false],
    [".insta > li", false],
    [".dest-lista > li", true],                 // en carrusel: solo se desvanecen (subir las recortaría)
    [".cmb-pista > li:not([aria-hidden])", true]
  ];
  grupos.forEach(function (g) {
    cada(g[0], function (el, i) {
      var hermanos = Array.prototype.indexOf.call(el.parentNode.children, el);
      marcar(el, 120 + Math.min(hermanos, 5) * 90, g[1]);
    });
  });

  var io = new IntersectionObserver(function (entradas) {
    entradas.forEach(function (e) {
      if (!e.isIntersecting) return;
      e.target.classList.add("visible");
      io.unobserve(e.target);
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
  objetivos.forEach(function (el) { io.observe(el); });
})();
