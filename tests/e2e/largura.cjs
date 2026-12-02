// Wide screens: both apps use the whole width (no empty band on the right) on every page.
const path = require('path');
const os = require('os');
const { suite, PAINEL, FIN, wait } = require('./_lib.cjs');

suite('largura', async ({ ok, ctx, page, login }) => {
  const c = await ctx(1906, 900); const p = await page(c, PAINEL); await login(p);
  const gap = () => p.evaluate(() => innerWidth - document.querySelector('main').getBoundingClientRect().right);
  const tabs = await p.evaluate(() => [...document.querySelectorAll('#tabs a[href^="#"]')].map(a => a.getAttribute('href').slice(1)));
  for (const t of tabs) {
    await p.evaluate(x => { location.hash = '#' + x; }, t); await wait(500);
    const g = await gap();
    ok('Painel #' + t + ': vai até a margem direita', g <= 40, 'sobra ' + g + ' px');
    await p.screenshot({ path: path.join(os.tmpdir(), 'painel-1906-' + t + '.png') });
  }
  const f = await page(c, FIN, 'fin: '); await wait(2500);
  for (const r of ['visao-geral', 'lancamentos', 'contas', 'cartoes', 'orcamento', 'relatorios', 'balancete', 'configuracoes']) {
    await f.goto(FIN + '#/' + r); await wait(600);
    const g = await f.evaluate(() => innerWidth - document.querySelector('main').getBoundingClientRect().right);
    ok('Financeiro #/' + r + ': vai até a margem direita', g <= 40, 'sobra ' + g + ' px');
  }
});
