// Relatório completo: accounts, investments, cards, loans, money lent and what falls due, on screen, PDF and Excel.
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const { suite, FIN, plus, addM, wait, txt } = require('./_lib.cjs');

suite('relatorio', async ({ ok, ctx, page, login, dbOf }) => {
  const MK = plus(0).slice(0, 7), NEXT = addM(MK, 1);
  const c = await ctx(1280, 900); const p = await page(c, FIN); await login(p); const db = dbOf(p);
  await db(`const now = Date.now(), A = arg;
    const acc = (id, o) => db.doc(B+"finAccounts/"+id).set({ status:"ativa", order:0, createdAt:now, updatedAt:now, institution:"", ...o });
    await acc("nu", { name:"Nubank", type:"corrente", opening:150000 });
    await acc("poup", { name:"Poupança Caixa", type:"poupanca", opening:50000 });
    await acc("velha", { name:"Conta antiga", type:"corrente", opening:0, status:"encerrada" });
    await acc("cdb", { name:"CDB Inter", type:"investimento", opening:200000, institution:"Inter" });
    await acc("joao", { name:"João", type:"receber", opening:0 });
    await acc("carro", { name:"Financiamento carro", type:"divida", opening:-1200000, institution:"Banco X" });
    await db.doc(B+"finCards/roxo").set({ name:"Roxinho", limit:500000, closingDay:3, dueDay:10, status:"ativo", createdAt:now, updatedAt:now });
    let i = 0;
    const t = o => db.doc(B+"finTxns/t"+(++i)).set({ status:"efetivado", createdAt:now+i, updatedAt:now, ...o });
    await t({ kind:"transferencia", subtype:"emprestimo_concedido", fromId:"nu", toId:"joao", amount:30000, date:A.d0, desc:"Empréstimo para João" });
    await t({ kind:"transferencia", subtype:"recebimento_emprestimo", fromId:"joao", toId:"nu", amount:30000, date:A.d15, status:"previsto", desc:"João devolve" });
    await t({ kind:"transferencia", subtype:"pagamento_divida", fromId:"nu", toId:"carro", amount:100000, date:A.d0, desc:"Parcela carro" });
    await t({ kind:"transferencia", subtype:"pagamento_divida", fromId:"nu", toId:"carro", amount:100000, date:A.d10, status:"previsto", desc:"Parcela carro" });
    await t({ kind:"transferencia", subtype:"pagamento_divida", fromId:"nu", toId:"carro", amount:100000, date:A.d40, status:"previsto", desc:"Parcela carro" });
    for (let k = 0; k < 3; k++) await t({ kind:"despesa", cardId:"roxo", amount:20000, date:A.d0, categoryId:"compras", desc:"Geladeira", invoice:A.inv[k], installment:{ group:"g1", n:k+1, of:3, total:60000 } });
    await t({ kind:"receita", accountId:"nu", amount:300000, date:A.d0, categoryId:"salario", desc:"Salário" });
    await t({ kind:"despesa", accountId:"nu", amount:8000, date:A.d5, status:"previsto", categoryId:"contas_casa", desc:"Conta de luz" });`,
    { d0: plus(0), d5: plus(5), d10: plus(10), d15: plus(15), d40: plus(40), inv: [NEXT, addM(MK, 2), addM(MK, 3)] });
  await wait(1500);

  // Expected, in cents: cash = 150000 - 30000 - 100000 + 300000 + 50000; worth = cash + 200000 + 30000 - 1100000 - 60000
  const brl = cents => 'R$ ' + (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
  const CASH = 370000, NET = CASH + 200000 + 30000 - 1100000 - 60000;
  await p.goto(FIN + '#/relatorios'); await wait(1200);
  const pressed = await p.$$eval('main .seg[aria-label="Tipo de relatório"] button', b => b.map(x => x.textContent + '=' + x.getAttribute('aria-pressed')));
  ok('abre em "Tudo hoje (completo)"', pressed[0] === 'Tudo hoje (completo)=true' && pressed[1].endsWith('=false'), pressed.join(' | '));
  const kv = async label => p.evaluate(l => { const k = [...document.querySelectorAll('main .kpi')].find(e => e.querySelector('.k').textContent.trim() === l); return k && k.querySelector('.v').textContent.replace(/\u00a0/g, ' '); }, label);
  ok('patrimônio líquido certo (−R$ 5.600,00)', (await kv('Patrimônio líquido')) === '-' + brl(-NET) || (await kv('Patrimônio líquido')) === '−' + brl(-NET), await kv('Patrimônio líquido'));
  ok('saldo em contas', (await kv('Saldo em contas')) === brl(CASH), await kv('Saldo em contas'));
  ok('investido, a receber, dívidas e cartões', (await kv('Investido')) === brl(200000) && (await kv('A receber (emprestei)')) === brl(30000)
    && (await kv('Empréstimos e financiamentos')) === brl(1100000) && (await kv('Cartões de crédito')) === brl(60000));
  const main = await txt(p);
  ok('seções: contas, investimentos, cartões, dívidas, a receber, próximos 30 dias', ['Contas e saldos', 'Investimentos', 'Cartões de crédito', 'Empréstimos e financiamentos', 'Valores a receber', 'Vence nos próximos 30 dias'].every(s => main.includes(s)));
  ok('conta encerrada sem saldo fica de fora', !main.includes('Conta antiga'));
  ok('dívida mostra parcelas previstas como estimativa', main.includes('2 parcelas previstas') && main.includes('(estimativa)'));
  ok('próximos 30 dias: luz, parcela e devolução do João (a parcela de 40 dias fica de fora)', main.includes('Conta de luz') && main.includes('João devolve') && (main.match(/Parcela carro · Financiamento carro/g) || []).length === 1);
  ok('próximos 30 dias marcado como estimativa', main.includes('previsto · estimativa'));
  await p.goto(FIN + '#/visao-geral'); await wait(900);
  const ov = await p.evaluate(() => { const k = [...document.querySelectorAll('main .kpi')].find(e => /Patrimônio/.test(e.textContent)); return k && k.querySelector('.v').textContent; });
  await p.goto(FIN + '#/relatorios'); await wait(900);
  ok('mesmo patrimônio da Visão geral', ov === await p.evaluate(() => document.querySelector('main .kpi.hero .v').textContent), ov);
  await p.screenshot({ path: path.join(os.tmpdir(), 'relatorio-1280.png'), fullPage: true });

  // PDF
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.click('#full-pdf')]);
  ok('PDF: relatorio-completo-<hoje>.pdf', dl.suggestedFilename() === 'relatorio-completo-' + plus(0) + '.pdf', dl.suggestedFilename());
  const pdf = path.join(os.tmpdir(), 'relatorio-completo.pdf'); await dl.saveAs(pdf);
  const text = execFileSync('pdftotext', ['-layout', pdf, '-']).toString();
  ok('PDF traz tudo', ['Relatório completo', 'Resumo', 'Contas e saldos', 'Nubank', 'Investimentos', 'CDB Inter', 'Cartões de crédito', 'Roxinho', 'Empréstimos e financiamentos', 'Financiamento carro',
    'Valores a receber', 'João', 'Vence nos próximos 30 dias', 'Resultados · Resumo do período', 'Lançamentos'].every(s => text.includes(s)),
    ['Contas e saldos', 'Financiamento carro', 'Valores a receber', 'Resultados · Resumo do período'].filter(s => !text.includes(s)).join(','));
  ok('PDF: patrimônio e estimativa', text.includes(brl(-NET).replace('R$ ', '')) && text.includes('estimativa'));

  // Excel
  const [x] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.click('#full-xlsx')]);
  ok('Excel completo baixado', /^relatorio-completo-\d{4}-\d{2}-\d{2}-resultados-.+\.xlsx$/.test(x.suggestedFilename()), x.suggestedFilename());
  if (process.env.LIBS_DIR) {
    const XLSX = require(path.join(process.env.LIBS_DIR, 'xlsx'));
    const wb = XLSX.readFile(await x.path());
    ok('Excel: abas de tudo', ['Resumo', 'Contas', 'Investimentos', 'Cartões', 'Dívidas', 'Emprestei', 'Próximos 30 dias', 'Lançamentos', 'Resultado por mês', 'Por categoria'].every(n => wb.SheetNames.includes(n)), wb.SheetNames.join(','));
    const resumo = XLSX.utils.sheet_to_json(wb.Sheets['Resumo'], { header: 1 });
    ok('Excel: patrimônio como número', (resumo.find(r => r[0] === 'Patrimônio líquido') || [])[1] === NET / 100, JSON.stringify(resumo[1]));
    const debts = XLSX.utils.sheet_to_json(wb.Sheets['Dívidas']);
    ok('Excel: dívida com saldo devedor e parcelas', debts.length === 1 && debts[0]['Saldo devedor'] === 11000 && debts[0]['Parcelas previstas'] === 2, JSON.stringify(debts[0]));
  }

  // the period report is still there
  await p.click('main .seg[aria-label="Tipo de relatório"] button:text("Resultados do período")'); await wait(500);
  ok('aba Resultados do período com PDF, Excel e CSV', !!(await p.$('main button:text("CSV")')) && (await txt(p)).includes('Resultado por mês'));

  // phone
  const m = await ctx(390, 844); const q = await page(m, FIN, 'cel: '); await login(q); await wait(1500);
  await q.goto(FIN + '#/relatorios'); await wait(1200);
  ok('celular 390 px: sem rolagem lateral', (await q.evaluate(() => document.documentElement.scrollWidth)) <= 390, String(await q.evaluate(() => document.documentElement.scrollWidth)));
  await q.screenshot({ path: path.join(os.tmpdir(), 'relatorio-390.png'), fullPage: true });
});
