import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import sitemap from '@astrojs/sitemap';

// https://astro.build/config
// Dominio custom en GitHub Pages:
//   site  -> dominio final (https://pypelectricidad.com.ar)
//   base  -> raíz del dominio
export default defineConfig({
  site: 'https://pypelectricidad.com.ar',
  base: '/',
  output: 'static',
  // Productos duplicados heredados de la migración WP (-N, copia-de-*)
  redirects: {
    '/tienda/gabinete-estanco-con-bandeja-300-x-300-mm-1': '/tienda/gabinete-estanco-con-bandeja-300-x-300-mm',
    '/en/catalog/gabinete-estanco-con-bandeja-300-x-300-mm-1': '/en/catalog/gabinete-estanco-con-bandeja-300-x-300-mm',
    '/tienda/copia-de-conector-de-cobre-tipo-c': '/tienda/conector-de-cobre-tipo-c',
    '/en/catalog/copia-de-conector-de-cobre-tipo-c': '/en/catalog/conector-de-cobre-tipo-c',
    '/tienda/copia-para-bornera-de-distribucion': '/tienda/caja-para-bornera-de-distribucion',
    '/en/catalog/copia-para-bornera-de-distribucion': '/en/catalog/caja-para-bornera-de-distribucion',
  },
  integrations: [
    tailwind(),
    sitemap({
      filter: (page) =>
        !page.includes('/panel') &&
        !page.includes('/post/') &&
        !page.includes('/product-page/') &&
        !page.includes('/category/') &&
        !page.endsWith('/404') &&
        // /en/catalog/<slug> es noindex (contenido ES sin traducir); /en/catalog/ queda
        !/\/en\/catalog\/.+/.test(page) &&
        !/\/(gabinetes|iluminacion|conductores|canalizacion|automycontrol|tierra|accesoriosind|transform|antiexplosivos|domicil|untratomuypositivo|politica[^/]*|copia-de[^/]*|sorteo[^/]*|coming-soon[^/]*)\/?$/.test(page),
    }),
  ],
  i18n: {
    defaultLocale: 'es',
    locales: ['es', 'en'],
    routing: {
      prefixDefaultLocale: false,
    },
  },
});
