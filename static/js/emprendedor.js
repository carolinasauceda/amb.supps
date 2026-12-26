/* Página /emprendedor/: entrar, solicitar cuenta y ver el estado de la cuenta */
(function () {
  "use strict";
  var C = window.AMBCuenta; if (!C) return;
  function $(id) { return document.getElementById(id); }
  var WA = "528683627506";

  function tab(cual) {
    var reg = cual === "registro";
    $("tab-entrar").setAttribute("aria-pressed", String(!reg));
    $("tab-registro").setAttribute("aria-pressed", String(reg));
    $("f-entrar").hidden = reg; $("f-registro").hidden = !reg;
  }
  $("tab-entrar").addEventListener("click", function () { tab("entrar"); });
  $("tab-registro").addEventListener("click", function () { tab("registro"); });

  function msg(id, t, bien) { var m = $(id); m.textContent = t || ""; m.className = "emp-msg" + (bien ? " bien" : ""); }
  function ocupado(form, si) { form.querySelectorAll("button, input").forEach(function (x) { x.disabled = si; }); }

  function mostrarEstado(p) {
    $("emp-acceso").hidden = true; $("emp-estado").hidden = false;
    var acc = $("s-acciones"); acc.textContent = "";
    var nombre = p && p.nombre ? String(p.nombre).split(" ")[0] : "";
    if (p && p.estado === "activo") {
      $("s-titulo").textContent = "Cuenta activa" + (nombre ? ", " + nombre : "");
      $("s-texto").textContent = "En el catálogo verás el modo emprendedor y tu descuento se aplica solo en tu pedido.";
      var a = document.createElement("a"); a.className = "btn"; a.href = "/catalogo/"; a.textContent = "Ir al catálogo"; acc.appendChild(a);
    } else if (p && p.estado === "desactivado") {
      $("s-titulo").textContent = "Cuenta desactivada";
      $("s-texto").textContent = "Escríbenos por WhatsApp si crees que es un error.";
      acc.appendChild(botonWa("Hola, mi cuenta de emprendedor AMB aparece desactivada."));
    } else {
      $("s-titulo").textContent = "Solicitud en revisión" + (nombre ? ", " + nombre : "");
      $("s-texto").textContent = "Te avisamos por WhatsApp cuando tu cuenta quede activa. Mientras, puedes comprar a precio normal.";
      acc.appendChild(botonWa("Hola, acabo de solicitar mi cuenta de emprendedor AMB" + (p && p.nombre ? " a nombre de " + p.nombre : "") + "."));
    }
  }
  function botonWa(texto) {
    var a = document.createElement("a"); a.className = "btn wa"; a.target = "_blank"; a.rel = "noopener";
    a.href = "https://wa.me/" + WA + "?text=" + encodeURIComponent(texto); a.textContent = "Escribir por WhatsApp"; return a;
  }
  function revisar() {
    if (!C.sesion()) return;
    C.perfil().then(function (p) { if (C.sesion()) mostrarEstado(p); });
  }

  $("f-entrar").addEventListener("submit", function (e) {
    e.preventDefault(); var f = this;
    var email = $("e-email").value.trim(), pass = $("e-pass").value;
    if (!email || !pass) return msg("e-msg", "Escribe tu correo y tu contraseña.");
    ocupado(f, true); msg("e-msg", "Entrando…", true);
    C.entrar(email, pass).then(function () { $("e-pass").value = ""; msg("e-msg", ""); return C.perfil(); })
      .then(function (p) { mostrarEstado(p); }, function (err) { msg("e-msg", err.message); })
      .then(function () { ocupado(f, false); });
  });
  $("e-olvide").addEventListener("click", function () {
    var email = $("e-email").value.trim();
    if (!email) return msg("e-msg", "Escribe tu correo arriba y vuelve a tocar aquí.");
    C.olvide(email).then(function () { msg("e-msg", "Si ese correo tiene cuenta, te llegó un enlace para cambiar tu contraseña.", true); },
      function () { msg("e-msg", "Si ese correo tiene cuenta, te llegó un enlace para cambiar tu contraseña.", true); });
  });

  $("f-registro").addEventListener("submit", function (e) {
    e.preventDefault(); var f = this;
    var d = { nombre: $("r-nombre").value.trim().slice(0, 60), telefono: $("r-tel").value.replace(/[^\d+]/g, "").slice(0, 15),
      negocio: $("r-negocio").value.trim().slice(0, 60), email: $("r-email").value.trim().slice(0, 100) };
    var pass = $("r-pass").value;
    if (d.nombre.length < 3) return msg("r-msg", "Escribe tu nombre completo.");
    if (d.telefono.replace(/\D/g, "").length < 10) return msg("r-msg", "Escribe tu WhatsApp a 10 dígitos.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return msg("r-msg", "Revisa tu correo.");
    if (pass.length < 8) return msg("r-msg", "La contraseña debe tener al menos 8 caracteres.");
    ocupado(f, true); msg("r-msg", "Enviando…", true);
    C.registrar(d.email, pass).then(function (s) {
      $("r-pass").value = "";
      d.estado = "pendiente"; d.creado = new Date().toISOString();
      return C.crear("emprendedores", s.uid, d).then(function () { mostrarEstado(d); });
    }).catch(function (err) { msg("r-msg", err.message); }).then(function () { ocupado(f, false); });
  });

  $("s-salir").addEventListener("click", function () { C.salir(); $("emp-estado").hidden = true; $("emp-acceso").hidden = false; tab("entrar"); });
  revisar();
})();
