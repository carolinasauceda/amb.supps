/*
 * Animaciones del sitio (se carga en todas las páginas públicas).
 *  - Las secciones y sus tarjetas aparecen al bajar (las tarjetas, una tras otra).
 *    En secciones más altas que la pantalla (Socios, condiciones...) aparece cada bloque por separado.
 *    La cuadrícula del catálogo no se anima, para que buscar y filtrar se sienta inmediato.
 *  - Los logos de marcas se deslizan solos en un ciclo continuo cuando son 6 o más (se detienen al pasar el mouse).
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
  if (lista && lista.children.length >= 6) {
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
  var alto = window.innerHeight || 800;
  // La cuadrícula del catálogo y lo que está dentro de ventanas (ficha, carrito) no se anima
  var excluir = function (el) { return el.closest("dialog") || el.querySelector("#cat-grid") || el.closest(".cat-grid"); };
  // Cada sección debajo de la portada (la franja de confianza entra por sus tarjetas).
  // Si la sección es más alta que la pantalla, entran sus bloques uno por uno.
  cada("main section:not(.confianza-sec)", function (s) {
    if (excluir(s)) return;
    if (s.offsetHeight > alto * 0.9) {
      Array.prototype.forEach.call(s.children, function (h) { if (!excluir(h) && !h.hidden) marcar(h, 0); });
    } else {
      marcar(s, 0);
    }
  });
  // Tarjetas que entran una tras otra (máximo 5 escalones para que no tarde)
  var grupos = [
    [".confianza > li", false],
    [".steps > .step", false],
    [".por-que-lista > li", false],
    [".insta > li", false],
    [".grid > *", false],                       // tarjetas de las páginas de producto y puntos de venta
    [".cates > li", false],
    [".recos > li", false],
    [".soc-pasos > li", false],
    [".cto-medios > li", false],
    [".checks > li", false],
    [".emp-lista > li", false],
    ["#preguntas details", false],
    ["main section:not(#marcas) .brands > li, #marcas .brands:not(.en-marcha) > li", false],
    [".dest-lista > li", true],                 // en carrusel: solo se desvanecen (subir las recortaría)
    [".cmb-pista > li:not([aria-hidden])", true]
  ];
  grupos.forEach(function (g) {
    cada(g[0], function (el) {
      if (excluir(el) || el.classList.contains("revela")) return;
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
