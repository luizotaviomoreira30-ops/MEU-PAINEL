// "Importar extrato": OFX and CSV preview, suggestions, no duplicates, planned entry found, balance check, undo,
// card CSV, unknown CSV mapped by hand and the phone layout. Uses only the synthetic files in tests/fixtures.
const path = require('path');
const fs = require('fs');
const os = require('os');
const { suite, FIN, wait, txt } = require('./_lib.cjs');
const FX = n => path.join(__dirname, '..', 'fixtures', n);

suite('importar', async ({ ok, ctx, page, login, dbOf }) => {
  const c = await ctx(1280, 900); const p = await page(c, FIN); await login(p); const db = dbOf(p);
  await db(`const now = Date.now();
    await db.doc(B+"finAccounts/nubank").set({ name:"Nubank", type:"corrente", opening:50000, openDate:"2026-11-01", status:"ativa", order:0, createdAt:now, updatedAt:now });
    await db.doc(B+"finCards/roxo").set({ name:"Roxinho", limit:500000, closingDay:3, dueDay:10, status:"ativo", createdAt:now, updatedAt:now });
    const t = { categoryId:null, subcategory:"", method:"", tags:[], notes:"", cardId:null, invoice:null, dueDate:null, paidDate:null, createdAt:now, updatedAt:now };
    await db.doc(B+"finTxns/igreja").set({ ...t, kind:"despesa", desc:"Pix para Igreja Sao Teste", amount:800, date:"2026-11-13", status:"efetivado", accountId:"nubank", categoryId:"outros" });
    await db.doc(B+"finTxns/beltrano").set({ ...t, kind:"receita", desc:"Beltrano: aluguel da garagem", amount:2300, date:"2026-11-28", status:"previsto", accountId:"nubank", categoryId:"outras_receitas" });`);
  await wait(1500);
  const all = () => db('return (await db.collection(B+"finTxns").get()).docs.map(d=>({id:d.id,...d.data()}))');
  const accs = () => db('return (await db.collection(B+"finAccounts").get()).docs.map(d=>({id:d.id,...d.data()}))');
  const rowOf = async needle => p.$$eval('tr.imp-row', (rs, n) => {
    const r = rs.find(x => x.querySelector('.memo').getAttribute('title').includes(n) || x.querySelector('.c-desc input').value.includes(n));
    if (!r) return null;
    const sels = r.querySelectorAll('select');
    return { on: r.querySelector('input[type=checkbox]').checked, kind: sels[0].value, second: sels[1] ? sels[1].value : null,
      secondText: sels[1] ? sels[1].selectedOptions[0].textContent : r.querySelector('.c-kind').textContent, chip: r.querySelector('.chip').textContent, desc: r.querySelector('.c-desc input').value };
  }, needle);

  // ---------- OFX of the account ----------
  await p.goto(FIN + '#/contas'); await wait(900);
  await p.click('#go-import'); await wait(700);
  ok('botão Importar extrato abre a tela', (await txt(p, '#page-title')) === 'Importar extrato');
  await p.selectOption('#imp-target', 'a:nubank');
  await p.setInputFiles('#imp-file', FX('extrato-conta.ofx')); await wait(900);
  ok('prévia com as 10 linhas, nada gravado ainda', (await p.$$('tr.imp-row')).length === 10 && (await all()).length === 2);
  const own = await rowOf('Luiz Otavio');
  ok('Pix de mim mesmo (outro banco) vira transferência, com conta nova sugerida', own && own.kind === 'transferencia' && own.second === 'new' && own.secondText.includes('Mercado Pago'), JSON.stringify(own));
  const fat = await rowOf('Pagamento de fatura');
  ok('pagamento de fatura reconhece o único cartão', fat && fat.kind === 'pagamento_fatura' && fat.second === 'roxo', JSON.stringify(fat));
  const rdb = await rowOf('Aplicação RDB');
  ok('aplicação vira transferência para investimento (RDB Nubank)', rdb && rdb.kind === 'transferencia' && rdb.secondText.includes('RDB Nubank') && rdb.secondText.includes('investimento'), JSON.stringify(rdb));
  const pad = await rowOf('PADARIA');
  ok('descrição limpa e categoria sugerida pela descrição', pad && pad.desc === 'Pix para Padaria Pao Quente Ltda' && pad.kind === 'despesa' && pad.second === 'alimentacao', JSON.stringify(pad));
  const igr = await rowOf('IGREJA');
  ok('mesma data, valor e descrição: "Já existe", desmarcada', igr && igr.chip === 'Já existe' && !igr.on, JSON.stringify(igr));
  const bel = await rowOf('Beltrano');
  ok('previsto do mesmo valor perto da data: "Previsto encontrado"', bel && bel.chip === 'Previsto encontrado' && bel.on && bel.secondText.includes('Beltrano: aluguel'), JSON.stringify(bel));
  await p.screenshot({ path: path.join(os.tmpdir(), 'importar-1280.png'), fullPage: true });
  ok('saldo final do extrato aparece na prévia', (await txt(p, 'main')).includes('Saldo final no extrato: R$ 90,00'));
  // a description edited in the preview is the one saved
  await p.$$eval('tr.imp-row', rs => { const r = rs.find(x => x.querySelector('.memo').textContent.includes('CICLANO')); const i = r.querySelector('.c-desc input'); i.value = 'Pix para Ciclano (almoço)'; i.dispatchEvent(new Event('change', { bubbles: true })); });
  ok('botão mostra quantos vão entrar', (await txt(p, '#imp-save')) === 'Importar 9 lançamentos', await txt(p, '#imp-save'));
  await p.click('#imp-save'); await wait(2500);
  let tx = await all();
  const imported = tx.filter(t => t.id.startsWith('imp_'));
  ok('8 lançamentos novos gravados, marcados como vindos do extrato', imported.length === 8 && imported.every(t => t.importedFrom && t.importedFrom.app === 'extrato' && t.importedFrom.format === 'ofx'), imported.length + '');
  ok('descrição editada foi gravada', imported.some(t => t.desc === 'Pix para Ciclano (almoço)'));
  ok('o lançamento que já existia não foi duplicado', tx.filter(t => !t.deleted && t.kind === 'despesa' && t.amount === 800).length === 1);
  const b = tx.find(t => t.id === 'beltrano');
  ok('previsto marcado como pago (sem criar outro)', b.status === 'efetivado' && b.paidDate === '2026-11-30' && b.importedFrom && b.importedFrom.matched === true);
  let A = await accs();
  const mp = A.find(a => a.name === 'Mercado Pago'), inv = A.find(a => a.name === 'RDB Nubank');
  ok('contas sugeridas criadas uma vez cada', mp && mp.type === 'corrente' && inv && inv.type === 'investimento' && A.filter(a => a.name === 'RDB Nubank').length === 1);
  ok('transferência própria: entrou do Mercado Pago', imported.some(t => t.kind === 'transferencia' && t.fromId === mp.id && t.toId === 'nubank' && t.amount === 100000));
  ok('aplicação e resgate usam a mesma conta de investimento', imported.filter(t => t.kind === 'transferencia' && (t.toId === inv.id || t.fromId === inv.id)).length === 2);
  ok('pagamento de fatura com a fatura certa', imported.some(t => t.kind === 'pagamento_fatura' && t.toId === 'roxo' && /^\d{4}-\d{2}$/.test(t.invoice)));
  ok('as duas padarias iguais no mesmo dia entraram (não são duplicata)', imported.filter(t => t.amount === 650).length === 2);
  ok('conferência: saldo confere com o extrato', (await txt(p, '#imp-balance')).includes('confere'), await txt(p, '#imp-balance'));
  await p.goto(FIN + '#/contas/nubank'); await wait(900);
  ok('extrato da conta mostra o saldo do banco', (await txt(p, '.kpi.hero')).includes('R$ 90,00'), await txt(p, '.kpi.hero'));

  // ---------- same file again: nothing new ----------
  await p.click('.toolbar a:text("Importar extrato")'); await wait(700);
  ok('vindo do extrato da conta, ela já vem escolhida', (await p.inputValue('#imp-target')) === 'a:nubank');
  await p.setInputFiles('#imp-file', FX('extrato-conta.ofx')); await wait(900);
  const chips = await p.$$eval('tr.imp-row .chip', e => e.map(x => x.textContent));
  ok('importar de novo: tudo "Já importado" ou "Já existe"', chips.filter(x => x === 'Já importado').length === 9 && chips.filter(x => x === 'Já existe').length === 1, chips.join(','));
  ok('nada para importar', await p.$eval('#imp-save', e => e.disabled));
  await p.click('.imp-bar button:text("Cancelar")'); await wait(400);

  // ---------- undo ----------
  ok('importação aparece na lista', (await txt(p, 'main')).includes('extrato-conta.ofx') && (await txt(p, 'main')).includes('8 importados'));
  await p.click('.loan-row button:text("Desfazer")'); await wait(200);
  await p.click('.loan-row button:text("Confirmar: desfazer")'); await wait(2500);
  tx = await all(); A = await accs();
  ok('desfazer: lançamentos importados excluídos (sem apagar)', tx.filter(t => t.id.startsWith('imp_')).length === 8 && tx.filter(t => t.id.startsWith('imp_')).every(t => t.deleted === true));
  const b2 = tx.find(t => t.id === 'beltrano');
  ok('desfazer: previsto volta a previsto', b2.status === 'previsto' && !b2.paidDate && !b2.importedFrom);
  ok('desfazer: contas criadas pela importação saem', ['Mercado Pago', 'RDB Nubank'].every(n => A.find(a => a.name === n).deleted === true));
  ok('o lançamento que já existia continua', !tx.find(t => t.id === 'igreja').deleted);
  ok('lista de importações fica vazia', (await txt(p, 'main')).includes('Nenhuma importação ainda'));
  // after undoing, the same file can come in again
  await p.setInputFiles('#imp-file', FX('extrato-conta.ofx')); await wait(900);
  ok('depois de desfazer, o arquivo pode ser importado de novo', (await p.$$eval('tr.imp-row .chip', e => e.map(x => x.textContent))).filter(x => x === 'Novo').length === 8);
  await p.click('.imp-bar button:text("Cancelar")'); await wait(300);

  // ---------- card CSV ----------
  await p.goto(FIN + '#/cartoes'); await wait(900);
  await p.click('.toolbar a:text("Importar fatura")'); await wait(700);
  ok('vindo do cartão, ele já vem escolhido', (await p.inputValue('#imp-target')) === 'c:roxo');
  await p.setInputFiles('#imp-file', FX('nubank-cartao.csv')); await wait(900);
  ok('CSV da fatura reconhecido sem mapear colunas', (await p.$$('tr.imp-row')).length === 4);
  const uber = await rowOf('Uber'), pg = await rowOf('Pagamento recebido'), est = await rowOf('Estorno');
  ok('cartão: compra com categoria pela descrição', uber && uber.kind === 'despesa' && uber.second === 'transporte', JSON.stringify(uber));
  ok('cartão: pagamento recebido fica de fora', pg && pg.kind === 'ignorar' && !pg.on, JSON.stringify(pg));
  ok('cartão: crédito vira estorno', est && est.kind === 'estorno' && est.on, JSON.stringify(est));
  await p.click('#imp-save'); await wait(2200);
  tx = (await all()).filter(t => !t.deleted && t.cardId === 'roxo');
  ok('3 lançamentos no cartão, na fatura certa', tx.length === 3 && tx.every(t => /^\d{4}-\d{2}$/.test(t.invoice)) && tx.some(t => t.kind === 'estorno' && t.amount === 1000) && tx.some(t => t.kind === 'despesa' && t.amount === 2390 && t.method === 'credito'), JSON.stringify(tx.map(t => [t.kind, t.amount, t.invoice])));

  // ---------- an unknown CSV: columns chosen by hand ----------
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'imp-')), 'outro-banco.csv');
  fs.writeFileSync(tmp, 'Histórico;Quando;Quantia\nMercado Bom Preço;03/11/2026;-45,90\nSalário;05/11/2026;3.200,00\n');
  await p.goto(FIN + '#/importar'); await wait(700);
  await p.click('.imp-bar button:text("Cancelar")').catch(() => {});
  await p.click('button:text("Importar outro arquivo")').catch(() => {});
  await wait(300);
  await p.selectOption('#imp-target', 'a:nubank');
  await p.setInputFiles('#imp-file', tmp); await wait(800);
  ok('formato desconhecido pede as colunas', await p.isVisible('#map-ok'));
  await p.selectOption('#map-date', '1'); await p.selectOption('#map-amount', '2'); await p.selectOption('#map-desc', '0'); await wait(200);
  await p.click('#map-ok'); await wait(700);
  const merc = await rowOf('Mercado Bom'), sal = await rowOf('Salário');
  ok('colunas escolhidas: valores e datas certos', merc && merc.kind === 'despesa' && merc.second === 'alimentacao' && sal && sal.kind === 'receita' && sal.second === 'salario', JSON.stringify([merc, sal]));
  ok('valor com milhar e vírgula lido certo', (await txt(p, 'main')).includes('R$ 3.200,00'));

  // ---------- phone ----------
  const m = await ctx(390, 844); const q = await page(m, FIN, 'cel: '); await login(q);
  await q.goto(FIN + '#/importar?conta=nubank'); await wait(900);
  await q.setInputFiles('#imp-file', FX('extrato-conta.ofx')); await wait(900);
  const sw = await q.evaluate(() => document.documentElement.scrollWidth);
  ok('celular 390 px: prévia sem rolagem lateral', sw <= 390, 'largura ' + sw);
  const box = await q.$eval('tr.imp-row .c-kind select', e => e.getBoundingClientRect().right);
  ok('celular: cada linha cabe na tela', box <= 390, String(box));
  await q.screenshot({ path: path.join(os.tmpdir(), 'importar-390.png'), fullPage: true });
});
