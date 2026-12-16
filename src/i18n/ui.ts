// Traducciones de interfaz para PyP Electricidad
export type Locale = 'es' | 'en';

export const translations = {
  es: {
    // Nav
    nav: {
      inicio: 'Inicio',
      tienda: 'Tienda',
      servicios: 'Servicios',
      nosotros: 'Nosotros',
      blog: 'Blog',
      ayuda: 'Ayuda',
      catalogos: 'Catálogos',
      contacto: 'Contacto',
    },
    // Header CTA
    presupuesto: 'Presupuesto',
    solicitarPresupuesto: 'Solicitar presupuesto',
    abrirMenu: 'Abrir menú',
    tiendaPath: 'tienda',
    catalogosPath: 'catalogos',
    // Footer
    navTitle: 'Navegación',
    contactoTitle: 'Contacto',
    certificacionesTitle: 'Certificaciones',
    footerDesc: 'Materiales eléctricos, obras electromecánicas e integración de tableros. Empresa tucumana con más de 15 años de experiencia.',
    derechos: 'Todos los derechos reservados.',
    certLine: 'Sistemas certificados ISO 9001 · ISO 14001 · ISO 45001',
    certLegal: 'Nuestros sistemas están certificados según normas ISO:9001, ISO:14001 e ISO:45001 por Bureau Veritas Certification.',
    certScope: 'Alcance: Integración, provisión y venta de tableros eléctricos. Gestión documental de la ejecución y de la puesta en marcha de obras de montajes electromecánicos. Venta de materiales eléctricos. Automatización de sistemas industriales en las instalaciones de P&P Electricidad S.R.L.',
    // Lang switcher
    langLabel: 'ES',
    langAlt: 'EN',
  },
  en: {
    nav: {
      inicio: 'Home',
      tienda: 'Catalog',
      servicios: 'Services',
      nosotros: 'About Us',
      blog: 'Blog',
      ayuda: 'Help',
      catalogos: 'Catalogs',
      contacto: 'Contact',
    },
    presupuesto: 'Quote',
    solicitarPresupuesto: 'Request a quote',
    abrirMenu: 'Open menu',
    tiendaPath: 'catalog',
    catalogosPath: 'catalogs',
    navTitle: 'Navigation',
    contactoTitle: 'Contact',
    certificacionesTitle: 'Certifications',
    footerDesc: 'Electrical materials, electromechanical works and panel integration. Tucumán-based company with over 15 years of experience.',
    derechos: 'All rights reserved.',
    certLine: 'Certified systems ISO 9001 · ISO 14001 · ISO 45001',
    certLegal: 'Our systems are certified according to ISO:9001, ISO:14001 and ISO:45001 by Bureau Veritas Certification.',
    certScope: 'Alcance: Integración, provisión y venta de tableros eléctricos. Gestión documental de la ejecución y de la puesta en marcha de obras de montajes electromecánicos. Venta de materiales eléctricos. Automatización de sistemas industriales en las instalaciones de P&P Electricidad S.R.L.',
    langLabel: 'EN',
    langAlt: 'ES',
  },
} as const;
