/* Vista previa compacta de las publicaciones de Instagram (Decap CMS).
 * Muestra las 6 imágenes tal como las recorta el sitio (cuadradas, 1:1), en 3 columnas,
 * usando los estilos reales de la página (/static/css/style.css). */
(function () {
  if (!window.CMS) { return; }

  CMS.registerPreviewStyle('/static/css/style.css');
  CMS.registerPreviewStyle('/admin/preview.css');

  var InstagramPreview = createClass({
    render: function () {
      var entry = this.props.entry;
      var getAsset = this.props.getAsset;
      var posts = entry.getIn(['data', 'posts']);
      var items = posts && posts.toJS ? posts.toJS() : [];

      var cells = items.map(function (p, i) {
        var src = '';
        if (p && p.image) {
          var a = getAsset(p.image);
          src = a && a.url ? a.url : String(a || '');
        }
        return h('li', { key: i },
          h('a', { href: '#', onClick: function (e) { e.preventDefault(); } },
            src
              ? h('img', { src: src, alt: (p && p.alt) || '' })
              : h('span', { className: 'vacio' }, 'Sin imagen')
          )
        );
      });

      return h('div', { className: 'vista-previa' },
        h('h2', {}, 'Síguenos en Instagram'),
        h('p', { className: 'sub' }, 'Así se verán en el sitio (las imágenes se recortan cuadradas).'),
        h('ul', { className: 'insta' }, cells)
      );
    }
  });

  CMS.registerPreviewTemplate('instagram', InstagramPreview);

  /* Vista previa de los puntos de venta: las mismas tarjetas que en /puntos-de-venta/ */
  var PuntosPreview = createClass({
    render: function () {
      var entry = this.props.entry;
      var getAsset = this.props.getAsset;
      var puntos = entry.getIn(['data', 'puntos']);
      var items = puntos && puntos.toJS ? puntos.toJS() : [];

      var cards = items.map(function (p, i) {
        p = p || {};
        var asset = function (v) {
          if (!v) return '';
          var a = getAsset(v);
          return a && a.url ? a.url : String(a || '');
        };
        var logo = asset(p.logo);
        var foto = asset(p.foto);
        var datos = [h('li', { key: 'd' }, '📍 ' + (p.direccion || 'Sin dirección'))];
        if (p.horario) datos.push(h('li', { key: 'h' }, '🕒 ' + p.horario));
        if (p.telefono) datos.push(h('li', { key: 't' }, '📞 ' + p.telefono));
        var botones = [h('span', { key: 'm', className: 'btn' }, 'Cómo llegar')];
        botones.push(h('span', { key: 'i', className: 'btn ghost' }, p.instagram ? 'Ver Instagram' : 'Pedir por WhatsApp'));
        return h('article', { key: i, className: 'card pv-card' },
          foto ? h('div', { className: 'pv-foto' }, h('img', { src: foto, alt: '' })) : null,
          logo ? h('div', { className: 'pv-logo' }, h('img', { src: logo, alt: '' })) : null,
          h('span', { className: 'k' }, String(p.tipo || 'Punto de venta').toUpperCase()),
          h('h3', {}, p.nombre || 'Sin nombre'),
          h('ul', { className: 'pv-datos' }, datos),
          h('div', { className: 'card-actions' }, botones)
        );
      });

      return h('div', { className: 'vista-previa' },
        h('h2', {}, 'Dónde encontrarnos'),
        h('p', { className: 'sub' }, items.length
          ? 'Así se verán en la página de puntos de venta.'
          : 'Aún no hay puntos de venta: la página queda oculta hasta que agregues el primero.'),
        items.length ? h('div', { className: 'grid pv-grid' }, cards) : null
      );
    }
  });

  CMS.registerPreviewTemplate('puntos_venta', PuntosPreview);
})();
