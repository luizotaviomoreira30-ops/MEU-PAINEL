// Visão geral: empty charts, alerts without data, month-over-month lines, equal chart heights, investment link.
const { suite, FIN, plus, wait, txt } = require('./_lib.cjs');

suite('overview', async ({ ok, ctx, page, login, dbOf }) => {
  const T = plus(0), MK = T.slice(0, 7);
  const prevMk = (() => { const d = new Date(+MK.slice(0, 4), +MK.slice(5) - 2, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); })();
  const prevName = new Intl.DateTimeFormat('pt-BR', { month: 'long' }).format(new Date(+prevMk.slice(0, 4), +prevMk.slice(5) - 1, 1)).toLowerCase();
  const c = await ctx(1280, 900); const p = await page(c, FIN); await login(p); const db = dbOf(p);
  await p.goto(FIN + '#/visao-geral'); await wait(1200);
  const heights = () => p.$$eval('.grid2.eq > .card', e => e.map(x => Math.round(x.getBoundingClientRect().height)));

  // ---------- nothing yet ----------
  const charts = await p.$$eval('.grid2.eq > .card', e => e.map(x => ({ empty: !!x.querySelector('.chart-empty'), svg: !!x.querySelector('svg.chart'), txt: x.textContent })));
  ok('sem dados: os dois gráficos viram mensagem com + Lançamento', charts.length === 2 && charts.every(x => x.empty && !x.svg && x.txt.includes('Sem lançamentos ainda') && x.txt.includes('+ Lançamento')));
  let hs = await heights(); ok('cards dos gráficos com a mesma altura (vazios)', hs[0] === hs[1], hs.join('/'));
  ok('alertas sem dados pedem lançamentos e orçamento', (await txt(p)).includes('Cadastre lançamentos e um orçamento para ativar os alertas') && !(await txt(p)).includes('tudo em ordem'));
  await p.click('.chart-empty button:text("+ Lançamento")'); await wait(400);
  ok('o botão do gráfico vazio abre o lançamento', await p.isVisible('.modal'));
  await p.click('.modal button:text("Cancelar")'); await wait(300);
  for (const round of [1, 2]) {
    await p.goto(FIN + '#/visao-geral'); await wait(700);
    await p.click('a:text("Cadastre uma conta do tipo Investimentos")'); await wait(900);
    ok('link de investimentos abre o cadastro com o tipo certo (vez ' + round + ')', await p.isVisible('.modal') && (await p.inputValue('#f-type')) === 'investimento');
    await p.click('.modal button:text("Cancelar")'); await wait(300);
  }

  // ---------- with data ----------
  await db(`const now = Date.now();
    await db.doc(B+"finAccounts/nubank").set({ name:"Nubank", type:"corrente", opening:100000, status:"ativa", order:0, createdAt:now, updatedAt:now });
    await db.doc(B+"finTxns/a").set({ kind:"despesa", desc:"Mercado", amount:10000, date:arg.prev, status:"efetivado", accountId:"nubank", categoryId:"alimentacao", createdAt:now, updatedAt:now });
    await db.doc(B+"finTxns/b").set({ kind:"despesa", desc:"Mercado", amount:11200, date:arg.T, status:"efetivado", accountId:"nubank", categoryId:"alimentacao", createdAt:now, updatedAt:now });
    await db.doc(B+"finTxns/c").set({ kind:"receita", desc:"Salário", amount:300000, date:arg.T, status:"efetivado", accountId:"nubank", categoryId:"salario", createdAt:now, updatedAt:now });`,
    { prev: prevMk + '-10', T });
  await p.goto(FIN + '#/visao-geral'); await wait(1500);
  const kd = await p.$$eval('.kpi', e => e.map(x => x.textContent.replace(/ /g, ' ')));
  const desp = kd.find(x => x.includes('Despesas do mês')), rec = kd.find(x => x.includes('Receitas do mês'));
  ok('despesas: "+12% vs. ' + prevName + '"', desp && desp.includes('+12% vs. ' + prevName), desp);
  ok('receitas sem mês anterior: mostra o valor de ' + prevName, rec && rec.includes(prevName + ': R$ 0,00'), rec);
  const charts2 = await p.$$eval('.grid2.eq > .card', e => e.map(x => !!x.querySelector('svg.chart')));
  ok('com dados: os dois gráficos aparecem', charts2.every(Boolean));
  hs = await heights(); ok('cards dos gráficos com a mesma altura (com dados)', hs[0] === hs[1], hs.join('/'));
  ok('alertas voltam ao normal', !(await txt(p)).includes('Cadastre lançamentos e um orçamento'));
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/overview-desk.png', fullPage: true });

  const pc = await ctx(390, 844); const ph = await page(pc, FIN, 'phone: '); await login(ph); await wait(1000);
  ok('celular: sem rolagem lateral', await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (process.env.SHOTS) await ph.screenshot({ path: process.env.SHOTS + '/overview-phone.png', fullPage: true });
});
