// Copia _headers y _redirects (carpeta cloudflare/) a dist/ para la publicación en Cloudflare.
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
for (const archivo of ['_headers', '_redirects']) {
  fs.copyFileSync(path.join(raiz, 'cloudflare', archivo), path.join(raiz, 'dist', archivo));
}
console.log('Archivos de Cloudflare copiados a dist/');
