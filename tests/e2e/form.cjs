// The "Novo lançamento" form: what is on screen, remembered choices, Enter, "Salvar e lançar outro".
const { suite, FIN, plus, wait, txt } = require('./_lib.cjs');

suite('form', async ({ ok, ctx, page, login, dbOf }) => {
  const T = plus(0);
  const c = await ctx(1280, 840); const p = await page(c, FIN); await login(p); const db = dbOf(p);
  await db(`const now = Date.now();
    await db.doc(B+"finAccounts/nubank").set({ name:"Nubank", type:"corrente", opening:100000, status:"ativa", order:0, createdAt:now, updatedAt:now });
    await db.doc(B+"finTxns/old").set({ kind:"despesa", desc:"Mercado", amount:5000, date:arg, status:"efetivado", accountId:"nubank", categoryId:"alimentacao", createdAt:now-1000, updatedAt:now });`, T);
  await wait(1500);
  const openNew = async () => { await p.click('#new-txn'); await wait(400); };
  const visible = sel => p.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest('[hidden]') && !(e.closest('details') && !e.closest('details').open && e.closest('summary') === null); }, sel);

  await openNew();
  ok('uma conta só: já vem selecionada', (await p.inputValue('#f-where')) === 'a:nubank');
  const tabsTop = await p.$$eval('.modal .seg-line button', b => [...new Set(b.map(x => x.offsetTop))].length);
  ok('abas numa linha só', tabsTop === 1);
  ok('à vista: descrição, valor, data, conta, situação, categoria', (await Promise.all(['#f-desc', '#f-amount', '#f-date', '#f-where', '#f-status', '#f-categoryId'].map(visible))).every(Boolean));
  ok('em Mais detalhes (fechado): pagamento, subcategoria, forma, repetir, etiquetas, observações',
    !(await Promise.all(['#f-paidDate', '#f-subcategory', '#f-method', '#f-repeat', '#f-tags', '#f-notes'].map(visible))).some(Boolean) && !(await p.$eval('.more-box', d => d.open)));
  const box = await p.$eval('.modal button[type=submit]', b => { const r = b.getBoundingClientRect(); return r.bottom; });
  ok('Salvar visível sem rolar em 840 px', box <= 840, String(box));
  await p.fill('#f-desc', 'mercado'); await p.press('#f-desc', 'Tab'); await wait(200);
  ok('categoria lembrada pela descrição', (await p.inputValue('#f-categoryId')) === 'alimentacao');
  await p.fill('#f-amount', '23,40'); await p.press('#f-amount', 'Enter'); await wait(1200);
  let tx = await db('return (await db.collection(B+"finTxns").get()).docs.map(d=>d.data())');
  ok('Enter salva', tx.some(t => t.desc === 'mercado' && t.amount === 2340 && t.categoryId === 'alimentacao') && !(await p.$('.modal')));

  // "Salvar e lançar outro"
  await openNew();
  await p.fill('#f-desc', 'Café'); await p.fill('#f-amount', '7,50'); await p.fill('#f-date', plus(-1)); await p.selectOption('#f-categoryId', 'alimentacao');
  await p.click('.modal button:text("Salvar e lançar outro")'); await wait(1300);
  tx = await db('return (await db.collection(B+"finTxns").get()).docs.map(d=>d.data())');
  ok('salva o primeiro', tx.some(t => t.desc === 'Café' && t.amount === 750));
  ok('abre outro mantendo conta e data, resto limpo', await p.isVisible('.modal') && (await p.inputValue('#f-where')) === 'a:nubank' && (await p.inputValue('#f-date')) === plus(-1)
    && (await p.inputValue('#f-desc')) === '' && (await p.inputValue('#f-amount')) === '' && (await p.inputValue('#f-categoryId')) === '');
  // Mais detalhes
  await p.click('.more-box summary'); await wait(200);
  ok('Mais detalhes abre', await visible('#f-notes'));
  await p.fill('#f-notes', 'teste'); await p.press('#f-notes', 'Tab'); await wait(200);
  ok('mostra quantos estão preenchidos', (await txt(p, '.more-box summary')).includes('1 preenchido'));
  await p.click('.modal button:text("Cancelar")'); await wait(300);

  // several accounts: the last one used comes back
  await db(`const now = Date.now(); await db.doc(B+"finAccounts/inter").set({ name:"Inter", type:"corrente", opening:0, status:"ativa", order:1, createdAt:now, updatedAt:now });`);
  await wait(1000);
  await openNew(); await p.selectOption('#f-where', 'a:inter'); await p.fill('#f-desc', 'Padaria'); await p.fill('#f-amount', '12'); await p.selectOption('#f-categoryId', 'alimentacao');
  await p.click('.modal button[type=submit]'); await wait(1200);
  await openNew();
  ok('com várias contas, lembra a última usada', (await p.inputValue('#f-where')) === 'a:inter');
  await p.click('.seg-line button:text("Receita")'); await wait(300);
  ok('trocar de aba mantém o formulário em uma linha', (await p.$$eval('.modal .seg-line button', b => [...new Set(b.map(x => x.offsetTop))].length)) === 1);
  await p.click('.modal button:text("Cancelar")'); await wait(300);

  // editing keeps the extra fields reachable
  await db(`const now = Date.now(); await db.doc(B+"finTxns/n1").set({ kind:"despesa", desc:"Com obs", amount:100, date:arg, status:"efetivado", accountId:"nubank", categoryId:"outros", notes:"anotação", tags:["casa"], createdAt:now, updatedAt:now });`, T);
  await wait(1000);
  await p.goto(FIN + '#/lancamentos'); await wait(900);
  await p.click('text=Com obs'); await wait(500);
  ok('editar: Mais detalhes avisa o que está preenchido', (await txt(p, '.more-box summary')).includes('2 preenchidos'));
  ok('editar não oferece "lançar outro"', !(await p.$('.modal button:text("Salvar e lançar outro")')));
  await p.click('.modal button:text("Cancelar")'); await wait(300);

  // phone
  const pc = await ctx(390, 844); const ph = await page(pc, FIN, 'phone: '); await login(ph); await wait(800);
  await ph.click('#fab'); await wait(500);
  const seg = await ph.$eval('.modal .seg-line', e => ({ rows: [...new Set([...e.children].map(x => x.offsetTop))].length, scrolls: e.scrollWidth > e.clientWidth }));
  ok('celular: abas numa linha, com rolagem lateral', seg.rows === 1 && seg.scrolls, JSON.stringify(seg));
  ok('celular: a página não rola de lado', await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  const pb = await ph.$eval('.modal button[type=submit]', b => { const r = b.getBoundingClientRect(); return { bottom: r.bottom, right: r.right, left: r.left }; });
  ok('celular: Salvar visível inteiro', pb.bottom <= 844 && pb.right <= 390 && pb.left >= 0, JSON.stringify(pb));
  const wide = await ph.$$eval('.modal .field', els => els.filter(e => e.getBoundingClientRect().right > 390).length);
  ok('celular: nenhum campo sai da tela', wide === 0, String(wide));
  ok('Mais detalhes fica depois da categoria', await ph.evaluate(() => { const c = document.querySelector('#f-categoryId'), m = document.querySelector('.more-box'); return !!(c.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  if (process.env.SHOTS) { await ph.screenshot({ path: process.env.SHOTS + '/form-phone.png' }); await openNew(); await p.screenshot({ path: process.env.SHOTS + '/form-desk.png' }); }

  // Repeat monthly until a chosen month (e.g. a shared subscription that changes price later).
  const start = (() => { const d = new Date(); const m = new Date(d.getFullYear(), d.getMonth() + 1, 10); return m.getFullYear() + '-' + String(m.getMonth() + 1).padStart(2, '0') + '-10'; })();
  const addMk = (mk, n) => { const d = new Date(+mk.slice(0, 4), +mk.slice(5, 7) - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const END = addMk(start.slice(0, 7), 9);
  await p.goto(FIN + '#/a-pagar-receber'); await wait(900);
  await p.click('button:text("+ Conta a receber")'); await wait(400);
  await p.fill('#f-desc', 'ALESSANDRA (NETFLIX)'); await p.fill('#f-amount', '12,95'); await p.fill('#f-date', start); await p.selectOption('#f-categoryId', 'reembolsos'); await p.selectOption('#f-accountId', 'nubank');
  await p.evaluate(() => { document.querySelector('.modal .more-box').open = true; });
  ok('"Repetir até" só aparece com Repetir marcado', !(await visible('#f-repeatUntil')));
  await p.check('#f-repeat'); await wait(200);
  ok('"Repetir até" aparece', await visible('#f-repeatUntil'));
  await p.fill('#f-repeatUntil', addMk(start.slice(0, 7), -1)); await p.click('.modal button[type=submit]'); await wait(500);
  ok('mês final antes do início: avisa e não salva', (await txt(p, '.modal')).includes('precisa ser igual ou depois'));
  await p.fill('#f-repeatUntil', END); await p.click('.modal button[type=submit]'); await wait(2500);
  const rules = await db('return (await db.collection(B+"finRecurring").get()).docs.map(d => d.data())');
  ok('recorrência guarda o mês final', rules.length === 1 && rules[0].endMonth === END && rules[0].template.amount === 1295, JSON.stringify(rules));
  const made = await db('return (await db.collection(B+"finTxns").get()).docs.map(d => d.data()).filter(t => t.recurrence).map(t => t.date).sort()');
  ok('10 meses a receber, do dia 10 de ' + start.slice(0, 7) + ' até ' + END, made.length === 10 && made[0] === start && made[9] === END + '-10' && made.every(d => d.endsWith('-10')), made.join(','));
});
