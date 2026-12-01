// Importar extrato: reads an OFX or CSV from the bank, shows a preview (nothing saved yet), then saves the chosen
// lines in one go. Fixed ids keep a second import of the same file from duplicating anything, and every import
// can be undone (its entries are marked as deleted; planned entries it marked as paid go back to planned).
import * as F from "../../../shared/fincore.js";
import { h, icon, brl, fmtDate, toast, confirmButton, plural } from "../ui.js";
import { live, activeAccounts, activeCards, categoriesOf } from "../domain.js";
import { errText } from "../store.js";
import { openTxnForm } from "./txnForm.js";

const KIND_LABEL = { despesa: "Despesa", receita: "Receita", rendimento: "Rendimento", transferencia: "Transferência",
  pagamento_fatura: "Pagamento de fatura", estorno: "Estorno / crédito", ignorar: "Não importar" };
const STATUS = { novo: ["Novo", "pos"], importado: ["Já importado", ""], existe: ["Já existe", "warn"], previsto: ["Previsto encontrado", "info"] };

const targetOf = key => key && key.startsWith("c:") ? { cardId: key.slice(2) } : key ? { accountId: key.slice(2) } : null;
const decode = buf => { try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return new TextDecoder("windows-1252").decode(buf); } };

function state(app) {
  if (!app.ui.imp) app.ui.imp = { step: "file", target: "", file: "", rows: [], parsed: null, csv: null, result: null, error: "" };
  const p = app.params();
  // Coming from an account or a card page picks it (once per visit: the select can still change it).
  const asked = p.conta ? "a:" + p.conta : p.cartao ? "c:" + p.cartao : "";
  if (asked && asked !== app.ui.imp.asked && app.ui.imp.step !== "preview") app.ui.imp.target = asked;
  app.ui.imp.asked = asked;
  return app.ui.imp;
}
function kindsFor(isCard, amount) {
  if (isCard) return amount < 0 ? ["despesa"] : ["estorno", "ignorar"];
  return amount < 0 ? ["despesa", "transferencia", "pagamento_fatura", "ignorar"] : ["receita", "rendimento", "transferencia", "ignorar"];
}

// Turns the file's lines into preview rows with a suggestion and a status each.
function buildRows(app, S, lines) {
  const st = app.store.state, target = targetOf(S.target), isCard = !!target.cardId;
  const targetId = target.cardId || target.accountId;
  const tName = isCard ? (st.cards.find(c => c.id === targetId) || {}).name : (st.accounts.find(a => a.id === targetId) || {}).name;
  const ctx = { targetType: isCard ? "cartao" : "conta", targetId, targetName: tName || "", ownNames: [app.googleName, app.userName].filter(Boolean),
    accounts: st.accounts, cards: st.cards, categories: st.categories, txns: live(st) };
  S.rows = lines.map(line => {
    const sug = F.suggestImport(line, ctx);
    const id = F.importId(targetId, line);
    const s = F.importStatus(line, { id, txns: st.txns, target, desc: sug.desc });
    const counterpart = sug.counterpartId || (sug.newAccount ? "new" : "");
    return { line, id, sug, status: s.status, matchId: s.matchId || null,
      include: (s.status === "novo" || s.status === "previsto") && sug.kind !== "ignorar",
      choice: { kind: sug.kind, categoryId: sug.categoryId || "", counterpartId: counterpart, desc: sug.desc } };
  });
  S.step = "preview";
}

async function readFile(app, S, file) {
  S.error = ""; S.file = file.name; S.result = null;
  try {
    const text = decode(await file.arrayBuffer());
    if (/<OFX>/i.test(text) || /OFXHEADER/i.test(text)) {
      const parsed = F.parseOFX(text);
      S.parsed = parsed;
      const st = app.store.state;
      if (parsed.card && !S.target.startsWith("c:")) { const c = activeCards(st); if (c.length === 1) S.target = "c:" + c[0].id; }
      if (!parsed.lines.length) throw new Error("O arquivo não tem lançamentos.");
      if (!S.target) { S.step = "file"; S.error = "Escolha a conta ou o cartão do extrato."; return; }
      buildRows(app, S, parsed.lines);
    } else {
      const rows = F.parseCSV(text);
      if (rows.length < 1) throw new Error("O arquivo está vazio.");
      const preset = F.detectCsvPreset(rows);
      S.csv = { rows, preset: preset ? preset.key : null, map: preset ? preset.map : { header: true, date: 0, desc: 1, amount: 2, outIsPositive: false } };
      S.parsed = { format: "csv", lines: [], balance: null };
      if (preset && preset.key === "nubank_cartao" && !S.target.startsWith("c:")) { const c = activeCards(app.store.state); if (c.length === 1) S.target = "c:" + c[0].id; }
      if (preset && S.target) { S.parsed.lines = F.csvLines(rows, S.csv.map); buildRows(app, S, S.parsed.lines); }
      else S.step = "map";
    }
  } catch (e) { S.error = e.message && !/JSON|undefined/.test(e.message) ? e.message : "Não foi possível ler o arquivo. Use o OFX ou CSV exportado pelo banco."; S.step = "file"; }
  app.render();
}

async function save(app, S) {
  const st = app.store.state, target = targetOf(S.target);
  const chosen = S.rows.filter(r => r.include && r.choice.kind !== "ignorar");
  const missing = chosen.filter(r => r.status !== "previsto" && ((r.choice.kind === "transferencia" && !r.choice.counterpartId) || (r.choice.kind === "pagamento_fatura" && !r.choice.counterpartId)));
  if (missing.length) { toast("Escolha a conta ou o cartão em " + missing.length + (missing.length === 1 ? " linha" : " linhas") + " marcada(s) em vermelho.", "err"); S.showMissing = true; app.render(); return; }
  if (!chosen.length) { toast("Nenhuma linha marcada para importar.", "err"); return; }
  const batch = "b" + Date.now();
  const meta = { format: S.parsed.format, batch, file: S.file, at: Date.now() };
  try {
    // Accounts suggested by the file (e.g. "RDB Nubank", "Mercado Pago") are created first, once each.
    const created = {};
    let accounts = [...st.accounts];
    for (const r of chosen.filter(r => r.choice.counterpartId === "new" && r.sug.newAccount)) {
      const key = r.sug.newAccount.name.toLowerCase();
      if (!created[key]) {
        const acc = { id: app.store.newId("finAccounts"), name: r.sug.newAccount.name, institution: "", type: r.sug.newAccount.type, opening: 0,
          openDate: r.line.date, color: r.sug.newAccount.type === "investimento" ? "#D8A64E" : "#173B5E", status: "ativa", order: st.accounts.length };
        await app.store.save("finAccounts", acc, "importar");
        created[key] = acc.id; accounts.push(acc);
      }
      r.choice.counterpartId = created[key];
    }
    const fresh = chosen.filter(r => r.status !== "previsto").map(r => ({ id: r.id, ...F.importTxn({ line: r.line, choice: r.choice, target, accounts, cards: st.cards, meta }) }));
    for (const t of fresh) { const err = F.validateTxn(t, { accounts, cards: st.cards }); if (err) throw new Error(err + " (" + t.desc + ")"); }
    if (fresh.length) await app.store.saveMany("finTxns", fresh, "importar");
    let matched = 0;
    for (const r of chosen.filter(r => r.status === "previsto")) {
      const t = st.txns.find(x => x.id === r.matchId);
      if (!t) continue;
      await app.store.patch("finTxns", t.id, { status: "efetivado", paidDate: r.line.date !== t.date ? r.line.date : null,
        importedFrom: { app: "extrato", ...meta, ref: r.line.ref || null, matched: true, before: t.importedFrom || null } }, "efetivar");
      matched++;
    }
    S.result = { batch, created: fresh.length, matched, accounts: Object.keys(created).length };
    S.step = "done";
    toast("Importado: " + (fresh.length + matched) + " lançamentos");
  } catch (e) { toast(e.message && /\(/.test(e.message) ? e.message : errText(e), "err"); }
  app.render();
}

// Every import that still has entries, newest first.
function batchesOf(st) {
  const by = {};
  for (const t of st.txns) {
    const f = t.importedFrom;
    if (!f || f.app !== "extrato" || !f.batch || t.deleted) continue;
    const b = by[f.batch] || (by[f.batch] = { batch: f.batch, file: f.file, at: f.at, format: f.format, created: [], matched: [] });
    (f.matched ? b.matched : b.created).push(t);
  }
  return Object.values(by).sort((a, b) => (b.at || 0) - (a.at || 0));
}
async function undo(app, b) {
  try {
    if (b.created.length) await app.store.removeMany("finTxns", b.created.map(t => t.id));
    for (const t of b.matched) await app.store.patch("finTxns", t.id, { status: "previsto", paidDate: null, importedFrom: t.importedFrom.before || null }, "editar");
    // Accounts the import created ("RDB Nubank", "Mercado Pago") go too, if nothing else uses them.
    const st = app.store.state, ids = new Set(b.created.map(t => t.id));
    const touched = new Set(b.created.flatMap(t => [t.fromId, t.toId]).filter(Boolean));
    const empty = st.accounts.filter(a => touched.has(a.id) && !a.deleted && !(Number(a.opening) || 0) && (a.createdAt || 0) >= (b.at || Infinity)
      && !st.txns.some(t => F.isLive(t) && !ids.has(t.id) && [t.accountId, t.fromId, t.toId].includes(a.id)));
    if (empty.length) await app.store.removeMany("finAccounts", empty.map(a => a.id));
    toast("Importação desfeita: " + b.created.length + " excluídos" + (b.matched.length ? ", " + b.matched.length + " voltaram a previsto" : ""));
    if (app.ui.imp && app.ui.imp.result && app.ui.imp.result.batch === b.batch) { app.ui.imp.result = null; app.ui.imp.step = "file"; app.ui.imp.rows = []; }
    return true;
  } catch (e) { toast(errText(e), "err"); return false; }
}

export function viewImport(app) {
  const S = state(app), st = app.store.state;
  const accs = activeAccounts(st).filter(a => F.accountGroup(a) === "ativo" && a.type !== "receber"), cards = activeCards(st);
  const targetSel = h("select", { class: "field", id: "imp-target", "aria-label": "Conta ou cartão do extrato",
    onchange: e => { S.target = e.target.value; if (S.parsed && S.parsed.lines.length) buildRows(app, S, S.parsed.lines); app.render(); } },
    h("option", { value: "", text: "Escolha…" }),
    accs.length ? h("optgroup", { label: "Contas" }, accs.map(a => h("option", { value: "a:" + a.id, text: a.name }))) : null,
    cards.length ? h("optgroup", { label: "Cartões" }, cards.map(c => h("option", { value: "c:" + c.id, text: c.name }))) : null);
  targetSel.value = S.target;
  const fileIn = h("input", { type: "file", id: "imp-file", accept: ".ofx,.csv,.txt,application/x-ofx,text/csv", class: "field",
    onchange: e => { const f = e.target.files && e.target.files[0]; if (f) readFile(app, S, f); e.target.value = ""; } });
  const top = h("section", { class: "card" },
    h("div", { class: "card-head" }, h("h2", { text: "1. Arquivo do banco" }), S.file ? h("span", { class: "sub", text: S.file }) : null),
    h("div", { class: "imp-pick" },
      h("label", { for: "imp-target" }, "Conta ou cartão", targetSel),
      h("label", { for: "imp-file" }, "Arquivo OFX ou CSV", fileIn)),
    S.error ? h("div", { class: "alert neg" }, icon("alert"), h("span", { text: S.error })) : null,
    h("p", { class: "hint", text: "No Nubank: conta → Extrato → Exportar (OFX ou CSV); cartão → Fatura → Exportar (CSV). Nada é gravado antes de você confirmar a prévia." }));

  const out = [top];
  if (S.step === "map" && S.csv) out.push(mapStep(app, S));
  if (S.step === "preview" && S.rows.length) out.push(...previewStep(app, S));
  if (S.step === "done" && S.result) out.push(doneStep(app, S));
  const batches = batchesOf(st);
  out.push(h("section", { class: "card" },
    h("div", { class: "card-head" }, h("h2", { text: "Importações feitas" }), h("span", { class: "sub", text: batches.length ? batches.length + "" : "" })),
    batches.length ? h("div", { class: "rows" }, batches.map(b => h("div", { class: "loan-row" },
      h("span", { class: "ico" }, icon("txns")),
      h("span", { class: "grow desc" }, h("b", { text: b.file || "Extrato" }),
        h("small", { text: (b.at ? new Date(b.at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) + " · " : "") + b.created.length + " importados" + (b.matched.length ? " · " + b.matched.length + " previstos marcados como pagos" : "") })),
      h("span", { class: "row-actions" }, confirmButton("Desfazer", "Confirmar: desfazer", () => undo(app, b), "btn small")))))
      : h("p", { class: "hint", text: "Nenhuma importação ainda. Cada importação pode ser desfeita aqui." })));
  return out;
}

function mapStep(app, S) {
  const rows = S.csv.rows, m = S.csv.map, cols = Math.max(...rows.slice(0, 5).map(r => r.length));
  const colSel = (key, label) => {
    const sel = h("select", { class: "field", id: "map-" + key, onchange: e => { m[key] = Number(e.target.value); app.render(); } },
      Array.from({ length: cols }, (_, i) => h("option", { value: i, text: "Coluna " + (i + 1) + (m.header && rows[0][i] ? ": " + rows[0][i] : "") })));
    sel.value = String(m[key]); return h("label", { for: "map-" + key }, label, sel);
  };
  const hdr = h("input", { type: "checkbox", id: "map-header", onchange: e => { m.header = e.target.checked; app.render(); } }); hdr.checked = !!m.header;
  const sign = h("select", { class: "field", id: "map-sign", onchange: e => { m.outIsPositive = e.target.value === "out"; app.render(); } },
    h("option", { value: "in", text: "Positivo = entrou dinheiro" }), h("option", { value: "out", text: "Positivo = gasto (fatura de cartão)" }));
  sign.value = m.outIsPositive ? "out" : "in";
  const sample = (m.header ? rows.slice(1) : rows).slice(0, 4);
  return h("section", { class: "card" },
    h("div", { class: "card-head" }, h("h2", { text: "2. Colunas do arquivo" }), h("span", { class: "sub", text: "formato não reconhecido: diga onde está cada informação" })),
    h("div", { class: "imp-map" }, colSel("date", "Data"), colSel("amount", "Valor"), colSel("desc", "Descrição"), h("label", { for: "map-sign" }, "Sinal do valor", sign)),
    h("label", { class: "check-label", for: "map-header" }, hdr, h("span", { text: "A primeira linha é o cabeçalho" })),
    h("div", { class: "table-wrap" }, h("table", { class: "t" }, h("tbody", {}, sample.map(r => h("tr", {}, r.map(c => h("td", { text: c }))))))),
    h("div", {}, h("button", { class: "btn primary", type: "button", id: "map-ok", text: "Ver prévia", onclick: () => {
      if (!S.target) { S.error = "Escolha a conta ou o cartão do extrato."; app.render(); return; }
      const lines = F.csvLines(rows, m);
      if (!lines.length) { toast("Nenhuma linha com data e valor válidos nessas colunas.", "err"); return; }
      S.parsed.lines = lines; buildRows(app, S, lines); app.render();
    } })));
}

// Changing the type of a line: the category or the other account starts over with what fits the new type.
function setKind(st, r, kind) {
  const was = r.choice.kind;
  r.choice.kind = kind;
  r.include = kind !== "ignorar" && r.status !== "importado";
  if (kind === r.sug.kind) { r.choice.counterpartId = r.sug.counterpartId || (r.sug.newAccount ? "new" : ""); r.choice.categoryId = r.sug.categoryId || ""; return; }
  const cards = activeCards(st);
  r.choice.counterpartId = kind === "pagamento_fatura" && cards.length === 1 ? cards[0].id : "";
  const family = k => k === "receita" || k === "rendimento" ? "receita" : k === "despesa" || k === "estorno" ? "despesa" : null;
  if (family(kind) && family(kind) !== family(was)) {
    const fallback = kind === "rendimento" ? "rendimentos" : family(kind) === "receita" ? "outras_receitas" : "outros";
    r.choice.categoryId = categoriesOf(st, family(kind)).some(c => c.id === fallback) ? fallback : "";
  }
}

function previewStep(app, S) {
  const st = app.store.state, target = targetOf(S.target), isCard = !!target.cardId;
  const others = activeAccounts(st).filter(a => a.id !== target.accountId && F.accountGroup(a) !== "fora");
  const cards = activeCards(st);
  const count = k => S.rows.filter(r => r.status === k).length;
  const sel = S.rows.filter(r => r.include && r.choice.kind !== "ignorar");
  const total = sel.reduce((a, r) => a + r.line.amount, 0);
  const rowEl = (r, i) => {
    const kinds = kindsFor(isCard, r.line.amount);
    const cb = h("input", { type: "checkbox", "aria-label": "Importar linha " + (i + 1), disabled: r.status === "importado",
      onchange: e => { r.include = e.target.checked; app.render(); } }); cb.checked = r.include;
    const descIn = h("input", { class: "field", value: r.choice.desc, "aria-label": "Descrição", onchange: e => { r.choice.desc = e.target.value.trim() || r.sug.desc; } });
    let second = null;
    if (r.status === "previsto") {
      const t = st.txns.find(x => x.id === r.matchId);
      second = h("span", { class: "hint", text: "Marca como pago: " + (t ? (t.desc || "previsto") + " (" + fmtDate(t.dueDate || t.date) + ")" : "previsto") });
    } else if (r.choice.kind === "despesa" || r.choice.kind === "estorno" || r.choice.kind === "receita" || r.choice.kind === "rendimento") {
      const kind = r.choice.kind === "receita" || r.choice.kind === "rendimento" ? "receita" : "despesa";
      second = h("select", { class: "field", "aria-label": "Categoria", onchange: e => { r.choice.categoryId = e.target.value; } },
        h("option", { value: "", text: "Sem categoria" }), categoriesOf(st, kind).map(c => h("option", { value: c.id, text: c.name })));
      second.value = r.choice.categoryId || "";
    } else if (r.choice.kind === "transferencia") {
      second = h("select", { class: "field" + (S.showMissing && !r.choice.counterpartId && r.include ? " missing" : ""), "aria-label": r.line.amount < 0 ? "Vai para" : "Veio de",
        onchange: e => { r.choice.counterpartId = e.target.value; app.render(); } },
        h("option", { value: "", text: (r.line.amount < 0 ? "Vai para…" : "Veio de…") }),
        others.map(a => h("option", { value: a.id, text: a.name })),
        r.sug.newAccount ? h("option", { value: "new", text: "Criar conta: " + r.sug.newAccount.name + (r.sug.newAccount.type === "investimento" ? " (investimento)" : "") }) : null);
      second.value = r.choice.counterpartId || "";
    } else if (r.choice.kind === "pagamento_fatura") {
      second = h("select", { class: "field" + (S.showMissing && !r.choice.counterpartId && r.include ? " missing" : ""), "aria-label": "Cartão", onchange: e => { r.choice.counterpartId = e.target.value; } },
        h("option", { value: "", text: "Qual cartão…" }), cards.map(c => h("option", { value: c.id, text: c.name })));
      second.value = r.choice.counterpartId || "";
    } else if (r.sug.why) second = h("span", { class: "hint", text: r.sug.why });
    const kindSel = h("select", { class: "field", "aria-label": "Tipo", disabled: r.status === "previsto",
      onchange: e => { setKind(st, r, e.target.value); app.render(); } },
      kinds.map(k => h("option", { value: k, text: k === "despesa" && isCard ? "Compra" : KIND_LABEL[k] })));
    kindSel.value = kinds.includes(r.choice.kind) ? r.choice.kind : kinds[0];
    const [stText, stCls] = STATUS[r.status];
    return h("tr", { class: "imp-row" + (r.include ? "" : " off") },
      h("td", { class: "c-check" }, cb),
      h("td", { class: "c-date num", text: fmtDate(r.line.date) }),
      h("td", { class: "c-desc" }, descIn, h("small", { class: "hint memo", title: r.line.memo, text: r.line.memo })),
      h("td", { class: "c-amt r num " + (r.line.amount > 0 ? "pos" : ""), text: (r.line.amount > 0 ? "+ " : "- ") + brl(Math.abs(r.line.amount)) }),
      h("td", { class: "c-kind" }, kindSel, second),
      h("td", { class: "c-st" }, h("span", { class: "chip " + stCls, text: stText })));
  };
  const bal = S.parsed.balance;
  return [
    h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", { text: "2. Prévia" }),
        h("span", { class: "sub", text: [plural(S.rows.length, "linha", "linhas"), plural(count("novo"), "nova", "novas"),
          count("importado") ? count("importado") + " já importada" + (count("importado") === 1 ? "" : "s") : "",
          count("existe") ? count("existe") + " já existia" + (count("existe") === 1 ? "" : "m") : "",
          count("previsto") ? plural(count("previsto"), "previsto encontrado", "previstos encontrados") : ""].filter(Boolean).join(" · ") })),
      h("p", { class: "hint", text: "Confira o tipo e a categoria de cada linha. Linhas já importadas ficam de fora; as que já existiam vêm desmarcadas (marque se forem mesmo outro lançamento)." + (bal ? " Saldo final no extrato: " + brl(bal.amount) + " em " + fmtDate(bal.date) + "." : "") }),
      h("div", { class: "table-wrap imp-wrap" }, h("table", { class: "t imp-table" },
        h("thead", {}, h("tr", {}, ["", "Data", "Descrição", "Valor", "Tipo e categoria (ou conta)", "Situação"].map((l, i) => h("th", { class: i === 3 ? "r" : null, text: l })))),
        h("tbody", {}, S.rows.map(rowEl))))),
    h("div", { class: "imp-bar" },
      h("span", { text: plural(sel.length, "lançamento marcado", "lançamentos marcados") + " · no saldo: " + (total >= 0 ? "+ " : "- ") + brl(Math.abs(total)) }),
      h("button", { class: "btn", type: "button", text: "Cancelar", onclick: () => { S.step = "file"; S.rows = []; S.file = ""; app.render(); } }),
      h("button", { class: "btn primary", type: "button", id: "imp-save", text: "Importar " + sel.length + (sel.length === 1 ? " lançamento" : " lançamentos"), disabled: !sel.length,
        onclick: async e => { e.currentTarget.disabled = true; e.currentTarget.textContent = "Importando…"; await save(app, S); } }))
  ];
}

function doneStep(app, S) {
  const st = app.store.state, target = targetOf(S.target), r = S.result, bal = S.parsed && S.parsed.balance;
  let check = null;
  if (bal && target.accountId) {
    const acc = st.accounts.find(a => a.id === target.accountId);
    const ours = acc ? F.accountBalance(acc, live(st), bal.date) : 0;
    const diff = bal.amount - ours;
    check = diff === 0
      ? h("div", { class: "alert info", id: "imp-balance" }, icon("check"), h("span", { text: "O saldo confere com o extrato: " + brl(bal.amount) + " em " + fmtDate(bal.date) + "." }))
      : h("div", { class: "alert warn", id: "imp-balance" }, icon("alert"), h("div", {},
          h("span", { text: "Saldo no extrato em " + fmtDate(bal.date) + ": " + brl(bal.amount) + ". No app: " + brl(ours) + " (diferença de " + brl(Math.abs(diff)) + "). Pode faltar o saldo inicial da conta ou algum lançamento de antes do período do arquivo." }),
          h("div", { style: { marginTop: "8px" } }, h("button", { class: "btn small", type: "button", text: "Ajustar saldo", onclick: () => openTxnForm(app, null, { kind: "ajuste", accountId: target.accountId }) }))));
  }
  const b = batchesOf(st).find(x => x.batch === r.batch);
  return h("section", { class: "card", id: "imp-done" },
    h("div", { class: "card-head" }, h("h2", { text: "Pronto" })),
    h("p", { text: r.created + (r.created === 1 ? " lançamento importado" : " lançamentos importados") + (r.matched ? ", " + r.matched + " previstos marcados como pagos" : "") + (r.accounts ? ", " + r.accounts + (r.accounts === 1 ? " conta criada" : " contas criadas") : "") + "." }),
    check,
    h("div", { class: "toolbar" },
      target.accountId ? h("a", { class: "btn primary", href: "#/contas/" + target.accountId, text: "Ver extrato da conta" }) : h("a", { class: "btn primary", href: "#/cartoes/" + target.cardId, text: "Ver o cartão" }),
      h("button", { class: "btn", type: "button", text: "Importar outro arquivo", onclick: () => { S.step = "file"; S.rows = []; S.file = ""; S.result = null; app.render(); } }),
      b ? confirmButton("Desfazer esta importação", "Confirmar: desfazer", () => undo(app, b), "btn") : null));
}
