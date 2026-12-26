/* Cuenta de emprendedor AMB (usuario y contraseña) — Firebase Auth y Firestore por REST, sin librerías.
   La sesión se guarda en este navegador; la contraseña nunca se guarda. */
(function () {
  "use strict";
  var KEY = "AIzaSyAMStu8zjcvsigXw0BpigKRwHWU6syI_qg"; // llave pública del proyecto amb-control (no es secreta)
  var AUTH = "https://identitytoolkit.googleapis.com/v1/accounts:";
  var TOKEN = "https://securetoken.googleapis.com/v1/token?key=" + KEY;
  var DOCS = "https://firestore.googleapis.com/v1/projects/amb-control/databases/(default)/documents/";
  var SES = "amb_emp_v1";

  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* nada */ } }

  var MENSAJES = {
    EMAIL_EXISTS: "Ese correo ya tiene cuenta. Entra con tu contraseña.",
    EMAIL_NOT_FOUND: "Correo o contraseña incorrectos.",
    INVALID_PASSWORD: "Correo o contraseña incorrectos.",
    INVALID_LOGIN_CREDENTIALS: "Correo o contraseña incorrectos.",
    USER_DISABLED: "Esta cuenta está desactivada. Escríbenos por WhatsApp.",
    INVALID_EMAIL: "Revisa tu correo.",
    WEAK_PASSWORD: "La contraseña debe tener al menos 8 caracteres.",
    TOO_MANY_ATTEMPTS_TRY_LATER: "Demasiados intentos. Espera unos minutos."
  };
  function errorDe(d) {
    var c = d && d.error && d.error.message ? String(d.error.message).split(" ")[0] : "";
    var e = new Error(MENSAJES[c] || "No se pudo completar. Inténtalo de nuevo."); e.code = c; return e;
  }
  function post(url, body, form) {
    return fetch(url, { method: "POST", headers: { "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json" }, body: form ? body : JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw errorDe(d); return d; }); });
  }
  function guardar(d) {
    var s = { uid: d.localId || d.user_id, email: d.email || (lsGet(SES) || {}).email || "", idToken: d.idToken || d.id_token,
      refresh: d.refreshToken || d.refresh_token, exp: Date.now() + (Number(d.expiresIn || d.expires_in) || 3600) * 1000 };
    lsSet(SES, s); return s;
  }

  /* Firestore REST: convertir valores */
  function aFs(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === "boolean") return { booleanValue: v };
    if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(aFs) } };
    if (typeof v === "object") { var f = {}; Object.keys(v).forEach(function (k) { f[k] = aFs(v[k]); }); return { mapValue: { fields: f } }; }
    return { stringValue: String(v) };
  }
  function deFs(x) {
    if (!x) return null;
    if ("stringValue" in x) return x.stringValue;
    if ("booleanValue" in x) return x.booleanValue;
    if ("integerValue" in x) return Number(x.integerValue);
    if ("doubleValue" in x) return x.doubleValue;
    if ("nullValue" in x) return null;
    if ("timestampValue" in x) return x.timestampValue;
    if ("arrayValue" in x) return (x.arrayValue.values || []).map(deFs);
    if ("mapValue" in x) { var o = {}, f = x.mapValue.fields || {}; Object.keys(f).forEach(function (k) { o[k] = deFs(f[k]); }); return o; }
    return null;
  }
  function campos(doc) { var o = {}, f = (doc && doc.fields) || {}; Object.keys(f).forEach(function (k) { o[k] = deFs(f[k]); }); return o; }

  var C = {
    sesion: function () { var s = lsGet(SES); return s && s.refresh && s.uid ? s : null; },
    // Devuelve la sesión con un token vigente (lo renueva solo); null si no hay sesión
    token: function () {
      var s = C.sesion();
      if (!s) return Promise.resolve(null);
      if (s.idToken && s.exp > Date.now() + 60000) return Promise.resolve(s);
      return post(TOKEN, "grant_type=refresh_token&refresh_token=" + encodeURIComponent(s.refresh), true)
        .then(guardar, function (e) { if (/TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN/.test(e.code || "")) lsSet(SES, null); return null; });
    },
    entrar: function (email, pass) { return post(AUTH + "signInWithPassword?key=" + KEY, { email: email, password: pass, returnSecureToken: true }).then(guardar); },
    registrar: function (email, pass) { return post(AUTH + "signUp?key=" + KEY, { email: email, password: pass, returnSecureToken: true }).then(guardar); },
    olvide: function (email) { return post(AUTH + "sendOobCode?key=" + KEY, { requestType: "PASSWORD_RESET", email: email }); },
    salir: function () { lsSet(SES, null); },
    // Lee un documento con la sesión (o sin ella). null si no existe o no hay permiso.
    leer: function (ruta) {
      return C.token().then(function (s) {
        var h = s ? { Authorization: "Bearer " + s.idToken } : {};
        return fetch(DOCS + ruta, { headers: h }).then(function (r) { return r.ok ? r.json().then(campos) : null; });
      }).catch(function () { return null; });
    },
    crear: function (col, id, datos) {
      return C.token().then(function (s) {
        var f = {}; Object.keys(datos).forEach(function (k) { f[k] = aFs(datos[k]); });
        var h = { "Content-Type": "application/json" }; if (s) h.Authorization = "Bearer " + s.idToken;
        return fetch(DOCS + col + "?documentId=" + encodeURIComponent(id), { method: "POST", keepalive: true, headers: h, body: JSON.stringify({ fields: f }) })
          .then(function (r) { if (!r.ok) throw new Error("No se pudo guardar"); return r; });
      });
    },
    // Perfil del emprendedor: { nombre, estado: "pendiente" | "activo" | "desactivado", ... } o null
    perfil: function () { var s = C.sesion(); return s ? C.leer("emprendedores/" + s.uid) : Promise.resolve(null); },
    // Precio mínimo por código (solo cuentas activas lo pueden leer)
    pisos: function () {
      return C.leer("emp/lista").then(function (d) { if (!d || !d.json) return null; try { return JSON.parse(d.json); } catch (e) { return null; } });
    },
    // Código aleatorio seguro (para claves de seguimiento)
    aleatorio: function (n, abc) {
      abc = abc || "abcdefghijkmnpqrstuvwxyz23456789"; var out = "", b = new Uint8Array(n);
      (window.crypto || window.msCrypto).getRandomValues(b);
      for (var i = 0; i < n; i++) out += abc.charAt(b[i] % abc.length);
      return out;
    }
  };
  window.AMBCuenta = C;
})();
