// Account colors: cards tinted with each account's color, bank color suggested, swatch picker saves the choice.
const path = require('path');
const os = require('os');
const { suite, FIN, wait } = require('./_lib.cjs');

suite('cores', async ({ ok, ctx, page, login, dbOf }) => {
  const c = await ctx(1280, 900); const p = await page(c, FIN); await login(p); const db = dbOf(p);
  await db(`const now = Date.now();
    await db.doc(B+"finAccounts/nu").set({ name:"Nubank", institution:"Nu Pagamentos", type:"corrente", opening:0, color:"#173B5E", status:"ativa", order:0, createdAt:now, updatedAt:now });
    await db.doc(B+"finAccounts/mp").set({ name:"Mercado Pago", institution:"Mercado Pago", type:"corrente", opening:0, color:"#173B5E", status:"ativa", order:1, createdAt:now, updatedAt:now });
    await db.doc(B+"finAccounts/cx").set({ name:"Cofrinho", institution:"", type:"poupanca", opening:0, color:"#E4007C", status:"ativa", order:2, createdAt:now, updatedAt:now });`);
  await wait(1200);
  await p.goto(FIN + '#/contas'); await wait(900);
  const colors = await p.$$eval('a.acc', as => as.map(a => [a.querySelector('.nm-l span:last-child').textContent, getComputedStyle(a.querySelector('.acc-badge')).backgroundColor, a.querySelector('.acc-badge').textContent]));
  const col = n => (colors.find(x => x[0] === n) || [])[1];
  ok('Nubank aparece roxo e Mercado Pago azul-claro (estavam na cor padrão)', col('Nubank') === 'rgb(130, 10, 209)' && col('Mercado Pago') === 'rgb(0, 167, 225)', JSON.stringify(colors));
  ok('cor escolhida à mão é respeitada', col('Cofrinho') === 'rgb(228, 0, 124)');
  ok('círculo com as iniciais', colors.some(x => x[2] === 'MP') && colors.some(x => x[2] === 'N'));
  const tint = await p.$eval('a.acc', a => getComputedStyle(a).backgroundImage);
  ok('fundo do cartão com o tom da cor', /gradient/.test(tint), tint);
  await p.screenshot({ path: path.join(os.tmpdir(), 'cores-1280.png') });

  // new account: typing the bank picks its color; choosing by hand wins
  await p.click('button:text("+ Nova conta")'); await wait(300);
  ok('seletor de cores com bolinhas (15 cores)', (await p.$$('.modal .sw input')).length === 15);
  await p.fill('#f-name', 'Itaú'); await p.press('#f-name', 'Tab'); await wait(200);
  ok('digitando Itaú, sugere laranja', (await p.$eval('.modal input[name=color]:checked', e => e.value)) === '#FF7A00');
  await p.click('.modal .sw[title="Verde"]'); await wait(100);
  await p.fill('#f-institution', 'Itaú Unibanco'); await p.press('#f-institution', 'Tab'); await wait(200);
  ok('depois de escolher à mão, não troca mais', (await p.$eval('.modal input[name=color]:checked', e => e.value)) === '#1D7F55');
  await p.click('.modal button[type=submit]'); await wait(1200);
  const it = (await db('return (await db.collection(B+"finAccounts").get()).docs.map(d=>d.data())')).find(a => a.name === 'Itaú');
  ok('cor escolhida é gravada', it && it.color === '#1D7F55');

  // editing an account on the default color offers its bank's color
  await p.goto(FIN + '#/contas/nu'); await wait(800);
  const band = await p.$eval('.kpi.acc-hero', e => getComputedStyle(e).borderTopColor + ' ' + getComputedStyle(e).borderTopWidth);
  ok('extrato da conta com a faixa na cor', band.startsWith('rgb(130, 10, 209)'), band);
  await p.click('button:text("Editar conta")'); await wait(300);
  ok('editar: a cor do banco já vem marcada', (await p.$eval('.modal input[name=color]:checked', e => e.value)) === '#820AD1');
  await p.click('.modal button:text("Cancelar")');

  // overview list uses the same colors; phone fits
  await p.goto(FIN + '#/visao-geral'); await wait(900);
  ok('Visão geral: contas com o círculo colorido', (await p.$$('.r-item .acc-badge')).length === 4);
  // wide screen: the page uses the whole width and the account cards fill their row
  const w = await ctx(1906, 900); const r = await page(w, FIN, 'largo: '); await login(r);
  await r.goto(FIN + '#/contas'); await wait(900);
  const edge = await r.evaluate(() => ({ main: document.querySelector('main').getBoundingClientRect().right, vw: innerWidth,
    grid: document.querySelector('.acc-grid').getBoundingClientRect().right, last: Math.max(...[...document.querySelector('.acc-grid').children].map(e => e.getBoundingClientRect().right)) }));
  ok('tela larga: o conteúdo vai até a margem direita', edge.vw - edge.main <= 40, JSON.stringify(edge));
  ok('tela larga: os cartões de contas preenchem a linha', edge.grid - edge.last <= 1, JSON.stringify(edge));
  await r.screenshot({ path: path.join(os.tmpdir(), 'cores-1906.png') });
  await r.goto(FIN + '#/visao-geral'); await wait(1200);
  await r.screenshot({ path: path.join(os.tmpdir(), 'visao-1906.png'), fullPage: true });
  const m = await ctx(390, 844); const q = await page(m, FIN, 'cel: '); await login(q);
  await q.goto(FIN + '#/contas'); await wait(900);
  ok('celular 390 px: sem rolagem lateral', (await q.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  await q.click('button:text("+ Nova conta")'); await wait(300);
  const right = await q.$$eval('.modal .sw', e => Math.max(...e.map(x => x.getBoundingClientRect().right)));
  ok('celular: as cores cabem no formulário', right <= 390, String(right));
  await q.screenshot({ path: path.join(os.tmpdir(), 'cores-390.png') });
});
