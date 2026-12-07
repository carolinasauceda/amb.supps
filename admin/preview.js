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
})();
