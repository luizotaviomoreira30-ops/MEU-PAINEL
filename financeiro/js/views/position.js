// Relatório completo: everything you have and owe today (accounts, investments, money lent, loans,
// cards, what falls due in the next 30 days), on screen and as PDF or Excel with the period results.
import * as F from "../../../shared/fincore.js";
import { h, icon, brl, fmtDate, plural, emptyState } from "../ui.js";
import { live, categoryName, accountById } from "../domain.js";
import { pdfReport, periodTables, periodLabel, xlsxBook, periodSheets, stamp, RIGHT } from "./reports.js";

export const positionOf = (st, today) => F.financialPosition({ accounts: st.accounts, cards: st.cards, txns: live(st), today });

// What a bill or receipt in the next days is, in words.
function upcomingLabel(st, x) {
  if (x.invoice) return "Fatura " + x.card.name;
  const t = x.txn;
  if (t.kind === "transferencia") {
    const other = accountById(st, x.type === "pagar" ? t.toId : t.fromId);
    const desc = t.desc || (x.type === "pagar" ? "Parcela" : "Devolução");
    return desc + (other && !desc.toLowerCase().includes(other.name.toLowerCase()) ? " · " + other.name : "");
  }
  return t.desc || categoryName(st, t.categoryId);
}
const planText = r => r.plannedCount ? plural(r.plannedCount, "parcela prevista", "parcelas previstas") + " · " + brl(r.plannedTotal) : "sem parcelas previstas";
const invoiceText = c => c.next ? brl(c.next.open) + " · vence " + fmtDate(c.next.due) + " (" + F.INVOICE_STATUS[c.next.status].toLowerCase() + ")" : "nada a pagar";

/* ---------------- on screen ---------------- */
export function positionView(app, pos) {
  const st = app.store.state, T = pos.totals, w = pos.worth;
  const kpi = (label, ic, value, detail, cls = "") => h("div", { class: "kpi " + cls },
    h("span", { class: "k" }, icon(ic), label), h("span", { class: "v", text: value }), detail ? h("span", { class: "d", text: detail }) : null);
  const nothing = !pos.cash.length && !pos.investments.length && !pos.cards.length && !pos.debts.length && !pos.receivables.length;
  if (nothing) return [h("section", { class: "card" }, emptyState("Cadastre suas contas e cartões para ver o relatório completo.", "+ Nova conta", () => app.go("#/contas?nova=corrente")))];

  const table = (cols, rows, foot) => h("div", { class: "table-wrap" }, h("table", { class: "t" },
    h("thead", {}, h("tr", {}, cols.map(([l, r]) => h("th", { class: r ? "r" : null, scope: "col", text: l })))),
    h("tbody", {}, rows.map(cells => h("tr", {}, cells.map((c, i) => h("td", { class: cols[i][1] ? "r amt" : null }, c))))),
    foot ? h("tfoot", {}, h("tr", {}, foot.map((c, i) => h("td", { class: cols[i][1] ? "r amt" : null }, h("strong", { text: c }))))) : null));
  const section = (title, sub, body, cls = "") => h("section", { class: "card " + cls }, h("div", { class: "card-head" }, h("h2", { text: title }), sub ? h("span", { class: "sub", text: sub }) : null), body);
  const sub2 = (a, b) => h("span", {}, a, b ? h("span", { class: "muted", text: " · " + b }) : null);

  return [
    h("div", { class: "kpis" },
      kpi("Patrimônio líquido", "shield", brl(w.net), "Tem " + brl(w.assets) + " · deve " + brl(w.liabilities), "hero"),
      kpi("Saldo em contas", "bank", brl(T.cash), plural(pos.cash.length, "conta", "contas")),
      kpi("Investido", "invest", brl(T.invested), plural(pos.investments.length, "investimento", "investimentos")),
      kpi("A receber (emprestei)", "up", brl(T.receivable), plural(pos.receivables.length, "pessoa", "pessoas")),
      kpi("Empréstimos e financiamentos", "down", brl(T.debts), plural(pos.debts.length, "dívida", "dívidas")),
      kpi("Cartões de crédito", "card", brl(T.cards), "limite livre " + brl(T.cardLimit - T.cards))),
    h("div", { class: "grid2 pos-grid" },
      pos.cash.length ? section("Contas e saldos", "hoje", table([["Conta"], ["Saldo", 1]],
        pos.cash.map(a => [sub2(a.name, a.typeLabel + (a.status === "encerrada" ? " · encerrada" : "")), h("span", { class: a.balance < 0 ? "neg" : null, text: brl(a.balance) })]),
        ["Total", brl(T.cash)])) : null,
      pos.investments.length ? section("Investimentos", "hoje", table([["Investimento"], ["Saldo", 1]],
        pos.investments.map(a => [sub2(a.name, a.institution), brl(a.balance)]), ["Total", brl(T.invested)])) : null,
      pos.cards.length ? section("Cartões de crédito", "dívida inclui parcelas futuras", table([["Cartão"], ["Deve", 1]],
        pos.cards.map(c => [h("span", {}, c.name, h("span", { class: "muted block", text: "Próxima fatura: " + invoiceText(c) }),
          h("span", { class: "muted block", text: "Limite " + brl(c.limit) + " · livre " + brl(c.available) + (c.overdue ? " · vencido " + brl(c.overdue) : "") })), brl(c.debt)]),
        ["Total", brl(T.cards)])) : null,
      pos.debts.length ? section("Empréstimos e financiamentos", "o que você deve", table([["Dívida"], ["Saldo devedor", 1]],
        pos.debts.map(d => [h("span", {}, d.name, h("span", { class: "muted block", text: planText(d) + (d.nextDue ? " · próxima " + fmtDate(d.nextDue) : "") + " (estimativa)" })), brl(d.owed)]),
        ["Total", brl(T.debts)])) : null,
      pos.receivables.length ? section("Valores a receber", "dinheiro que você emprestou", table([["Pessoa"], ["Deve a você", 1]],
        pos.receivables.map(r => [h("span", {}, r.name, h("span", { class: "muted block", text: planText(r).replace("parcela prevista", "devolução prevista").replace("parcelas previstas", "devoluções previstas") + (r.nextDue ? " · próxima " + fmtDate(r.nextDue) : "") })), brl(r.owed)]),
        ["Total", brl(T.receivable)])) : null,
      section("Vence nos próximos " + pos.days + " dias", "previsto · estimativa", pos.upcoming.length ? table([["Data"], ["O quê"], ["Valor", 1]],
        pos.upcoming.map(x => [h("span", { class: x.overdue ? "neg" : null, text: fmtDate(x.due) + (x.overdue ? " · vencido" : "") }), upcomingLabel(st, x),
          h("span", { class: x.type === "receber" ? "pos" : null, text: (x.type === "receber" ? "+ " : "- ") + brl(x.amount) })]))
        : h("p", { class: "hint", text: "Nada previsto para pagar ou receber nesse prazo." }),
        "pos-wide"),
      pos.upcoming.length ? h("p", { class: "hint pos-wide", text: "A pagar " + brl(T.pay) + " · a receber " + brl(T.receive) + (T.payLate ? " · já vencido " + brl(T.payLate) : "") + ". Valores previstos são estimativa." }) : null)
  ];
}

/* ---------------- PDF ---------------- */
export async function exportFullPdf(st, pos, p, from, to) {
  const asOf = fmtDate(pos.asOf), T = pos.totals, w = pos.worth;
  const { table, finish } = await pdfReport("Relatório completo", "Posição em " + asOf + "  ·  resultados de " + periodLabel(from, to).toLowerCase(), "relatório completo de " + asOf);
  table("Resumo", ["Item", "Valor"], [
    ["Patrimônio líquido (o que tem menos o que deve)", brl(w.net)],
    ["Saldo em contas", brl(T.cash)], ["Investido", brl(T.invested)], ["A receber (emprestei)", brl(T.receivable)],
    ["Empréstimos e financiamentos", "- " + brl(T.debts)], ["Cartões de crédito (inclui parcelas futuras)", "- " + brl(T.cards)],
    ["A pagar nos próximos " + pos.days + " dias (estimativa)", brl(T.pay)], ["A receber nos próximos " + pos.days + " dias (estimativa)", brl(T.receive)]
  ], { columnStyles: { 1: RIGHT } }, "saldos de " + asOf);
  if (pos.cash.length) table("Contas e saldos", ["Conta", "Instituição", "Tipo", "Saldo"],
    [...pos.cash.map(a => [a.name + (a.status === "encerrada" ? " (encerrada)" : ""), a.institution, a.typeLabel, brl(a.balance)]), ["Total", "", "", brl(T.cash)]],
    { columnStyles: { 3: RIGHT } });
  if (pos.investments.length) table("Investimentos", ["Investimento", "Instituição", "Saldo"],
    [...pos.investments.map(a => [a.name, a.institution, brl(a.balance)]), ["Total", "", brl(T.invested)]], { columnStyles: { 2: RIGHT } });
  if (pos.cards.length) table("Cartões de crédito", ["Cartão", "Limite", "Livre", "Próxima fatura", "Vencimento", "Faturas futuras", "Deve no total"],
    [...pos.cards.map(c => [c.name + (c.status === "cancelado" ? " (cancelado)" : ""), brl(c.limit), brl(c.available), c.next ? brl(c.next.open) + " (" + F.INVOICE_STATUS[c.next.status].toLowerCase() + ")" : "—",
      c.next ? fmtDate(c.next.due) : "—", brl(c.future), brl(c.debt)]), ["Total", brl(T.cardLimit), brl(T.cardLimit - T.cards), "", "", "", brl(T.cards)]],
    { columnStyles: { 1: RIGHT, 2: RIGHT, 3: RIGHT, 5: RIGHT, 6: RIGHT } });
  if (pos.debts.length) table("Empréstimos e financiamentos", ["Dívida", "Instituição", "Saldo devedor", "Parcelas previstas", "Próxima", "Última"],
    [...pos.debts.map(d => [d.name, d.institution, brl(d.owed), d.plannedCount ? d.plannedCount + " · " + brl(d.plannedTotal) : "—", d.nextDue ? fmtDate(d.nextDue) + " · " + brl(d.nextAmount) : "—", d.lastDue ? fmtDate(d.lastDue) : "—"]),
      ["Total", "", brl(T.debts), "", "", ""]], { columnStyles: { 2: RIGHT, 3: RIGHT } }, "parcelas previstas são estimativa");
  if (pos.receivables.length) table("Valores a receber (emprestei)", ["Pessoa", "Deve a você", "Devoluções previstas", "Próxima"],
    [...pos.receivables.map(r => [r.name, brl(r.owed), r.plannedCount ? r.plannedCount + " · " + brl(r.plannedTotal) : "—", r.nextDue ? fmtDate(r.nextDue) : "—"]),
      ["Total", brl(T.receivable), "", ""]], { columnStyles: { 1: RIGHT, 2: RIGHT } });
  table("Vence nos próximos " + pos.days + " dias", ["Data", "O quê", "Tipo", "Valor"],
    pos.upcoming.length ? pos.upcoming.map(x => [fmtDate(x.due) + (x.overdue ? " (vencido)" : ""), upcomingLabel(st, x), x.type === "pagar" ? "A pagar" : "A receber", brl(x.amount)])
      : [["—", "Nada previsto nesse prazo", "", ""]], { columnStyles: { 3: RIGHT } }, "previsto · estimativa");
  periodTables(table, st, p, from, to, "Resultados · ");
  finish("relatorio-completo-" + pos.asOf + ".pdf");
}

/* ---------------- Excel ---------------- */
export async function exportFullXlsx(st, pos, p, from, to) {
  const book = await xlsxBook(), { sheet, serial, money } = book, T = pos.totals, w = pos.worth, c = v => v / 100;
  sheet("Resumo", ["Item", "Valor"], [
    ["Data da posição", serial(pos.asOf)], ["Patrimônio líquido", c(w.net)], ["Tem (ativos)", c(w.assets)], ["Deve (passivos)", c(w.liabilities)],
    ["Saldo em contas", c(T.cash)], ["Investido", c(T.invested)], ["A receber (emprestei)", c(T.receivable)],
    ["Empréstimos e financiamentos", c(T.debts)], ["Cartões de crédito (inclui parcelas futuras)", c(T.cards)], ["Limite total dos cartões", c(T.cardLimit)],
    ["A pagar nos próximos " + pos.days + " dias (estimativa)", c(T.pay)], ["A receber nos próximos " + pos.days + " dias (estimativa)", c(T.receive)],
    ["Resultados do período", periodLabel(from, to)], ["Receitas do período", c(p.income + p.yields)], ["Despesas do período", c(p.expense)], ["Resultado do período", c(p.result)]
  ], { 1: money }, [44, 16]);
  // The date row is a date, not money.
  book.wb.Sheets["Resumo"].B2.z = "dd/mm/yyyy";
  sheet("Contas", ["Conta", "Instituição", "Tipo", "Situação", "Saldo"], pos.cash.map(a => [a.name, a.institution, a.typeLabel, a.status, c(a.balance)]), { 4: money }, [24, 20, 22, 11, 14]);
  sheet("Investimentos", ["Investimento", "Instituição", "Saldo"], pos.investments.map(a => [a.name, a.institution, c(a.balance)]), { 2: money }, [24, 20, 14]);
  sheet("Cartões", ["Cartão", "Instituição", "Limite", "Livre", "Próxima fatura", "Vencimento", "Situação da fatura", "Faturas futuras", "Vencido", "Deve no total"],
    pos.cards.map(x => [x.name, x.institution, c(x.limit), c(x.available), x.next ? c(x.next.open) : 0, x.next ? serial(x.next.due) : "", x.next ? F.INVOICE_STATUS[x.next.status] : "", c(x.future), c(x.overdue), c(x.debt)]),
    { 2: money, 3: money, 4: money, 5: "dd/mm/yyyy", 7: money, 8: money, 9: money }, [20, 16, 12, 12, 14, 12, 16, 14, 12, 14]);
  sheet("Dívidas", ["Dívida", "Instituição", "Saldo devedor", "Parcelas previstas", "Total previsto (estimativa)", "Próxima parcela", "Valor da próxima", "Última parcela"],
    pos.debts.map(d => [d.name, d.institution, c(d.owed), d.plannedCount, c(d.plannedTotal), d.nextDue ? serial(d.nextDue) : "", c(d.nextAmount), d.lastDue ? serial(d.lastDue) : ""]),
    { 2: money, 4: money, 5: "dd/mm/yyyy", 6: money, 7: "dd/mm/yyyy" }, [24, 18, 14, 10, 16, 12, 14, 12]);
  sheet("Emprestei", ["Pessoa", "Deve a você", "Devoluções previstas", "Total previsto (estimativa)", "Próxima devolução"],
    pos.receivables.map(r => [r.name, c(r.owed), r.plannedCount, c(r.plannedTotal), r.nextDue ? serial(r.nextDue) : ""]), { 1: money, 3: money, 4: "dd/mm/yyyy" }, [24, 14, 10, 16, 14]);
  sheet("Próximos " + pos.days + " dias", ["Data", "O quê", "Tipo", "Vencido", "Valor (estimativa)"],
    pos.upcoming.map(x => [serial(x.due), upcomingLabel(st, x), x.type === "pagar" ? "A pagar" : "A receber", x.overdue ? "sim" : "", c(x.amount)]), { 0: "dd/mm/yyyy", 4: money }, [12, 34, 11, 9, 16]);
  periodSheets(book, st, p);
  book.save("relatorio-completo-" + pos.asOf + "-resultados-" + stamp(from, to) + ".xlsx");
}
