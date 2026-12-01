// Balancete de verificação: every account, card, income and expense line with opening balance, debits, credits
// and closing balance, calculated from the transactions already saved (nothing is written).
import * as F from "../../../shared/fincore.js";
import { h, icon, brl, monthLabel, fmtDate, today, toast } from "../ui.js";
import { live, netWorthAt, kindLabel, whereLabel, categoryName } from "../domain.js";
import { openTxnForm } from "./txnForm.js";
import { LIBS, loadScript } from "./reports.js";

// 1.234,56 with D or C (debit-positive balances); zero shows 0,00.
const num = c => (Math.abs(c) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nat = c => c > 0 ? " D" : c < 0 ? " C" : "";
const bal = c => num(c) + nat(c);
const amt = c => c ? num(c) : "";
const BASIS = { competencia: "Competência", caixa: "Caixa" };
const MODE = { analitico: "Analítico", sintetico: "Sintético" };

function period(app, ui) {
  const mk = app.ui.month, y = mk.slice(0, 4);
  if (ui.preset === "tri") { const q = Math.floor((Number(mk.slice(5)) - 1) / 3); const a = y + "-" + String(q * 3 + 1).padStart(2, "0"); return [a + "-01", F.dayIn(F.addMonths(a, 2), 31)]; }
  if (ui.preset === "ano") return [y + "-01-01", y + "-12-31"];
  if (ui.preset === "per" && ui.from && ui.to && ui.from <= ui.to) return [ui.from, ui.to];
  return [mk + "-01", F.dayIn(mk, 31)];
}
const isWholeMonths = (from, to) => from.slice(8) === "01" && to === F.dayIn(to.slice(0, 7), 31);
export function fileStamp(from, to) {
  if (isWholeMonths(from, to)) return from.slice(0, 7) === to.slice(0, 7) ? from.slice(0, 7) : from.slice(0, 7) + "_a_" + to.slice(0, 7);
  return from + "_a_" + to;
}
const periodText = (from, to) => fmtDate(from) + " a " + fmtDate(to);

function compute(app, ui) {
  const st = app.store.state;
  const [from, to] = period(app, ui);
  const tb = F.trialBalance({ accounts: st.accounts, cards: st.cards, categories: st.categories, txns: st.txns, from, to, basis: ui.basis, includePlanned: ui.planned });
  return { st, from, to, tb };
}
// What is shown (and printed): synthetic = groups only; hidden = lines with nothing before or in the period.
function visibleLines(tb, ui) {
  const empty = l => !l.prev && !l.debit && !l.credit && !l.cur;
  const out = [];
  const lines = tb.lines;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (ui.mode === "sintetico" && l.type !== "group") continue;
    if (ui.hide && l.type === "leaf" && empty(l)) continue;
    if (ui.hide && l.type === "sub") {
      let j = i + 1, any = false;
      while (j < lines.length && lines[j].type === "leaf" && lines[j].level === 3) { if (!empty(lines[j])) any = true; j++; }
      if (!any) continue;
    }
    out.push(l);
  }
  return out;
}

// Checks that the trial balance is right: debits = credits, every account equals the Contas screen,
// equity equals the overview. Returns lines of text with a level.
function checks(st, tb, ui) {
  const out = [];
  const diff = tb.totals.debit - tb.totals.credit;
  if (!diff && tb.balanced) out.push({ ok: true, text: "Débitos = Créditos (" + brl(tb.totals.debit) + ")" });
  else out.push({ ok: false, text: "Débitos e créditos não fecham: diferença de " + brl(Math.abs(diff)) + (tb.problems.length ? ". Lançamentos sem conta ou cartão definidos:" : "."), problems: tb.problems });
  if (!ui.planned) {
    const b = F.balances(st.accounts, live(st), tb.to);
    const wrong = tb.lines.filter(l => l.type === "leaf" && l.key.startsWith("acc:") && b[l.key.slice(4)] !== undefined && b[l.key.slice(4)] !== l.cur);
    out.push(wrong.length ? { ok: false, text: "Saldo diferente da tela Contas: " + wrong.map(l => l.name).join(", ") }
      : { ok: true, text: "Saldos das contas iguais à tela Contas em " + fmtDate(tb.to) });
    const real = tb.lines.filter(l => l.type === "leaf" && (l.key.startsWith("acc:") || l.key.startsWith("card:"))).reduce((a, l) => a + l.cur, 0);
    const nw = netWorthAt(st, tb.to).net;
    const pend = tb.lines.filter(l => l.type === "leaf" && l.key.startsWith("pend:")).reduce((a, l) => a + l.cur, 0);
    if (real === nw) out.push({ ok: true, text: "Patrimônio das contas e cartões igual ao da Visão geral (" + brl(nw) + ")" + (pend ? "; o patrimônio do balancete inclui " + brl(-pend) + " de pendentes (reconhecido, ainda não pago ou recebido)" : "") });
    else {
      const credit = st.cards.filter(c => !c.deleted).reduce((a, c) => a + Math.max(0, -F.cardDebt(c, live(st), tb.to)), 0);
      out.push({ ok: credit === real - nw, text: "Patrimônio diferente da Visão geral (" + brl(real) + " aqui, " + brl(nw) + " lá)" + (credit ? ": a Visão geral não conta " + brl(credit) + " de crédito em cartão (fatura paga a mais)" : "") });
    }
  } else out.push({ ok: true, text: "Com previstos incluídos, os saldos não são comparados com a tela Contas (lá só entra o que foi pago ou recebido)." });
  return out;
}

export function viewLedger(app) {
  const ui = app.ui.tb || (app.ui.tb = { preset: "mes", from: "", to: "", basis: "competencia", planned: false, mode: "analitico", hide: true, razao: false });
  const { st, from, to, tb } = compute(app, ui);
  const set = (k, v) => { ui[k] = v; app.render(); };
  const seg = (opts, cur, k, label) => h("div", { class: "seg", role: "group", "aria-label": label },
    Object.entries(opts).map(([v, l]) => h("button", { type: "button", "aria-pressed": cur === v ? "true" : "false", text: l, onclick: () => set(k, v) })));
  const check = (k, label) => { const cb = h("input", { type: "checkbox", id: "tb-" + k, onchange: e => set(k, e.target.checked) }); cb.checked = !!ui[k]; return h("label", { class: "check-label tb-check", for: "tb-" + k }, cb, h("span", { text: label })); };
  const dateIn = (k, v) => { const el = h("input", { type: "date", class: "field", id: "tb-" + k, "aria-label": k === "from" ? "De" : "Até", onchange: e => set(k, e.target.value) }); el.value = v; return el; };

  const controls = h("div", { class: "tb-controls" },
    h("div", { class: "toolbar" },
      seg({ mes: "Mês", tri: "Trimestre", ano: "Ano", per: "Personalizado" }, ui.preset, "preset", "Período"),
      ui.preset === "per" ? [dateIn("from", ui.from || from), h("span", { class: "hint", text: "a" }), dateIn("to", ui.to || to)] : app.monthNav(),
      h("span", { class: "hint", text: periodText(from, to) })),
    h("div", { class: "toolbar" },
      seg(BASIS, ui.basis, "basis", "Regime"),
      seg(MODE, ui.mode, "mode", "Modo"),
      check("planned", "Incluir previstos"),
      check("hide", "Ocultar linhas sem movimento"),
      h("span", { class: "spacer" }),
      check("razao", "Incluir razão no PDF"),
      h("button", { class: "btn", type: "button", text: "Excel", onclick: () => exportXlsx(app, ui).catch(() => toast("Não foi possível gerar o Excel. Verifique a internet.", "err")) }),
      h("button", { class: "btn primary", type: "button", id: "tb-pdf", text: "Emitir PDF", onclick: () => exportPdf(app, ui).catch(e => { console.error(e); toast("Não foi possível gerar o PDF. Verifique a internet.", "err"); }) })));

  const rows = visibleLines(tb, ui);
  const table = h("div", { class: "table-wrap tb-wrap" }, h("table", { class: "t tb-table" },
    h("thead", {}, h("tr", {}, ["Código", "Conta", "Saldo anterior", "Débito", "Crédito", "Saldo atual"].map((l, i) =>
      h("th", { class: (i === 0 ? "code" : i === 1 ? "name" : "r"), scope: "col", text: l })))),
    h("tbody", {}, rows.map(l => h("tr", { class: "tb-" + l.type + (l.type === "leaf" ? " click" : ""), onclick: l.type === "leaf" ? () => openLedger(app, ui, l) : null,
      title: l.type === "leaf" ? "Abrir o razão" : null },
      h("td", { class: "code", text: l.code }),
      h("td", { class: "name", style: { paddingLeft: (8 + (l.level - 1) * 14) + "px" } }, h("span", { class: "code-inline", text: l.code + " " }), l.name),
      h("td", { class: "r num", text: bal(l.prev) }), h("td", { class: "r num", text: amt(l.debit) }), h("td", { class: "r num", text: amt(l.credit) }), h("td", { class: "r num", text: bal(l.cur) })))),
    h("tfoot", {}, h("tr", { class: "tb-total" }, h("td", { class: "code" }), h("td", { class: "name", text: "Totais" }), h("td"),
      h("td", { class: "r num", text: num(tb.totals.debit) }), h("td", { class: "r num", text: num(tb.totals.credit) }), h("td")))));

  const ck = checks(st, tb, ui);
  const summary = h("div", { class: "kpis" },
    h("div", { class: "kpi" }, h("span", { class: "k" }, icon("shield"), "Patrimônio líquido anterior"), h("span", { class: "v", text: brl(tb.equityStart) }), h("span", { class: "d", text: "no início de " + fmtDate(from) })),
    h("div", { class: "kpi" }, h("span", { class: "k" }, icon("chart"), "Resultado do período"), h("span", { class: "v " + (tb.result < 0 ? "neg" : ""), text: brl(tb.result) }), h("span", { class: "d", text: "receitas - despesas" })),
    h("div", { class: "kpi hero" }, h("span", { class: "k" }, icon("shield"), "Patrimônio líquido final"), h("span", { class: "v", text: brl(tb.equityEnd) }), h("span", { class: "d", text: "em " + fmtDate(to) })));
  const checkBox = h("section", { class: "card" },
    h("div", { class: "card-head" }, h("h2", { text: "Conferência" })),
    h("div", { style: { display: "grid", gap: "8px" } }, ck.map(c => h("div", { class: "alert " + (c.ok ? "info" : "neg") }, icon(c.ok ? "check" : "alert"),
      h("div", {}, h("span", { text: c.text }), c.problems && c.problems.length ? h("ul", { class: "tb-problems" }, c.problems.map(t => h("li", {},
        h("button", { class: "link", type: "button", text: fmtDate(t.date) + " · " + (t.desc || kindLabel(t)) + " · " + brl(t.amount || Math.abs(t.delta || 0)), onclick: () => openTxnForm(app, t) })))) : null)))));

  return [
    controls,
    h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", { text: "Balancete de verificação" }),
        h("span", { class: "sub", text: BASIS[ui.basis] + " · " + MODE[ui.mode] + (ui.planned ? " · com previstos" : " · só o que foi pago ou recebido") })),
      table,
      h("p", { class: "hint", text: "D = saldo devedor, C = saldo credor. Contas e cartões mudam na data em que o dinheiro se moveu; receitas e despesas seguem o regime escolhido. Toque numa linha para ver o razão." })),
    summary,
    checkBox
  ];
}

// The ledger of one line, in a window.
function openLedger(app, ui, line) {
  const { st, from, to, tb } = compute(app, ui);
  const lg = F.ledgerOf(tb, line.key);
  const close = () => scrim.remove();
  const hist = t => (t.desc || kindLabel(t)) + " · " + (t.kind === "transferencia" || t.kind === "pagamento_fatura" ? whereLabel(st, t) : t.categoryId ? categoryName(st, t.categoryId) : kindLabel(t));
  const modal = h("div", { class: "modal tb-ledger", role: "dialog", "aria-modal": "true", "aria-label": "Razão " + line.name },
    h("h2", { text: "Razão: " + line.code + " " + line.name }),
    h("p", { class: "hint", text: periodText(from, to) + " · " + BASIS[ui.basis] }),
    h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, ["Data", "Histórico", "Débito", "Crédito", "Saldo"].map((l, i) => h("th", { class: i > 1 ? "r" : null, text: l })))),
      h("tbody", {},
        h("tr", { class: "tb-sub" }, h("td", { text: fmtDate(from) }), h("td", { text: "Saldo anterior" }), h("td"), h("td"), h("td", { class: "r num", text: bal(lg.prev) })),
        lg.rows.map(r => h("tr", { class: "click", onclick: () => { close(); openTxnForm(app, r.txn); } },
          h("td", { class: "num", text: fmtDate(r.date) }), h("td", { text: hist(r.txn) }),
          h("td", { class: "r num", text: amt(r.debit) }), h("td", { class: "r num", text: amt(r.credit) }), h("td", { class: "r num", text: bal(r.balance) }))),
        h("tr", { class: "tb-total" }, h("td"), h("td", { text: "Saldo atual" }), h("td"), h("td"), h("td", { class: "r num", text: bal(lg.cur) }))))),
    lg.rows.length ? null : h("p", { class: "hint", text: "Nenhuma movimentação no período." }),
    h("div", { class: "modal-actions" }, h("span"), h("div", { class: "right" }, h("button", { class: "btn primary", type: "button", text: "Fechar", onclick: close }))));
  const scrim = h("div", { class: "scrim", onclick: e => { if (e.target === scrim) close(); } }, modal);
  document.body.append(scrim);
}

/* ---------- PDF (jsPDF + autotable, the same files the Relatórios screen uses) ---------- */
export async function exportPdf(app, ui) {
  await loadScript(LIBS.jspdf); await loadScript(LIBS.autotable);
  const { st, from, to, tb } = compute(app, ui);
  const lines = visibleLines(tb, ui);
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 12, TOP = 30, BOTTOM = 16;
  const who = app.userName || "";
  const head = [["Código", "Conta", "Saldo anterior", "Débito", "Crédito", "Saldo atual"]];
  const right = { halign: "right" };
  const cols = { 0: { cellWidth: 18 }, 1: { cellWidth: "auto" }, 2: { ...right, cellWidth: 30 }, 3: { ...right, cellWidth: 26 }, 4: { ...right, cellWidth: 26 }, 5: { ...right, cellWidth: 30 } };
  const base = { margin: { left: M, right: M, top: TOP, bottom: BOTTOM }, theme: "grid", showHead: "everyPage", rowPageBreak: "avoid",
    styles: { font: "helvetica", fontSize: 8, cellPadding: 1.4, lineColor: [215, 220, 226], lineWidth: 0.15, textColor: [20, 30, 40] },
    headStyles: { fillColor: [11, 37, 64], textColor: 255, fontStyle: "bold", fontSize: 8.5 }, columnStyles: cols };
  const rowOf = l => [l.code, "  ".repeat(l.level - 1) + l.name, bal(l.prev), amt(l.debit), amt(l.credit), bal(l.cur)];
  const styleRows = rows => data => {
    if (data.section !== "body") return;
    const l = rows[data.row.index];
    if (l && l.type === "group") { data.cell.styles.fontStyle = "bold"; data.cell.styles.fillColor = [228, 232, 237]; }
    else if (l && l.type === "sub") { data.cell.styles.fontStyle = "bold"; data.cell.styles.fillColor = [242, 244, 246]; }
  };
  // The column header is drawn by hand at the top of every page (and only there). Each top group is drawn
  // on its own so that a group never starts with a single line at the foot of a page: it moves to the next one.
  const HH = 6, widths = [18, W - 2 * M - 130, 30, 26, 26, 30];
  const drawHead = top => {
    doc.setFillColor(11, 37, 64); doc.rect(M, top, W - 2 * M, HH, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.setTextColor(255);
    let x = M;
    head[0].forEach((label, i) => { const w = widths[i]; i >= 2 ? doc.text(label, x + w - 1.4, top + 4.1, { align: "right" }) : doc.text(label, x + 1.4, top + 4.1); x += w; });
    doc.setTextColor(20, 30, 40);
  };
  const rowH = 5.2;
  const chunks = [];
  for (const l of lines) { if (l.type === "group" || !chunks.length) chunks.push([]); chunks[chunks.length - 1].push(l); }
  drawHead(TOP);
  let y = TOP + HH;
  for (const rows of chunks) {
    if (y + rowH * 2 > H - BOTTOM) { doc.addPage(); drawHead(TOP); y = TOP + HH; }
    doc.autoTable({ ...base, startY: y, showHead: "never", margin: { ...base.margin, top: TOP + HH }, body: rows.map(rowOf), didParseCell: styleRows(rows),
      // a group that continues on a new page gets the header there too
      didDrawPage: data => { if (data.pageNumber > 1) drawHead(TOP); } });
    y = doc.lastAutoTable.finalY;
  }
  // totals, summary and the check line
  if (y + rowH > H - BOTTOM) { doc.addPage(); drawHead(TOP); y = TOP + HH; }
  doc.autoTable({ ...base, startY: y, showHead: "never", margin: { ...base.margin, top: TOP + HH }, body: [["", "Totais", "", num(tb.totals.debit), num(tb.totals.credit), ""]],
    bodyStyles: { fontStyle: "bold", fillColor: [228, 232, 237] } });
  y = doc.lastAutoTable.finalY + 4;
  if (y + 30 > H - BOTTOM) { doc.addPage(); y = TOP; }
  doc.autoTable({ startY: y, margin: { left: W - M - 96, right: M, top: TOP, bottom: BOTTOM }, theme: "grid", tableWidth: 96, showHead: "never",
    styles: { font: "helvetica", fontSize: 8.5, cellPadding: 1.6, lineColor: [215, 220, 226], lineWidth: 0.15, textColor: [20, 30, 40] },
    columnStyles: { 0: { fontStyle: "bold" }, 1: { halign: "right" } },
    body: [["Patrimônio líquido anterior", brl(tb.equityStart)], ["Resultado do período (receitas - despesas)", brl(tb.result)], ["Patrimônio líquido final", brl(tb.equityEnd)]]
      .map(r => r.map(x => String(x).replace(/ /g, " ").replace(/−/g, "-"))) });
  y = doc.lastAutoTable.finalY + 6;
  const diff = tb.totals.debit - tb.totals.credit;
  doc.setFont("helvetica", "bold"); doc.setFontSize(9);
  if (!diff && tb.balanced) { doc.setTextColor(30, 110, 60); doc.text("Conferência: Débitos = Créditos (" + num(tb.totals.debit) + ")", M, y); }
  else {
    doc.setTextColor(190, 30, 30);
    doc.text("ATENÇÃO: Débitos e créditos não fecham. Diferença de " + num(Math.abs(diff)) + ".", M, y);
    let yy = y + 5; doc.setFont("helvetica", "normal"); doc.setFontSize(8);
    for (const t of tb.problems.slice(0, 20)) { doc.text("- " + fmtDate(t.date) + " " + (t.desc || kindLabel(t)) + ": " + num(t.amount || 0) + " sem conta ou cartão", M, yy); yy += 4; }
  }
  doc.setTextColor(20, 30, 40);
  // Optional ledgers: one page per line with movement
  if (ui.razao) {
    for (const l of tb.lines.filter(x => x.type === "leaf" && (x.debit || x.credit))) {
      doc.addPage();
      const lg = F.ledgerOf(tb, l.key);
      doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.text("Razão: " + l.code + " " + l.name, M, TOP);
      doc.autoTable({ ...base, startY: TOP + 3, head: [["Data", "Histórico", "Débito", "Crédito", "Saldo"]],
        columnStyles: { 0: { cellWidth: 20 }, 1: { cellWidth: "auto" }, 2: { ...right, cellWidth: 26 }, 3: { ...right, cellWidth: 26 }, 4: { ...right, cellWidth: 30 } },
        body: [[fmtDate(from), "Saldo anterior", "", "", bal(lg.prev)],
          ...lg.rows.map(r => [fmtDate(r.date), (r.txn.desc || kindLabel(r.txn)) + " - " + (r.txn.categoryId ? categoryName(st, r.txn.categoryId) : kindLabel(r.txn)), amt(r.debit), amt(r.credit), bal(r.balance)]),
          ["", "Saldo atual", num(lg.rows.reduce((a, r) => a + r.debit, 0)), num(lg.rows.reduce((a, r) => a + r.credit, 0)), bal(lg.cur)]] });
    }
  }
  // Header and footer on every page
  const n = doc.getNumberOfPages(), now = new Date();
  const stampText = "Emitido pelo Meu Financeiro em " + now.toLocaleDateString("pt-BR") + " às " + now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(11, 37, 64);
    doc.text("BALANCETE DE VERIFICAÇÃO", M, 12);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(60, 70, 80);
    doc.text([who, "Período: " + periodText(from, to) + "   Regime: " + BASIS[ui.basis] + "   Modo: " + MODE[ui.mode] + (ui.planned ? "   (inclui previstos)" : "")].filter(Boolean), M, 17);
    doc.setDrawColor(216, 166, 78); doc.setLineWidth(0.4); doc.line(M, 25, W - M, 25);
    doc.setFontSize(7.5); doc.setTextColor(110);
    doc.text(stampText, M, H - 8);
    doc.text("Página " + i + " de " + n, W - M, H - 8, { align: "right" });
  }
  doc.save("balancete_" + fileStamp(from, to) + ".pdf");
  return doc;
}

/* ---------- Excel ---------- */
async function exportXlsx(app, ui) {
  await loadScript(LIBS.xlsx);
  const X = window.XLSX;
  const { from, to, tb } = compute(app, ui);
  const lines = visibleLines(tb, ui);
  const rows = [["BALANCETE DE VERIFICAÇÃO"], [(app.userName || "") + " · Período: " + periodText(from, to) + " · Regime: " + BASIS[ui.basis] + " · Modo: " + MODE[ui.mode]], [],
    ["Código", "Conta", "Saldo anterior", "Débito", "Crédito", "Saldo atual"],
    ...lines.map(l => [l.code, "  ".repeat(l.level - 1) + l.name, bal(l.prev), l.debit / 100, l.credit / 100, bal(l.cur)]),
    ["", "Totais", "", tb.totals.debit / 100, tb.totals.credit / 100, ""], [],
    ["", "Patrimônio líquido anterior", tb.equityStart / 100], ["", "Resultado do período (receitas - despesas)", tb.result / 100], ["", "Patrimônio líquido final", tb.equityEnd / 100],
    ["", tb.totals.debit === tb.totals.credit ? "Débitos = Créditos" : "Débitos e créditos não fecham: diferença " + num(Math.abs(tb.totals.debit - tb.totals.credit))]];
  const ws = X.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{ wch: 10 }, { wch: 40 }, { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 18 }];
  for (const [r, c] of rows.flatMap((row, ri) => row.map((v, ci) => typeof v === "number" ? [ri, ci] : null)).filter(Boolean)) {
    const cell = ws[X.utils.encode_cell({ r, c })]; if (cell) cell.z = "#,##0.00";
  }
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, "Balancete");
  X.writeFile(wb, "balancete_" + fileStamp(from, to) + ".xlsx");
}
