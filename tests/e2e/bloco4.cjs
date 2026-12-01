// Bloco 4: backup reminder and last backup date, editable display name.
const { suite, FIN, plus, wait, txt } = require('./_lib.cjs');

suite('bloco4', async ({ ok, ctx, page, login, dbOf }) => {
  const c = await ctx(1280, 900); const p = await page(c, FIN); await login(p); const db = dbOf(p);
  await p.goto(FIN + '#/visao-geral'); await wait(1200);
  ok('sem lançamentos: nenhum aviso de backup', !(await p.$('#backup-note')));
  await db(`const now = Date.now();
    await db.doc(B+"finAccounts/nu").set({ name:"Nubank", type:"corrente", opening:0, status:"ativa", order:0, createdAt:now, updatedAt:now });
    await db.doc(B+"finTxns/a").set({ kind:"despesa", desc:"Mercado", amount:1000, date:arg, status:"efetivado", accountId:"nu", categoryId:"alimentacao", createdAt:now, updatedAt:now });`, plus(0));
  await wait(1200);
  ok('com lançamentos e sem backup: aviso na Visão geral', (await txt(p, '#backup-note')).includes('ainda não fez backup'));
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 10000 }), p.click('#backup-note button')]);
  ok('"Fazer backup agora" baixa o arquivo', /^financeiro-backup-\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()));
  await wait(600);
  ok('depois do backup, o aviso some', !(await p.$('#backup-note')));
  await p.goto(FIN + '#/configuracoes'); await wait(900);
  ok('Configurações: "Último backup: hoje"', (await txt(p, '#backup-age')).includes('Último backup: hoje'));
  await p.evaluate(d => localStorage.setItem('fin:lastBackup', d), plus(-45));
  await p.goto(FIN + '#/visao-geral'); await wait(900);
  ok('mais de 30 dias: "Seu último backup foi há 45 dias"', (await txt(p, '#backup-note')).includes('há 45 dias'));
  await p.evaluate(d => localStorage.setItem('fin:lastBackup', d), plus(-10));
  await p.reload(); await wait(2500);
  ok('10 dias: sem aviso', !(await p.$('#backup-note')));
  await p.goto(FIN + '#/configuracoes'); await wait(900);
  ok('Configurações: "há 10 dias"', (await txt(p, '#backup-age')).includes('há 10 dias'));

  // display name
  ok('nome inicial é o da conta Google', (await txt(p, '#me-name')) === 'Luiz Otávio Moreira');
  await p.fill('#set-name', 'Luiz Otavio'); await p.click('form button:text("Salvar")'); await wait(500);
  ok('nome novo aparece no menu', (await txt(p, '#me-name')) === 'Luiz Otavio');
  await p.reload(); await wait(2500);
  ok('continua depois de recarregar', (await txt(p, '#me-name')) === 'Luiz Otavio' && (await p.inputValue('#set-name')) === 'Luiz Otavio');
  ok('o PDF usa o nome escolhido', (await p.evaluate(() => document.querySelector('#me-name').textContent)) === 'Luiz Otavio');
  await p.click('button:text("Usar o nome da conta Google")'); await wait(500);
  ok('volta para o nome da conta Google', (await txt(p, '#me-name')) === 'Luiz Otávio Moreira');

  const pc = await ctx(390, 844); const ph = await page(pc, FIN, 'phone: '); await login(ph);
  for (const r of ['visao-geral', 'configuracoes']) { await ph.goto(FIN + '#/' + r); await wait(1000); ok('celular sem rolagem lateral em #/' + r, await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)); }
  if (process.env.SHOTS) { await ph.goto(FIN + '#/visao-geral'); await wait(900); await ph.screenshot({ path: process.env.SHOTS + '/b4-phone.png' }); await p.goto(FIN + '#/configuracoes'); await wait(900); await p.screenshot({ path: process.env.SHOTS + '/b4-desk.png' }); }
});
