// Vora: a third area beside Trabalho and Pessoal — selector, filter, colors, forms, contacts, week split.
const path = require('path');
const os = require('os');
const { suite, PAINEL, wait } = require('./_lib.cjs');

suite('vora', async ({ ok, ctx, page, login, dbOf }) => {
  const c = await ctx(1280, 900); const p = await page(c, PAINEL); await login(p); const db = dbOf(p);
  const now = Date.now(), t = new Date(now - 3 * 3600e3).toISOString().slice(0, 10);
  await db(`const now = ${now}, t = "${t}";
    await db.doc(B+"tasks/tv").set({ title:"Post da Vora", area:"vora", priority:"media", status:"afazer", lifeArea:"", createdAt:now });
    await db.doc(B+"tasks/tt").set({ title:"Relatório do trabalho", area:"trabalho", priority:"media", status:"afazer", lifeArea:"", createdAt:now });
    await db.doc(B+"tasks/tp").set({ title:"Consulta médica", area:"pessoal", priority:"media", status:"afazer", lifeArea:"", createdAt:now });
    await db.doc(B+"tasks/dv").set({ title:"Logo da Vora", area:"vora", priority:"media", status:"feito", doneAt:now, lifeArea:"", createdAt:now });
    await db.doc(B+"tasks/dt").set({ title:"Planilha", area:"trabalho", priority:"media", status:"feito", doneAt:now, lifeArea:"", createdAt:now });
    await db.doc(B+"goals/gv").set({ title:"100 clientes na Vora", area:"vora", status:"ativa", baseline:0, current:20, target:100, step:1, createdAt:now, updatedAt:now });
    await db.doc(B+"contacts/cv").set({ name:"Ana Cliente Vora", kind:"cliente", stage:"novo", area:"vora", createdAt:now });
    await db.doc(B+"contacts/ct").set({ name:"Bruno do Trabalho", kind:"cliente", stage:"", createdAt:now });
    await db.doc(B+"contacts/cp").set({ name:"Carla Amiga", kind:"amigo", stage:"", createdAt:now });`);
  await wait(1500);

  const seg = await p.$$eval('#area-seg button', b => b.map(x => x.textContent));
  ok('seletor: Tudo · Vora · Trabalho · Pessoal', seg.join('|') === 'Tudo|Vora|Trabalho|Pessoal', seg.join('|'));

  await p.evaluate(() => { location.hash = '#tarefas'; }); await wait(700);
  const all = await p.evaluate(() => document.querySelector('main').innerText);
  ok('Tudo: mostra as tarefas das três áreas', ['Post da Vora', 'Relatório do trabalho', 'Consulta médica'].every(x => all.includes(x)));
  const chip = await p.evaluate(() => { const c = [...document.querySelectorAll('.chip')].find(e => e.textContent === 'Vora'); return c && getComputedStyle(c).color; });
  ok('etiqueta "Vora" em roxo', chip === 'rgb(123, 63, 196)', String(chip));

  await p.click('#area-seg button[data-area="vora"]'); await wait(600);
  const vo = await p.evaluate(() => document.querySelector('main').innerText);
  ok('Vora: só as tarefas da Vora', vo.includes('Post da Vora') && !vo.includes('Relatório do trabalho') && !vo.includes('Consulta médica'));
  const pressed = await p.$eval('#area-seg button[data-area="vora"]', e => [e.getAttribute('aria-pressed'), getComputedStyle(e).backgroundColor]);
  ok('botão Vora marcado e pintado de roxo', pressed[0] === 'true' && pressed[1] === 'rgb(123, 63, 196)', pressed.join(' '));

  // new task while on Vora comes with Vora selected
  await p.evaluate(() => { location.hash = '#hoje'; }); await wait(600); await p.click('button:text("+ Nova tarefa")'); await wait(300);
  const sel = await p.$eval('.modal select#f-area', e => [e.value, [...e.options].map(o => o.textContent).join('|')]).catch(() => null);
  ok('nova tarefa já vem com a área Vora', sel && sel[0] === 'vora' && sel[1].includes('Vora'), JSON.stringify(sel));
  await p.keyboard.press('Escape'); await wait(200);

  await p.evaluate(() => { location.hash = '#metas'; }); await wait(700);
  const bar = await p.evaluate(() => { const b = document.querySelector('.bar.vora > span'); return b && getComputedStyle(b).backgroundColor; });
  ok('meta da Vora com a barra roxa', bar === 'rgb(123, 63, 196)', String(bar));

  await p.evaluate(() => { location.hash = '#contatos'; }); await wait(700);
  const cv = await p.evaluate(() => document.querySelector('main').innerText);
  ok('contatos na Vora: só os marcados Vora', cv.includes('Ana Cliente Vora') && !cv.includes('Bruno do Trabalho') && !cv.includes('Carla Amiga'));
  await p.click('#area-seg button[data-area="trabalho"]'); await wait(600);
  const ctw = await p.evaluate(() => document.querySelector('main').innerText);
  ok('contatos sem área seguem a regra do tipo (cliente = trabalho)', ctw.includes('Bruno do Trabalho') && !ctw.includes('Ana Cliente Vora') && !ctw.includes('Carla Amiga'));
  // editing a contact shows its area; saving without change does not write an area
  await p.click('button.person-name:text("Bruno do Trabalho")'); await wait(300);
  ok('editar contato: campo Área mostra Trabalho', (await p.$eval('.modal select#f-area', e => e.value)) === 'trabalho');
  await p.click('.modal button[type=submit]'); await wait(900);
  const bruno = await db('return (await db.doc(B+"contacts/ct").get()).data()');
  ok('salvar sem mudar não grava área à toa', bruno && bruno.area === undefined, JSON.stringify(bruno));
  await p.click('button.person-name:text("Bruno do Trabalho")'); await wait(300);
  await p.selectOption('.modal select#f-area', 'vora'); await p.click('.modal button[type=submit]'); await wait(900);
  ok('mover contato para a Vora grava a área', (await db('return (await db.doc(B+"contacts/ct").get()).data().area')) === 'vora');

  // home: week split shows the three areas
  await p.click('#area-seg button[data-area="tudo"]'); await wait(300);
  await p.evaluate(() => { location.hash = '#hoje'; }); await wait(900);
  const split = await p.evaluate(() => { const k = [...document.querySelectorAll('.kpi')].find(e => /Onde foi sua energia/.test(e.textContent)); return k && [k.querySelector('.amt').textContent, [...k.querySelectorAll('.split span')].map(s => s.className).join(',')]; });
  ok('Início: "Onde foi sua energia" conta a Vora', split && split[0] === '1 Vora · 1 trabalho' && split[1] === 'v,w', JSON.stringify(split));
  await p.screenshot({ path: path.join(os.tmpdir(), 'vora-1280.png') });

  // quick capture offers Vora
  const capOpts = await p.$$eval('#cap-area option', o => o.map(x => x.value)).catch(() => []);
  ok('anotar rápido: área tem Vora', capOpts.includes('vora'), capOpts.join(','));

  // phone: the four buttons fit, no sideways scroll
  const m = await ctx(390, 844); const q = await page(m, PAINEL, 'cel: '); await login(q); await wait(800);
  for (const tab of ['hoje', 'tarefas', 'contatos']) {
    await q.evaluate(x => { location.hash = '#' + x; }, tab); await wait(500);
    ok('celular #' + tab + ': sem rolagem lateral', (await q.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  }
  const segR = await q.$eval('#area-seg', e => e.getBoundingClientRect().right);
  ok('celular: o seletor cabe na tela', segR <= 390, String(segR));
  await q.click('#area-seg button[data-area="vora"]'); await wait(400);
  await q.evaluate(() => { location.hash = '#hoje'; }); await wait(500);
  await q.screenshot({ path: path.join(os.tmpdir(), 'vora-390.png') });

  // The third area is each person's own project: someone else on the access list does not see "Vora".
  const ANA = { sub: 'ana-vora-uid', email: 'ana.vora@gmail.com', email_verified: true, name: 'Ana Souza' };
  await p.evaluate(e => firebase.firestore().doc('config/access').set({ emails: [e] }, { merge: true }), ANA.email); await wait(500);
  const ca = await ctx(1280, 900); const a = await page(ca, PAINEL, 'ana: '); await login(a, ANA); await wait(800);
  const aSeg = await a.$$eval('#area-seg button', b => b.filter(x => !x.hidden).map(x => x.textContent));
  ok('amiga: seletor sem a Vora (Tudo · Trabalho · Pessoal)', aSeg.join('|') === 'Tudo|Trabalho|Pessoal', aSeg.join('|'));
  await a.click('button:text("+ Nova tarefa")'); await wait(300);
  const aOpts = await a.$$eval('.modal select#f-area option', o => o.map(x => x.textContent));
  ok('amiga: nova tarefa só oferece Trabalho e Pessoal', aOpts.join('|') === 'Trabalho|Pessoal', aOpts.join('|'));
  await a.keyboard.press('Escape'); await wait(200);
  ok('amiga: captura rápida sem Vora', !(await a.$$eval('#cap-area option', o => o.map(x => x.value))).includes('vora'));
  // she can name her own project in Preferências
  await a.evaluate(() => { location.hash = '#configuracoes'; }); await wait(800);
  ok('amiga: campo do projeto pessoal vem vazio', (await a.$eval('#pref-project', e => e.value)) === '');
  await a.fill('#pref-project', 'Ateliê'); await a.press('#pref-project', 'Tab'); await wait(1200);
  const aSeg2 = await a.$$eval('#area-seg button', b => b.filter(x => !x.hidden).map(x => x.textContent));
  ok('amiga: com nome, aparece o projeto dela', aSeg2.join('|') === 'Tudo|Ateliê|Trabalho|Pessoal', aSeg2.join('|'));
  // owner still has Vora, and clearing the name hides it
  await p.reload(); await wait(2500);
  const lSeg = await p.$$eval('#area-seg button', b => b.filter(x => !x.hidden).map(x => x.textContent));
  ok('dono continua com a Vora', lSeg.join('|') === 'Tudo|Vora|Trabalho|Pessoal', lSeg.join('|'));
  await p.evaluate(() => { location.hash = '#configuracoes'; }); await wait(800);
  ok('dono: Preferências mostra "Vora"', (await p.$eval('#pref-project', e => e.value)) === 'Vora');
  await p.fill('#pref-project', ''); await p.press('#pref-project', 'Tab'); await wait(1200);
  const lSeg2 = await p.$$eval('#area-seg button', b => b.filter(x => !x.hidden).map(x => x.textContent));
  ok('apagando o nome, a 3ª área some', lSeg2.join('|') === 'Tudo|Trabalho|Pessoal', lSeg2.join('|'));
});
