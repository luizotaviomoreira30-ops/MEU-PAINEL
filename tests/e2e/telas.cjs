// Bloco 3: one "+ Lançamento" in Lançamentos, Contas without the OFX note and with the transfer hint,
// Orçamento comparison starting at the first month with data, "—" for empty cells.
const { suite, FIN, plus, addM, wait, txt } = require('./_lib.cjs');

suite('telas', async ({ ok, ctx, page, login, dbOf }) => {
  const T = plus(0), MK = T.slice(0, 7);
  const c = await ctx(1280, 900); const p = await page(c, FIN); await login(p); const db = dbOf(p);

  await p.goto(FIN + '#/lancamentos'); await wait(900);
  const n = await p.$$eval('button', b => b.filter(x => x.textContent.trim() === '+ Lançamento' && x.offsetParent).length);
  ok('Lançamentos: um só "+ Lançamento" (o do topo)', n === 1 && await p.isVisible('#new-txn'), String(n));

  await p.goto(FIN + '#/contas'); await wait(800);
  ok('Contas: sem o texto de OFX', !(await txt(p)).includes('OFX'));
  ok('Contas: sem segunda conta, Transferir desativado com a dica', await p.isDisabled('.toolbar button:text("Transferir")') && (await txt(p, '.toolbar')).includes('Cadastre uma segunda conta para transferir'));

  await p.goto(FIN + '#/orcamento'); await wait(800);
  ok('Orçamento sem dados: explica em vez de tabela vazia', !(await p.$('main table')) && (await txt(p)).includes('a partir do mês do primeiro lançamento'));

  await db(`const now = Date.now();
    await db.doc(B+"finAccounts/a1").set({ name:"Nubank", type:"corrente", opening:0, status:"ativa", order:0, createdAt:now, updatedAt:now });
    await db.doc(B+"finAccounts/a2").set({ name:"Inter", type:"corrente", opening:0, status:"ativa", order:1, createdAt:now, updatedAt:now });
    await db.doc(B+"finTxns/x").set({ kind:"despesa", desc:"Mercado", amount:5000, date:arg.prev+"-05", status:"efetivado", accountId:"a1", categoryId:"alimentacao", createdAt:now, updatedAt:now });
    await db.doc(B+"finBudgets/"+arg.mk).set({ limits:{ alimentacao: 60000 } });`, { prev: addM(MK, -1), mk: MK });
  await wait(1300);
  await p.goto(FIN + '#/contas'); await wait(800);
  ok('Contas: com duas contas, Transferir ativo e sem a dica', !(await p.isDisabled('.toolbar button:text("Transferir")')) && !(await txt(p, '.toolbar')).includes('segunda conta'));
  await p.goto(FIN + '#/orcamento'); await wait(900);
  const rows = await p.$$eval('main table tbody tr', r => r.map(x => [...x.children].map(td => td.textContent.replace(/ /g, ' ').trim())));
  ok('Orçamento: comparativo começa no primeiro mês com dados (2 meses)', rows.length === 2, JSON.stringify(rows));
  // "Gasto" counts only categories that have a limit, so a month without a budget is all "—".
  ok('mês sem orçamento: "—" em todas as colunas', rows[0] && rows[0].slice(1).every(v => v === '—'), JSON.stringify(rows[0]));
  ok('mês com orçamento e sem gasto: gasto "—"', rows[1] && rows[1][1] === 'R$ 600,00' && rows[1][2] === '—', JSON.stringify(rows[1]));
  ok('nenhum "R$ 0,00" na tabela', !rows.flat().includes('R$ 0,00'));

  const pc = await ctx(390, 844); const ph = await page(pc, FIN, 'phone: '); await login(ph);
  for (const r of ['lancamentos', 'contas', 'orcamento']) {
    await ph.goto(FIN + '#/' + r); await wait(900);
    ok('celular sem rolagem lateral em #/' + r, await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
});
