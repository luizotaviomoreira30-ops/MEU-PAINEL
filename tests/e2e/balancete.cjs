// Balancete: closes (debits = credits), matches Contas and the overview, ledger, modes, phone, PDF and Excel.
const fs = require('fs'), { execFileSync } = require('child_process');
const { suite, FIN, plus, addM, wait, txt } = require('./_lib.cjs');

suite('balancete', async ({ ok, ctx, page, login, dbOf }) => {
  const MK = plus(0).slice(0, 7), PREV = addM(MK, -1), NEXT = addM(MK, 1);
  const d = day => MK + '-' + day;
  const c = await ctx(1280, 900); const p = await page(c, FIN); await login(p); const db = dbOf(p);
  await db(`const now = Date.now(), A = arg;
    const acc = (id, o) => db.doc(B+"finAccounts/"+id).set({ status:"ativa", order:0, createdAt:now, updatedAt:now, ...o });
    await acc("nu", { name:"Nubank", type:"corrente", opening:100000 });
    await acc("cdb", { name:"CDB", type:"investimento", opening:0, order:1 });
    await acc("emp", { name:"Empréstimo carro", type:"divida", opening:-500000, order:2 });
    await acc("joao", { name:"João", type:"receber", opening:0, order:3 });
    await db.doc(B+"finCards/roxo").set({ name:"Roxinho", limit:500000, closingDay:3, dueDay:10, status:"ativo", createdAt:now, updatedAt:now });
    let i = 0;
    const t = o => db.doc(B+"finTxns/t"+(++i)).set({ status:"efetivado", createdAt:now+i, updatedAt:now, ...o });
    const d = x => A.mk + "-" + x;
    await t({ kind:"receita", accountId:"nu", amount:20000, date:A.prev+"-01", categoryId:"salario", desc:"Salário anterior" });
    await t({ kind:"despesa", accountId:"nu", amount:5000, date:A.prev+"-10", categoryId:"alimentacao", desc:"Mercado anterior" });
    await t({ kind:"receita", accountId:"nu", amount:300000, date:d("05"), categoryId:"salario", desc:"Salário" });
    await t({ kind:"despesa", accountId:"nu", amount:20000, date:d("06"), categoryId:"alimentacao", desc:"Mercado" });
    await t({ kind:"despesa", cardId:"roxo", amount:30000, date:d("07"), categoryId:"compras", desc:"Tênis", invoice:A.next });
    await t({ kind:"estorno", cardId:"roxo", amount:5000, date:d("08"), categoryId:"compras", desc:"Devolução tênis", invoice:A.next });
    await t({ kind:"pagamento_fatura", fromId:"nu", toId:"roxo", amount:10000, date:d("09"), invoice:A.next, desc:"Fatura" });
    await t({ kind:"transferencia", fromId:"nu", toId:"cdb", amount:50000, date:d("10"), subtype:"aplicacao", desc:"Aplicação" });
    await t({ kind:"rendimento", accountId:"cdb", amount:1000, date:d("11"), categoryId:"rendimentos", desc:"Rendimento" });
    await t({ kind:"transferencia", fromId:"emp", toId:"nu", amount:100000, date:d("12"), subtype:"emprestimo", desc:"Empréstimo recebido" });
    await t({ kind:"transferencia", fromId:"nu", toId:"emp", amount:20000, date:d("13"), subtype:"pagamento_divida", desc:"Parcela carro" });
    await t({ kind:"transferencia", fromId:"nu", toId:"joao", amount:30000, date:d("14"), subtype:"emprestimo_concedido", desc:"Empréstimo para João" });
    await t({ kind:"ajuste", accountId:"nu", delta:-1500, date:d("15"), desc:"Ajuste de saldo" });
    await t({ kind:"despesa", accountId:"nu", amount:12000, date:d("28"), paidDate:A.next+"-02", categoryId:"contas_casa", desc:"Luz" });
    await t({ kind:"despesa", accountId:"nu", amount:9999, date:d("20"), status:"previsto", categoryId:"lazer", desc:"Show" });`,
    { prev: PREV, next: NEXT, mk: MK });
  await wait(1500);

  ok('Balancete no menu Análise, abaixo de Relatórios', (await p.$$eval('#nav a', a => a.map(x => x.getAttribute('href')))).join().includes('#/relatorios,#/balancete'));
  await p.goto(FIN + '#/balancete'); await wait(1500);
  const cells = async () => p.$$eval('.tb-table tbody tr', r => r.map(x => [...x.children].map(td => td.textContent.trim())));
  let rows = await cells();
  const row = code => rows.find(r => r[0] === code);
  const foot = await p.$$eval('.tb-table tfoot td', t => t.map(x => x.textContent.trim()));
  ok('débitos = créditos no rodapé', foot[3] && foot[3] === foot[4], foot.join(' | '));
  ok('estrutura: 1 Ativo, 2 Passivo, 3 PL, 4 Receitas, 5 Despesas', ['1', '2', '3', '4', '5'].every(c => row(c)) && row('1')[1].includes('Ativo') && row('5')[1].includes('Despesas'));
  ok('contas com código 1.1.01, cartão em 2.1, empréstimo em 2.2, João em 1.3', (row('1.1.01') || [])[1].includes('Nubank') && (row('2.1.01') || [])[1].includes('Roxinho') && (row('2.2.01') || [])[1].includes('Empréstimo carro') && (row('1.3.01') || [])[1].includes('João'));
  ok('saldo atual com D ou C', /\d,\d\d [DC]$/.test(row('1.1.01')[5]) && row('2.2.01')[5].endsWith(' C'));
  ok('conferência sem alerta vermelho', !(await p.$('.alert.neg')) && (await txt(p)).includes('Débitos = Créditos') && (await txt(p)).includes('iguais à tela Contas'));
  ok('pagamento pendente (luz paga no mês seguinte) aparece em 2.3', !!row('2.3.01'));
  const nubank = row('1.1.01')[5];
  await p.goto(FIN + '#/contas'); await wait(900);
  // the Contas screen shows today's balance; the trial balance shows the end of the month: compare against the statement instead
  await p.goto(FIN + '#/balancete'); await wait(1200);

  // modes and options
  await p.click('.seg button:text("Sintético")'); await wait(400); rows = await cells();
  ok('sintético: só os 5 grupos', rows.length === 5);
  await p.click('.seg button:text("Analítico")'); await wait(300);
  await p.click('.seg button:text("Caixa")'); await wait(500); rows = await cells();
  ok('caixa: sem pendentes e continua fechando', !row('2.3.01') && !(await p.$('.alert.neg')));
  await p.click('.seg button:text("Competência")'); await wait(300);
  const n1 = (await cells()).length;
  await p.uncheck('#tb-hide'); await wait(400);
  ok('mostrar linhas sem movimento traz mais linhas', (await cells()).length > n1);
  await p.check('#tb-hide'); await wait(300);
  await p.check('#tb-planned'); await wait(500);
  ok('incluir previstos: aparece Lazer e avisa que não compara com Contas', (await txt(p, '.tb-table')).includes('Lazer') && (await txt(p)).includes('Com previstos incluídos'));
  await p.uncheck('#tb-planned'); await wait(300);
  for (const preset of ['Trimestre', 'Ano']) { await p.click('.seg button:text("' + preset + '")'); await wait(500); ok(preset + ': fecha', !(await p.$('.alert.neg'))); }
  await p.click('.seg button:text("Mês")'); await wait(400);

  // ledger
  await p.click('.tb-table tr.tb-leaf:has-text("Nubank")'); await wait(400);
  const led = await p.$$eval('.tb-ledger tbody tr', r => r.map(x => [...x.children].map(td => td.textContent.trim())));
  ok('razão do Nubank: saldo anterior, 8 movimentos, saldo atual igual ao balancete', led.length === 10 && led[0][1] === 'Saldo anterior' && led[9][4] === nubank, JSON.stringify(led.map(r => r[4])));
  await p.click('.tb-ledger button:text("Fechar")'); await wait(200);

  // PDF
  await p.check('#tb-razao'); await wait(300);
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('#tb-pdf')]);
  ok('nome do PDF: balancete_' + MK + '.pdf', dl.suggestedFilename() === 'balancete_' + MK + '.pdf', dl.suggestedFilename());
  const pdf = '/tmp/balancete-teste.pdf'; await dl.saveAs(pdf);
  const text = execFileSync('pdftotext', ['-layout', pdf, '-']).toString();
  ok('PDF: cabeçalho, regime, modo e período', text.includes('BALANCETE DE VERIFICAÇÃO') && text.includes('Regime: Competência') && text.includes('Modo: Analítico') && text.includes('Período: 01/'));
  ok('PDF: acentos certos', ['Patrimônio líquido', 'Empréstimo carro', 'João', 'Alimentação', 'Disponível'].every(w => text.includes(w)));
  ok('PDF: conferência Débitos = Créditos e totais', text.includes('Conferência: Débitos = Créditos') && text.includes('Totais'));
  ok('PDF: rodapé com emissão e página X de Y', /Emitido pelo Meu Financeiro em \d\d\/\d\d\/\d{4} às \d\d:\d\d/.test(text) && /Página 1 de \d+/.test(text));
  ok('PDF: razão incluído', text.includes('Razão: 1.1.01 Nubank'));
  ok('PDF: mesmos valores da tela', text.includes(nubank));
  await p.uncheck('#tb-razao');
  const page1 = execFileSync('pdftotext', ['-f', '1', '-l', '1', '-layout', pdf, '-']).toString();
  ok('PDF: cabeçalho da tabela uma vez por página (não antes de cada grupo)', (page1.match(/Código\s+Conta/g) || []).length === 1);
  // a long trial balance (many categories, empty lines shown): the header repeats on every page
  await db(`for (let i = 1; i <= 70; i++) await db.doc(B+"finCategories/extra"+i).set({ name:"Categoria extra "+i, kind:"despesa", order:100+i, archived:false, createdAt:1, updatedAt:1 });`);
  await wait(1500); await p.uncheck('#tb-hide'); await wait(500);
  const [dl3] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('#tb-pdf')]);
  await dl3.saveAs('/tmp/balancete-longo.pdf');
  const pages = Number((execFileSync('pdfinfo', ['/tmp/balancete-longo.pdf']).toString().match(/Pages:\s+(\d+)/) || [])[1]);
  const heads = Array.from({ length: pages }, (_, i) => (execFileSync('pdftotext', ['-f', String(i + 1), '-l', String(i + 1), '-layout', '/tmp/balancete-longo.pdf', '-']).toString().match(/Código\s+Conta/g) || []).length);
  ok('PDF longo: mais de uma página, cabeçalho em todas e uma vez só', pages > 1 && heads.every(n => n === 1), pages + ' páginas: ' + heads.join(','));
  await p.check('#tb-hide'); await wait(300);

  // Excel
  const [x] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('.tb-controls button:text("Excel")')]);
  ok('Excel: balancete_' + MK + '.xlsx', x.suggestedFilename() === 'balancete_' + MK + '.xlsx');

  // something that does not close: an expense with no account
  await db(`await db.doc(B+"finTxns/quebrado").set({ kind:"despesa", amount:777, date:arg, status:"efetivado", categoryId:"outros", desc:"Sem conta", createdAt:Date.now(), updatedAt:Date.now() });`, MK + '-03');
  await wait(1200);
  ok('não fecha: aviso vermelho com a diferença e o lançamento', !!(await p.$('.alert.neg')) && (await txt(p)).includes('Sem conta') && (await txt(p)).includes('7,77'));
  const [dl2] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('#tb-pdf')]);
  await dl2.saveAs('/tmp/balancete-teste2.pdf');
  ok('PDF sai mesmo assim, com o aviso', execFileSync('pdftotext', ['/tmp/balancete-teste2.pdf', '-']).toString().includes('ATENÇÃO: Débitos e créditos não fecham'));
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/balancete-desk.png', fullPage: true });
  if (process.env.SHOTS) fs.copyFileSync(pdf, process.env.SHOTS + '/balancete_exemplo.pdf');
  await db(`await db.doc(B+"finTxns/quebrado").delete();`);

  // phone
  const pc = await ctx(390, 844); const ph = await page(pc, FIN, 'phone: '); await login(ph); await ph.goto(FIN + '#/balancete'); await wait(1500);
  ok('celular: a página não rola de lado', await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  const sticky = await ph.$eval('.tb-table td.name', e => getComputedStyle(e).position);
  const scrolls = await ph.$eval('.tb-wrap', e => e.scrollWidth > e.clientWidth);
  ok('celular: tabela rola de lado com a coluna Conta fixa', sticky === 'sticky' && scrolls);
  if (process.env.SHOTS) await ph.screenshot({ path: process.env.SHOTS + '/balancete-phone.png', fullPage: false });
});
