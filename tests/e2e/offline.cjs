// Item 15: the Financeiro keeps a copy of its files (opens without internet) and always uses the newest version online.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';   // lets the test serve the Firebase SDK to the worker too
const fs = require('fs'), path = require('path');
const { suite, FIN, wait, txt } = require('./_lib.cjs');
const PROBE = path.join(__dirname, '../../financeiro/__teste-sw.txt');

suite('offline', async ({ ok, ctx, page, login }) => {
  const URL = FIN + '&sw=1';
  const c = await ctx(1280, 900); const p = await page(c, URL); await login(p);
  await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await wait(2500);
  ok('service worker ativo e controlando a página', await p.evaluate(() => !!navigator.serviceWorker.controller));
  const cached = await p.evaluate(async () => { const k = await caches.keys(); const c = await caches.open(k.find(x => x.startsWith('meu-financeiro-'))); return (await c.keys()).map(r => r.url); });
  ok('arquivos do app guardados', ['/financeiro/js/main.js', '/financeiro/js/views/txnForm.js', '/shared/fincore.js', '/financeiro/css/financeiro.css'].every(f => cached.some(u => u.endsWith(f))), cached.length + ' arquivos');
  ok('SDK do Firebase guardado', cached.some(u => u.includes('firebase-firestore-compat.js')));
  ok('chamadas ao banco não são guardadas', !cached.some(u => /:8080|:9099|googleapis/.test(u)));

  // A file changed on the server is used right away (no stale copy)
  try {
    fs.writeFileSync(PROBE, 'versao 1');
    const v1 = await p.evaluate(() => fetch('__teste-sw.txt').then(r => r.text()));
    fs.writeFileSync(PROBE, 'versao 2');
    const v2 = await p.evaluate(() => fetch('__teste-sw.txt').then(r => r.text()));
    ok('com internet, sempre a versão mais nova', v1 === 'versao 1' && v2 === 'versao 2', v1 + ' / ' + v2);
    // offline: the last copy
    await c.setOffline(true);
    const v3 = await p.evaluate(() => fetch('__teste-sw.txt').then(r => r.text()).catch(e => 'erro: ' + e.message));
    ok('sem internet, usa a última cópia', v3 === 'versao 2', v3);
  } finally { try { fs.unlinkSync(PROBE); } catch {} }

  // the whole app opens without internet
  await p.reload(); await wait(3500);
  ok('sem internet, o Financeiro abre', (await p.title()).includes('Meu Financeiro') && await p.isVisible('#page-title') && (await txt(p, '#page-title')) === 'Visão geral');
  await c.setOffline(false);
}, { ignoreConsole: /Failed to load resource|ERR_INTERNET_DISCONNECTED|offline|net::/ });
