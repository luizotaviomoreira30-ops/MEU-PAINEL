// "Emprestei dinheiro": money lent becomes "a receber", payments lower it, extra is income, unpaid can be written off.
const { suite, FIN, plus, addM, wait, txt } = require('./_lib.cjs');

suite('loans', async ({ ok, ctx, page, login, dbOf }) => {
  const T = plus(0);
  const c = await ctx(1280, 900); const p = await page(c, FIN); await login(p); const db = dbOf(p);
  await db(`const now = Date.now(); await db.doc(B+"finAccounts/nubank").set({ name:"Nubank", type:"corrente", opening:100000, status:"ativa", order:0, createdAt:now, updatedAt:now });`);
  await wait(1200);
  const kpi = async name => ((await p.$$eval('.kpi', e => e.map(x => x.textContent.replace(/ /g, ' ')))).find(x => x.includes(name)) || '');
  const all = () => db('return (await db.collection(B+"finTxns").get()).docs.map(d=>({id:d.id,...d.data()}))');

  await p.goto(FIN + '#/contas'); await wait(800);
  const before = await kpi('Patrimônio líquido');
  await p.click('.toolbar button:text("Emprestei dinheiro")'); await wait(400);
  await p.fill('#f-person', 'João'); await p.fill('#f-amount', '500'); await p.fill('#f-date', T);
  ok('saiu de: a única conta já vem marcada', (await p.inputValue('#f-fromId')) === 'nubank');
  const due = plus(10);
  await p.fill('#f-due', due); await p.press('#f-due', 'Tab'); await wait(200);
  await p.selectOption('#f-parts', '2');
  await p.click('.modal button[type=submit]'); await wait(1500);
  let tx = await all();
  const lend = tx.find(t => t.subtype === 'emprestimo_concedido'), plan = tx.filter(t => t.subtype === 'recebimento_emprestimo' && t.status === 'previsto').sort((a, b) => a.date.localeCompare(b.date));
  ok('empréstimo vira transferência para "a receber"', lend && lend.amount === 50000 && lend.fromId === 'nubank' && lend.status === 'efetivado');
  ok('2 devoluções combinadas, uma por mês', plan.length === 2 && plan[0].amount === 25000 && plan[0].date === due && plan[1].date === addM(due.slice(0, 7), 1) + due.slice(7));
  const acc = (await db('return (await db.collection(B+"finAccounts").get()).docs.map(d=>({id:d.id,...d.data()}))')).find(a => a.type === 'receber');
  ok('a pessoa vira uma conta "Valores a receber"', acc && acc.name === 'João' && acc.opening === 0);
  ok('patrimônio não muda ao emprestar', (await kpi('Patrimônio líquido')) === before, before + ' / ' + (await kpi('Patrimônio líquido')));
  ok('saldo das contas cai R$ 500', (await kpi('Saldo consolidado')).includes('R$ 500,00'));
  ok('A receber: R$ 500', (await kpi('A receber')).includes('R$ 500,00'));
  ok('seção Valores a receber mostra João e a próxima data', (await txt(p, 'main')).includes('Valores a receber') && (await txt(p, '.loan-row')).includes('João') && (await txt(p, '.loan-row')).includes('próxima devolução'));
  await p.goto(FIN + '#/visao-geral'); await wait(900);
  ok('não conta como despesa do mês', (await kpi('Despesas do mês')).includes('R$ 0,00'));
  await p.goto(FIN + '#/a-pagar-receber'); await wait(900);
  ok('devoluções aparecem em Contas a pagar e receber', (await txt(p)).includes('João: devolução 1/2'));
  // empréstimo não aparece como lugar de gasto
  await p.click('#new-txn'); await wait(300);
  ok('"a receber" não aparece como conta para despesa', !(await p.$$eval('#f-where option', o => o.map(x => x.textContent))).includes('João'));
  await p.click('.modal button:text("Cancelar")'); await wait(200);

  // partial payment: R$ 200 of the first R$ 250
  await p.goto(FIN + '#/contas'); await wait(800);
  await p.click('.loan-row button:text("Recebi")'); await wait(400);
  ok('Recebi sugere a próxima parcela', (await p.inputValue('#f-amount')).replace(/\s/g, '') === '250,00' && (await p.inputValue('#f-toId')) === 'nubank');
  await p.fill('#f-amount', '200'); await p.click('.modal button[type=submit]'); await wait(1500);
  tx = await all();
  const p1 = tx.find(t => t.id === plan[0].id);
  ok('parcial: a parcela combinada diminui para R$ 50', p1.amount === 5000 && p1.status === 'previsto');
  ok('parcial: R$ 200 entram na conta', tx.some(t => t.subtype === 'recebimento_emprestimo' && t.status === 'efetivado' && t.amount === 20000));
  ok('falta R$ 300', (await kpi('A receber')).includes('R$ 300,00'));

  // pays everything plus R$ 100: extra is income, plan settled
  await p.click('.loan-row button:text("Recebi")'); await wait(400);
  await p.fill('#f-amount', '400'); await p.click('.modal button[type=submit]'); await wait(1800);
  tx = await all();
  ok('as duas parcelas ficam recebidas', [plan[0].id, plan[1].id].every(id => tx.find(t => t.id === id).status === 'efetivado'));
  ok('o que passou (R$ 100) entra como receita', tx.some(t => t.kind === 'receita' && t.amount === 10000 && t.desc.includes('João')));
  ok('João quitado', (await txt(p, '.loan-row')).includes('Quitado') && !(await p.$('.loan-row button:text("Recebi")')));
  ok('A receber volta a zero', (await kpi('A receber')).includes('R$ 0,00'));

  // lending again to the same person reuses the account; then write it off
  await p.click('.toolbar button:text("Emprestei dinheiro")'); await wait(400);
  await p.fill('#f-person', 'joao'); await p.fill('#f-amount', '80'); await p.click('.modal button[type=submit]'); await wait(1500);
  const recs = (await db('return (await db.collection(B+"finAccounts").get()).docs.map(d=>d.data())')).filter(a => a.type === 'receber');
  ok('mesma pessoa (sem acento/maiúscula) usa a mesma conta', recs.length === 1);
  await p.click('.loan-row button:text("Dar como perdido")'); await wait(200);
  await p.click('.loan-row button:text("Confirmar: virar despesa")'); await wait(1500);
  tx = await all();
  ok('dar como perdido vira despesa do que faltava', tx.some(t => t.kind === 'despesa' && t.amount === 8000 && t.desc.includes('não pago')));
  ok('e zera o a receber', (await kpi('A receber')).includes('R$ 0,00'));
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/loans-desk.png', fullPage: true });

  const pc = await ctx(390, 844); const ph = await page(pc, FIN + '#/contas', 'phone: '); await login(ph); await ph.goto(FIN + '#/contas'); await wait(1200);
  ok('celular: sem rolagem lateral', await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (process.env.SHOTS) await ph.screenshot({ path: process.env.SHOTS + '/loans-phone.png', fullPage: true });
});
