// Manual de uso: page opens without login, every index link has its section, fits the phone, and the apps link to it.
const path = require('path');
const os = require('os');
const { suite, PAINEL, FIN, wait, txt } = require('./_lib.cjs');
const MANUAL = PAINEL.replace('index.html?emulador=1', 'manual.html');

suite('manual', async ({ ok, ctx, page, login }) => {
  const c = await ctx(1280, 900); const p = await c.newPage();
  await p.goto(MANUAL); await wait(600);
  ok('manual abre sem login', (await p.title()).startsWith('Manual') && (await txt(p, 'h1')) === 'Manual do Meu Painel');
  const missing = await p.evaluate(() => [...document.querySelectorAll('nav.toc a')].map(a => a.getAttribute('href').slice(1)).filter(id => !document.getElementById(id)));
  ok('cada item do índice tem a sua seção', missing.length === 0, missing.join(','));
  ok('13 seções', (await p.$$('main section')).length === 13);
  ok('links para os dois apps', !!(await p.$('a[href="./"]')) && !!(await p.$('a[href="./financeiro/"]')));
  await p.screenshot({ path: path.join(os.tmpdir(), 'manual-1280.png'), fullPage: true });
  const m = await ctx(390, 844); const q = await m.newPage(); await q.goto(MANUAL); await wait(600);
  ok('celular 390 px: sem rolagem lateral', (await q.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  await q.screenshot({ path: path.join(os.tmpdir(), 'manual-390.png') });

  // the apps point to it
  const a = await page(c, PAINEL, 'painel: '); await wait(1200);
  ok('tela de entrar do Painel tem o link do manual', !!(await a.$('#login a[href="manual.html"]')));
  const f = await page(c, FIN, 'fin: '); await wait(1200);
  ok('tela de entrar do Financeiro tem o link do manual', !!(await f.$('#login a[href="../manual.html"]')));
  await login(a); await a.evaluate(() => { location.hash = '#configuracoes'; }); await wait(800);
  ok('Configurações do Painel: Abrir o manual', !!(await a.$('main a[href="manual.html"]')));
  await f.reload(); await wait(2500); await f.goto(FIN + '#/configuracoes'); await wait(900);
  ok('Configurações do Financeiro: link do manual', !!(await f.$('main a[href="../manual.html#fin"]')));
});
