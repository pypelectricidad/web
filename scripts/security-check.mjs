#!/usr/bin/env node
/**
 * security-check.mjs — Auditoría periódica de seguridad de pypelectricidad.com.ar
 *
 * Uso:
 *   node scripts/security-check.mjs [opciones]
 *
 * Opciones:
 *   --base <url>        Base del sitio público (default https://pypelectricidad.com.ar)
 *   --lan               Incluye chequeos de la LAN (PocketBase panel, n8n interno)
 *   --no-repo           Omite el escaneo de secretos en el repo
 *   --no-audit          Omite npm audit
 *   --json <file>       Escribe el reporte JSON (default security-report.json)
 *   --webhook <url>     POST del reporte al webhook n8n (también env SECURITY_ALERT_WEBHOOK_URL)
 *   --webhook-always    Avisa al webhook aunque no haya fallos
 *   --verbose           Muestra también los checks OK
 *
 * Exit code: 1 si hay checks en estado FAIL.
 * Env opcional: PANEL_URL (default http://panel.192.168.101.241.sslip.io),
 *               N8N_LAN_URL (default http://n8n.192.168.101.241.sslip.io),
 *               PYP_PIC_LAN_URL (default http://192.168.101.241:3000).
 * Lee .env del cwd si existe (sin dependencias).
 */
import tls from 'node:tls';
import dns from 'node:dns/promises';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');

// ---------- CLI ----------
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const flag = (name) => args.includes(name);
const BASE = (opt('--base', 'https://pypelectricidad.com.ar')).replace(/\/$/, '');
const DOMAIN = new URL(BASE).hostname;
const JSON_OUT = opt('--json', 'security-report.json');
const VERBOSE = flag('--verbose');
const TIMEOUT = 15000;

// ---------- .env loader (stdlib) ----------
try {
  for (const line of readFileSync(join(REPO_ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* sin .env */ }
const WEBHOOK = opt('--webhook', process.env.SECURITY_ALERT_WEBHOOK_URL || '');
const PANEL_URL = process.env.PANEL_URL || 'http://panel.192.168.101.241.sslip.io';
const N8N_LAN_URL = process.env.N8N_LAN_URL || 'http://n8n.192.168.101.241.sslip.io';
const PYP_PIC_LAN_URL = process.env.PYP_PIC_LAN_URL || 'http://192.168.101.241:3000';

// ---------- Resultados ----------
const results = [];
const add = (id, name, status, detail = '') => {
  results.push({ id, name, status, detail });
  const icon = { ok: ' OK ', warn: 'WARN', fail: 'FAIL', info: 'INFO' }[status];
  if (VERBOSE || status !== 'ok') console.log(`[${icon}] ${id}: ${name}${detail ? ' — ' + detail : ''}`);
};

// ---------- HTTP helper ----------
async function req(url, { method = 'GET', headers = {}, body, redirect = 'manual', timeout = TIMEOUT } = {}) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      method, headers, body, redirect,
      signal: AbortSignal.timeout(timeout),
    });
    const text = method === 'HEAD' ? '' : await res.text();
    return { ok: true, status: res.status, headers: res.headers, body: text, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, error: e.cause?.code || e.name || String(e), ms: Date.now() - t0 };
  }
}

// ---------- Checks sitio público ----------
async function checkTls() {
  const info = await new Promise((resolve) => {
    const sock = tls.connect({ host: DOMAIN, port: 443, servername: DOMAIN, timeout: TIMEOUT }, () => {
      const cert = sock.getPeerCertificate();
      resolve({
        protocol: sock.getProtocol(),
        subject: cert.subject?.CN,
        issuer: cert.issuer?.O,
        validTo: cert.valid_to,
        sans: cert.subjectaltname || '',
      });
      sock.end();
    });
    sock.on('error', (e) => resolve({ error: e.code || String(e) }));
    sock.on('timeout', () => { sock.destroy(); resolve({ error: 'timeout' }); });
  });
  if (info.error) return add('tls-cert', 'Certificado TLS', 'fail', `sin conexión TLS: ${info.error}`);
  const days = Math.floor((new Date(info.validTo) - Date.now()) / 86400000);
  const covers = info.sans.includes(DOMAIN) || info.subject === DOMAIN;
  if (!covers) add('tls-cert', 'Certificado TLS', 'fail', `el cert no cubre ${DOMAIN} (CN=${info.subject})`);
  else if (days < 14) add('tls-cert', 'Certificado TLS', 'fail', `vence en ${days} días (${info.validTo})`);
  else if (days < 30) add('tls-cert', 'Certificado TLS', 'warn', `vence en ${days} días (${info.validTo})`);
  else add('tls-cert', 'Certificado TLS', 'ok', `${info.issuer} · vence en ${days} días · ${info.protocol}`);
  if (info.protocol && !/^TLSv1\.[23]$/.test(info.protocol))
    add('tls-protocol', 'Protocolo TLS', 'warn', `negoció ${info.protocol}`);
  else add('tls-protocol', 'Protocolo TLS', 'ok', info.protocol);
}

async function checkHome() {
  const r = await req(`${BASE}/`);
  if (!r.ok) return add('https-home', 'Home HTTPS', 'fail', `sin respuesta: ${r.error}`);
  if (r.status !== 200) return add('https-home', 'Home HTTPS', 'fail', `HTTP ${r.status}`);
  add('https-home', 'Home HTTPS', 'ok', `200 en ${r.ms} ms`);
  home = r;
}

async function checkHttpRedirect() {
  const r = await req(`http://${DOMAIN}/`);
  if (!r.ok) return add('http-redirect', 'Redirect HTTP→HTTPS', 'fail', `sin respuesta: ${r.error}`);
  const loc = r.headers.get('location') || '';
  if (r.status >= 300 && r.status < 400 && loc.startsWith('https://'))
    add('http-redirect', 'Redirect HTTP→HTTPS', 'ok', `${r.status} → ${loc}`);
  else add('http-redirect', 'Redirect HTTP→HTTPS', 'fail', `HTTP ${r.status} (location: ${loc || '—'})`);
}

const GH_PAGES_IPS = ['185.199.108.153', '185.199.109.153', '185.199.110.153', '185.199.111.153'];
async function checkDns() {
  try {
    const ips = await dns.resolve4(DOMAIN);
    const expected = new Set(GH_PAGES_IPS);
    const ok = ips.every((ip) => expected.has(ip)) && ips.length === 4;
    add('dns-a', 'DNS A → GitHub Pages', ok ? 'ok' : 'fail', ips.join(', '));
  } catch (e) { add('dns-a', 'DNS A → GitHub Pages', 'fail', e.code || String(e)); }
  try {
    const caa = await dns.resolveCaa(DOMAIN);
    add('dns-caa', 'Registro CAA', 'ok', caa.map((r) => `${r.iodef ?? r.issue ?? ''}`).join('; ') || 'definido');
  } catch {
    add('dns-caa', 'Registro CAA', 'warn', 'sin CAA — cualquier CA puede emitir para el dominio; sugerido: 0 issue "letsencrypt.org" (GitHub Pages)');
  }
}

const PROBE_PATHS = [
  '/.git/config', '/.git/HEAD', '/.env', '/.env.production', '/.env.local',
  '/.svn/entries', '/.hg/', '/.DS_Store', '/wp-login.php', '/wp-admin/', '/xmlrpc.php',
  '/phpinfo.php', '/server-status', '/config.php', '/config.php.bak', '/backup.zip',
  '/backup.tar.gz', '/database.sql', '/db.sql', '/dump.sql', '/.aws/credentials',
  '/pb_data/', '/pb/', '/api/health', '/_/', '/node_modules/', '/package.json',
  '/composer.json', '/.htaccess', '/.htpasswd', '/crossdomain.xml', '/elmah.axd',
];
async function checkExposed() {
  const hits = [];
  await Promise.all(PROBE_PATHS.map(async (p) => {
    const r = await req(`${BASE}${p}`);
    if (r.ok && r.status === 200) {
      // confirmar que no sea un soft-404 del host
      const looksReal = p.endsWith('/') ? r.body.length > 0 : true;
      if (looksReal) hits.push(`${p} (200)`);
    } else if (r.ok && r.status !== 404 && r.status !== 403 && r.status !== 301 && r.status !== 302) {
      hits.push(`${p} (HTTP ${r.status})`);
    }
  }));
  if (hits.length) add('exposed-files', 'Archivos sensibles expuestos', 'fail', hits.join(', '));
  else add('exposed-files', 'Archivos sensibles expuestos', 'ok', `${PROBE_PATHS.length} paths → 404/403`);
}

async function checkSitemap() {
  const r = await req(`${BASE}/sitemap-index.xml`);
  if (!r.ok || r.status !== 200) return add('sitemap', 'Sitemap', 'warn', `no se pudo leer (${r.status || r.error})`);
  if (r.body.includes('/panel')) add('sitemap-panel', 'Panel fuera del sitemap', 'fail', 'el sitemap indexa /panel');
  else add('sitemap-panel', 'Panel fuera del sitemap', 'ok');
  const mapUrls = [...r.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const sub = await req(mapUrls[0] || `${BASE}/sitemap-0.xml`);
  const urls = sub.ok ? [...sub.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).slice(0, 15) : [];
  if (!urls.length) return add('key-pages', 'Páginas clave', 'warn', 'sitemap vacío o ilegible');
  let bad = [];
  await Promise.all(urls.map(async (u) => {
    const p = await req(u, { method: 'HEAD' });
    const g = p.ok && p.status === 405 ? await req(u) : p;
    if (!g.ok || g.status !== 200) bad.push(`${u} (${g.status || g.error})`);
  }));
  if (bad.length) add('key-pages', 'Páginas clave', 'fail', bad.join(', '));
  else add('key-pages', 'Páginas clave', 'ok', `${urls.length} URLs del sitemap → 200`);
}

async function checkContentIntegrity() {
  if (!home?.body) return;
  const httpRes = [...home.body.matchAll(/(?:src|href)\s*=\s*["']http:\/\//g)].length;
  if (httpRes) add('mixed-content', 'Mixed content', 'warn', `${httpRes} recursos http:// en el HTML`);
  else add('mixed-content', 'Mixed content', 'ok');
  const hasMarker = /PyP/i.test(home.body) && /<html/i.test(home.body);
  add('integrity', 'Integridad del home', hasMarker ? 'ok' : 'fail',
    hasMarker ? 'HTML con marca esperada' : 'HTML no contiene marca PyP — posible defacement o deploy roto');
}

const SECRET_PATTERNS = [
  [/-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY/, 'private key'],
  [/service_role/i, 'supabase service_role'],
  [/sbp_[a-zA-Z0-9]{30,}/, 'supabase service token'],
  [/cfut_[a-zA-Z0-9_]+/, 'cloudflare tunnel token'],
  [/EAAG[A-Za-z0-9]{40,}/, 'meta/facebook token'],
  [/\b\d{8,11}:[A-Za-z0-9_-]{34,36}\b/, 'telegram bot token'],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/, 'slack token'],
  [/sk_live_[A-Za-z0-9]{16,}/, 'stripe live key'],
  [/ghp_[A-Za-z0-9]{36,}/, 'github PAT'],
  [/github_pat_[A-Za-z0-9_]{50,}/, 'github fine-grained PAT'],
  [/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, 'JWT expuesto'],
];
function scanForSecrets(text, where, findings) {
  for (const [re, label] of SECRET_PATTERNS) {
    const m = text.match(re);
    if (m) findings.push(`${where}: ${label} ("${m[0].slice(0, 28)}…")`);
  }
}

async function checkSiteSecrets() {
  if (!home?.body) return;
  const findings = [];
  scanForSecrets(home.body, '/', findings);
  const assets = new Set();
  for (const m of home.body.matchAll(/(?:src|href)\s*=\s*["']([^"']+\.(?:js|css|json))[?"']/g)) {
    try { assets.add(new URL(m[1], BASE).href); } catch { /* skip */ }
  }
  await Promise.all([...assets].slice(0, 30).map(async (u) => {
    const r = await req(u);
    if (r.ok && r.status === 200) scanForSecrets(r.body, u.replace(BASE, ''), findings);
  }));
  if (findings.length) add('site-secrets', 'Secretos en assets publicados', 'fail', findings.join(' | '));
  else add('site-secrets', 'Secretos en assets publicados', 'ok', `${assets.size} assets escaneados`);
}

async function checkPanelIndexing() {
  const r = await req(`${BASE}/robots.txt`);
  if (r.ok && /Disallow:\s*\/panel/i.test(r.body)) add('robots-panel', 'robots.txt bloquea /panel', 'ok');
  else add('robots-panel', 'robots.txt bloquea /panel', 'warn', 'sin Disallow /panel');
  const p = await req(`${BASE}/panel/`);
  if (p.ok && p.status === 200) {
    if (/noindex/i.test(p.body)) add('panel-noindex', 'Panel con meta noindex', 'ok');
    else add('panel-noindex', 'Panel con meta noindex', 'fail', '/panel/ publicado sin noindex');
  } else add('panel-noindex', 'Panel con meta noindex', 'info', `/panel/ → ${p.status || p.error}`);
}

async function checkTunnelN8n() {
  const bad = await req('https://webhook.pypelectricidad.com.ar/webhook/pyp-agentes?hub.mode=subscribe&hub.verify_token=WRONG&hub.challenge=x');
  if (!bad.ok) add('tunnel-webhook', 'Túnel CF + n8n (webhook Meta)', 'fail', `sin respuesta: ${bad.error}`);
  else if (bad.status === 403) add('tunnel-webhook', 'Túnel CF + n8n (webhook Meta)', 'ok', '403 a verify_token inválido (firma OK)');
  else add('tunnel-webhook', 'Túnel CF + n8n (webhook Meta)', 'fail', `HTTP ${bad.status} — esperado 403`);
  const hz = await req('https://webhook.pypelectricidad.com.ar/healthz');
  if (hz.ok && hz.status === 200) add('n8n-health', 'n8n /healthz', 'ok');
  else add('n8n-health', 'n8n /healthz', 'warn', hz.ok ? `HTTP ${hz.status}` : hz.error);
}

async function checkPypPicAuth() {
  const r = await req('https://panel.pypelectricidad.com.ar/webhook', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"probe":true}',
  });
  if (!r.ok) return add('pic-webhook-auth', 'pyp-pic /webhook auth', 'warn', `sin respuesta: ${r.error}`);
  if (r.status === 401 || r.status === 403) add('pic-webhook-auth', 'pyp-pic /webhook auth', 'ok', `rechaza sin credencial (${r.status})`);
  else add('pic-webhook-auth', 'pyp-pic /webhook auth', 'fail', `HTTP ${r.status} sin credencial — acepta requests anónimos`);
}

const WANTED_HEADERS = [
  'strict-transport-security', 'content-security-policy', 'x-frame-options',
  'x-content-type-options', 'referrer-policy', 'permissions-policy',
];
async function checkHeaders() {
  if (!home?.ok) return;
  const missing = WANTED_HEADERS.filter((h) => !home.headers.get(h));
  if (!missing.length) add('sec-headers', 'Security headers', 'ok');
  else add('sec-headers', 'Security headers', 'info',
    `faltan: ${missing.join(', ')} — GitHub Pages no permite headers custom (limitación conocida; requeriría proxy CF)`);
  const acao = home.headers.get('access-control-allow-origin');
  if (acao === '*') add('cors', 'CORS en estáticos', 'info', 'ACAO:* lo agrega GitHub Pages; sin impacto en sitio estático');
}

// ---------- Checks LAN ----------
async function checkLan() {
  const reachable = await req(`${PANEL_URL}/api/health`, { timeout: 8000 });
  if (!reachable.ok) return add('lan-panel', 'Panel PocketBase (LAN)', 'fail', `no alcanzable: ${reachable.error}`);
  if (reachable.status !== 200) return add('lan-panel', 'Panel PocketBase (LAN)', 'fail', `/api/health → ${reachable.status}`);
  add('lan-panel', 'Panel PocketBase (LAN)', 'ok');

  for (const coll of ['cotizaciones', 'users', 'vendedores', 'cotizacion_eventos']) {
    const r = await req(`${PANEL_URL}/api/collections/${coll}/records?perPage=1`);
    if (!r.ok) { add(`pb-anon-${coll}`, `PB anónimo: ${coll}`, 'warn', r.error); continue; }
    let leaked = false;
    try { leaked = r.status === 200 && (JSON.parse(r.body).items || []).length > 0; } catch { leaked = r.status === 200; }
    if (leaked) add(`pb-anon-${coll}`, `PB anónimo: ${coll}`, 'fail', 'devuelve registros sin autenticación');
    else add(`pb-anon-${coll}`, `PB anónimo: ${coll}`, 'ok', `HTTP ${r.status} sin datos`);
  }

  const admin = await req(`${PANEL_URL}/_/`);
  add('pb-admin', 'PB admin /_/', admin.ok && admin.status === 200 ? 'info' : 'warn',
    admin.ok ? `HTTP ${admin.status} (esperado en LAN; no debe exponerse a internet)` : (admin.error || 'sin respuesta'));

  const n8n = await req(`${N8N_LAN_URL}/healthz`, { timeout: 8000 });
  add('n8n-lan', 'n8n LAN /healthz', n8n.ok && n8n.status === 200 ? 'ok' : 'warn', n8n.ok ? `HTTP ${n8n.status}` : n8n.error);

  const pic = await req(`${PYP_PIC_LAN_URL}/panel`, { timeout: 8000 });
  add('pic-lan', 'pyp-pic LAN /panel', pic.ok && pic.status === 200 ? 'ok' : 'warn', pic.ok ? `HTTP ${pic.status}` : pic.error);

  add('lan-tls', 'LAN en HTTP plano', 'info', 'limitación conocida (ADR-005/006): sin HTTPS en LAN hasta dominio+proxy interno');
}

// ---------- Checks repo ----------
const REPO_SCAN_EXCLUDE = /(^|\/)(node_modules|dist|\.git|\.astro|\.browser-profile|\.playwright-cli|\.playwright-mcp)\//;
const SCANNER_SELF = 'scripts/security-check.mjs';
async function checkRepo() {
  let files;
  try {
    files = execSync('git ls-files', { cwd: REPO_ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch { return add('repo-scan', 'Escaneo de secretos en repo', 'info', 'no es un repo git'); }
  const findings = [];
  for (const f of files) {
    if (REPO_SCAN_EXCLUDE.test(f) || f === SCANNER_SELF) continue;
    const p = join(REPO_ROOT, f);
    try {
      if (statSync(p).size > 1024 * 1024) continue;
      scanForSecrets(readFileSync(p, 'utf8'), f, findings);
    } catch { /* binario/ilegible */ }
  }
  if (findings.length) add('repo-secrets', 'Secretos commiteados en repo público', 'fail', findings.slice(0, 20).join(' | '));
  else add('repo-secrets', 'Secretos commiteados en repo público', 'ok', `${files.length} archivos escaneados`);

  const trackedSecrets = files.filter((f) => /^\.(env|cf-|n8n-|wa-|ig-token)/.test(f) || /\.env$/.test(f));
  if (trackedSecrets.length) add('repo-dotfiles', 'Dotfiles con secretos trackeados', 'fail', trackedSecrets.join(', '));
  else add('repo-dotfiles', 'Dotfiles con secretos trackeados', 'ok');
}

// ---------- npm audit ----------
// Advisories no explotables para este deploy (output: 'static' en GitHub Pages,
// sin SSR/middleware/image-endpoint/dev-server en producción).
// OJO: si se migra a SSR o se usa astro:assets con imágenes remotas, revisar.
const AUDIT_ALLOWLIST = new Map([
  ['GHSA-26w7-cxv4-gfx2', 'astro AVIF image optimization — requiere endpoint /_image (SSR) o imágenes remotas controladas por el atacante; sitio no usa astro:assets'],
]);
const SEV = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 };
async function checkAudit() {
  if (!existsSync(join(REPO_ROOT, 'package-lock.json')))
    return add('npm-audit', 'npm audit', 'info', 'sin package-lock.json');
  try {
    execSync('npm audit --json', { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    add('npm-audit', 'npm audit', 'ok', '0 vulnerabilidades');
  } catch (e) {
    let audit = {};
    try { audit = JSON.parse(e.stdout || '{}'); } catch { /* parse fail */ }
    const vulns = audit.vulnerabilities || {};
    if (!Object.keys(vulns).length)
      return add('npm-audit', 'npm audit', 'warn', `no se pudo ejecutar npm audit: ${e.message?.slice(0, 120)}`);
    // Recalcular severidad por paquete ignorando advisories allowlisted.
    let critical = 0, high = 0, suppressed = 0;
    for (const vuln of Object.values(vulns)) {
      const remaining = (vuln.via || []).filter((x) =>
        typeof x !== 'object' || !AUDIT_ALLOWLIST.has((x.url || '').split('/').pop()));
      suppressed += (vuln.via || []).length - remaining.length;
      const sev = remaining.reduce((m, x) => Math.max(m, SEV[x.severity] || 0), 0);
      if (sev >= SEV.critical) critical++;
      else if (sev >= SEV.high) high++;
    }
    const note = suppressed ? ` · ${suppressed} advisory allowlisted (sitio estático)` : '';
    if (critical > 0) add('npm-audit', 'npm audit', 'fail', `${critical} critical, ${high} high${note}`);
    else if (high > 0) add('npm-audit', 'npm audit', 'warn', `${high} high${note}`);
    else add('npm-audit', 'npm audit', 'ok', `sin critical/high${note}`);
  }
}

// ---------- Webhook / salida ----------
async function notifyWebhook(report, counts) {
  if (!WEBHOOK) return;
  if (!flag('--webhook-always') && counts.fail === 0) return;
  try {
    const r = await fetch(WEBHOOK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'security-check', host: DOMAIN, date: report.date,
        counts, fails: report.checks.filter((c) => c.status === 'fail'),
        warns: report.checks.filter((c) => c.status === 'warn'),
      }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    console.log(`[INFO] webhook n8n → HTTP ${r.status}`);
  } catch (e) { console.log(`[WARN] webhook n8n falló: ${e.message}`); }
}

function writeSummary(counts) {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  const icons = { ok: '✅', warn: '⚠️', fail: '❌', info: 'ℹ️' };
  const rows = results.map((c) => `| ${icons[c.status]} | \`${c.id}\` | ${c.name} | ${c.detail.replace(/\|/g, '\\|')} |`);
  writeFileSync(process.env.GITHUB_STEP_SUMMARY,
    `## Security check — ${DOMAIN}\n\n**${counts.fail}** fail · **${counts.warn}** warn · ${counts.ok} ok\n\n| | Check | Nombre | Detalle |\n|---|---|---|---|\n${rows.join('\n')}\n`,
    { flag: 'a' });
}

// ---------- Main ----------
let home = null;
const date = new Date().toISOString();
console.log(`Security check ${BASE} — ${date}`);

await checkTls();
await checkHome();
await checkHttpRedirect();
await checkDns();
await checkExposed();
await checkSitemap();
await checkContentIntegrity();
await checkSiteSecrets();
await checkPanelIndexing();
await checkTunnelN8n();
await checkPypPicAuth();
await checkHeaders();
if (flag('--lan')) await checkLan();
if (!flag('--no-repo')) await checkRepo();
if (!flag('--no-audit')) await checkAudit();

const counts = { ok: 0, warn: 0, fail: 0, info: 0 };
for (const c of results) counts[c.status]++;
const report = { date, base: BASE, counts, checks: results };
writeFileSync(JSON_OUT, JSON.stringify(report, null, 2));
console.log(`\n${counts.fail} FAIL · ${counts.warn} WARN · ${counts.info} info · ${counts.ok} ok → ${JSON_OUT}`);
writeSummary(counts);
await notifyWebhook(report, counts);
process.exit(counts.fail > 0 ? 1 : 0);
