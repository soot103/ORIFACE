import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// The palette is a contract: the built CSS must show the five tokens and
// ramp-derived values, not a minifier's rewritten literals. `transparent`
// becomes `#0000` under CSS minification, so it stays off.
//
// Two pages: the instrument at the base URL, and the dev page at /dev. The dev
// server answers /dev with /dev/ itself (it would otherwise fall back to the
// instrument page); the deployed site does the same in worker/index.js.
const devRedirect = {
  name: 'dev-page-redirect',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const url = req.url || '';
      if (url === '/dev' || url.startsWith('/dev?')) {
        res.statusCode = 302;
        res.setHeader('Location', `/dev/${url.slice(4)}`);
        res.end();
        return;
      }
      next();
    });
  },
};

export default defineConfig({
  plugins: [devRedirect],
  build: {
    cssMinify: false,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        dev: resolve(import.meta.dirname, 'dev/index.html'),
      },
    },
  },
});
