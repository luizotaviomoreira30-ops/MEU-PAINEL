// Money lent to someone: "Emprestei dinheiro", "Recebi" and "Dar como perdido".
// Each person is an account of type "receber"; lending and getting paid back are transfers, so neither
// counts as expense or income. Planned repayments are transfers marked as previsto.
import * as F from "../../../shared/fincore.js";
import { h, icon, brl, openForm, money, today, toast, fmtDate, confirmButton } from "../ui.js";
import { live, activeAccounts } from "../domain.js";
import { errText } from "../store.js";

const norm = s => String(s || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const cashAccounts = st => activeAccounts(st).filter(F.isCashAccount);
export const lendAccounts = st => st.accounts.filter(a => !a.deleted && a.type === "receber");
const emptyTxn = { categoryId: null, subcategory: "", method: "", tags: [], notes: "", accountId: null, cardId: null, invoice: null, dueDate: null, paidDate: null };

// Planned repayments still open for this person, oldest first.
export const pendingOf = (st, a) => live(st).filter(t => t.kind === "transferencia" && t.status === "previsto" && t.fromId === a.id)
  .sort((x, y) => x.date.localeCompare(y.date));
export const owedBy = (st, a) => F.accountBalance(a, live(st));

export function openLendForm(app, person = null) {
  const st = app.store.state;
  const cash = cashAccounts(st);
  if (!cash.length) { toast("Cadastre primeiro a conta de onde o dinheiro sai.", "err"); return; }
  const last = app.recall("fromAccount", "");
  openForm({
    title: "Emprestei dinheiro",
    values: { person: person ? person.name : "", amount: "", fromId: cash.some(a => a.id === last) ? last : cash.length === 1 ? cash[0].id : "", date: today(), due: "", parts: "1", notes: "" },
    fields: [
      { key: "person", label: "Para quem", required: true, full: true, placeholder: "Ex.: João", suggestions: lendAccounts(st).map(a => a.name) },
      { key: "amount", label: "Valor (R$)", type: "money", required: true, placeholder: "0,00" },
      { key: "date", label: "Data", type: "date", required: true },
      { key: "fromId", label: "Saiu de", type: "select", required: true, full: true, options: [["", "Escolha…"], ...cash.map(a => [a.id, a.name])] },
      { key: "due", label: "Quando vai te pagar (opcional)", type: "date", hint: "Com a data, a devolução aparece em Contas a pagar e receber." },
      { key: "parts", label: "Em quantas vezes", type: "select", show: s => !!s.due, options: Array.from({ length: 24 }, (_, i) => [String(i + 1), i ? (i + 1) + " vezes, uma por mês" : "De uma vez"]) },
      { more: true, key: "notes", label: "Observações", type: "textarea", rows: 2, full: true }
    ],
    saveLabel: "Registrar empréstimo",
    onSave: async v => {
      const amount = money(v.amount);
      if (!(amount > 0)) return "Digite o valor emprestado, por exemplo 500,00.";
      const name = v.person.trim();
      if (!name) return "Diga para quem você emprestou.";
      if (v.due && v.due < v.date) return "A data de pagamento não pode ser antes do empréstimo.";
      // Same person (ignoring accents and capitals) keeps one account: new loans add to what is owed.
      let acc = lendAccounts(st).find(a => norm(a.name) === norm(name));
      const isNewAcc = !acc;
      if (isNewAcc) acc = { id: app.store.newId("finAccounts"), name, institution: "", type: "receber", opening: 0, openDate: v.date, color: "#D8A64E", status: "ativa" };
      const from = st.accounts.find(a => a.id === v.fromId);
      const lend = { ...emptyTxn, kind: "transferencia", desc: "Empréstimo para " + acc.name, date: v.date, status: "efetivado", amount,
        fromId: v.fromId, toId: acc.id, subtype: F.transferSubtype(from, acc), notes: (v.notes || "").trim() };
      const n = v.due ? Number(v.parts) || 1 : 0;
      const day = v.due ? Number(v.due.slice(8)) : 0;
      const plan = n ? F.splitInstallments(amount, n).map((part, i) => ({ ...emptyTxn, kind: "transferencia",
        desc: acc.name + ": devolução" + (n > 1 ? " " + (i + 1) + "/" + n : ""), date: F.dayIn(F.addMonths(F.monthOf(v.due), i), day),
        status: "previsto", amount: part, fromId: acc.id, toId: v.fromId, subtype: "recebimento_emprestimo" })) : [];
      const accounts = isNewAcc ? [...st.accounts, acc] : st.accounts;
      for (const t of [lend, ...plan]) { const err = F.validateTxn(t, { accounts, cards: st.cards }); if (err) return err; }
      try {
        if (isNewAcc) await app.store.save("finAccounts", acc, "criar");
        else if (acc.status === "encerrada") await app.store.patch("finAccounts", acc.id, { status: "ativa" });
        await app.store.saveMany("finTxns", [lend, ...plan], "criar");
        app.remember("fromAccount", v.fromId);
        toast("Empréstimo registrado: " + acc.name + " te deve " + brl(owedBy(st, acc) + (isNewAcc ? amount : 0)));
        return true;
      } catch (e) { return errText(e); }
    }
  });
}

export function openReceiveForm(app, acc) {
  const st = app.store.state;
  const owed = owedBy(st, acc), pending = pendingOf(st, acc);
  const cash = cashAccounts(st);
  const last = app.recall("receiveAccount", "");
  const next = pending[0];
  openForm({
    title: "Recebi de " + acc.name,
    values: { amount: next ? (next.amount / 100).toFixed(2).replace(".", ",") : owed > 0 ? (owed / 100).toFixed(2).replace(".", ",") : "",
      toId: next && cash.some(a => a.id === next.toId) ? next.toId : cash.some(a => a.id === last) ? last : cash.length === 1 ? cash[0].id : "", date: today() },
    fields: [
      { type: "node", node: h("p", { class: "hint" }, "Falta receber ", h("b", { text: brl(owed) }), next ? " · próxima parcela combinada: " + brl(next.amount) + " em " + fmtDate(next.date) : "") },
      { key: "amount", label: "Quanto recebeu (R$)", type: "money", required: true, placeholder: "0,00" },
      { key: "date", label: "Data", type: "date", required: true },
      { key: "toId", label: "Entrou em", type: "select", required: true, full: true, options: [["", "Escolha…"], ...cash.map(a => [a.id, a.name])] },
      { type: "node", node: h("p", { class: "hint", text: "O valor abate primeiro as parcelas combinadas. Se passar do que a pessoa devia, a diferença entra como receita." }) }
    ],
    saveLabel: "Registrar recebimento",
    onSave: async v => {
      const amount = money(v.amount);
      if (!(amount > 0)) return "Digite quanto recebeu, por exemplo 250,00.";
      const to = st.accounts.find(a => a.id === v.toId);
      if (!to) return "Escolha a conta em que o dinheiro entrou.";
      const plan = F.applyReceipt({ amount, owed: owedBy(st, acc), pending: pendingOf(st, acc).map(t => ({ id: t.id, amount: t.amount, date: t.date })) });
      try {
        for (const id of plan.settle) {
          const t = st.txns.find(x => x.id === id);
          await app.store.patch("finTxns", id, { status: "efetivado", toId: v.toId, paidDate: v.date !== t.date ? v.date : null }, "efetivar");
        }
        for (const r of plan.reduce) await app.store.patch("finTxns", r.id, { amount: r.amount });
        if (plan.cancel.length) await app.store.removeMany("finTxns", plan.cancel);
        const fresh = [];
        if (plan.transfer > 0) fresh.push({ ...emptyTxn, kind: "transferencia", desc: acc.name + ": devolução", date: v.date, status: "efetivado",
          amount: plan.transfer, fromId: acc.id, toId: v.toId, subtype: F.transferSubtype(acc, to) });
        if (plan.extra > 0) {
          const cat = st.categories.find(c => c.id === "outras_receitas" && !c.deleted);
          fresh.push({ ...emptyTxn, kind: "receita", desc: "A mais recebido de " + acc.name, date: v.date, status: "efetivado", amount: plan.extra,
            accountId: v.toId, categoryId: cat ? cat.id : null });
        }
        if (fresh.length) await app.store.saveMany("finTxns", fresh, "criar");
        app.remember("receiveAccount", v.toId);
        toast(plan.remaining ? "Recebido " + brl(amount) + ". Falta " + brl(plan.remaining) : acc.name + " quitou tudo" + (plan.extra ? " (+ " + brl(plan.extra) + " a mais, como receita)" : ""));
        return true;
      } catch (e) { return errText(e); }
    }
  });
}

// What is still owed becomes an expense; planned repayments are cancelled. Nothing is erased.
async function writeOff(app, acc) {
  const st = app.store.state;
  const owed = owedBy(st, acc);
  if (owed <= 0) return true;
  const cat = st.categories.find(c => c.id === "outros" && !c.deleted);
  try {
    await app.store.save("finTxns", { ...emptyTxn, kind: "despesa", desc: "Empréstimo não pago: " + acc.name, date: today(), status: "efetivado",
      amount: owed, accountId: acc.id, categoryId: cat ? cat.id : null }, "criar");
    const ids = pendingOf(st, acc).map(t => t.id);
    if (ids.length) await app.store.removeMany("finTxns", ids);
    toast(brl(owed) + " de " + acc.name + " lançado como despesa");
    return true;
  } catch (e) { toast(errText(e), "err"); return false; }
}

// The "Valores a receber" card on the Contas page.
export function loansSection(app) {
  const st = app.store.state;
  const people = lendAccounts(st).map(a => ({ a, owed: owedBy(st, a), next: pendingOf(st, a)[0] }))
    .sort((x, y) => (y.owed > 0) - (x.owed > 0) || y.owed - x.owed || x.a.name.localeCompare(y.a.name));
  const total = people.reduce((s, p) => s + Math.max(0, p.owed), 0);
  return h("section", { class: "card" },
    h("div", { class: "card-head" }, h("h2", { text: "Valores a receber" }), h("span", { class: "sub", text: total ? brl(total) + " emprestados" : "nada emprestado agora" })),
    people.length ? h("div", { class: "rows" }, people.map(({ a, owed, next }) => h("div", { class: "loan-row" },
      h("span", { class: "ico gold" }, icon("up")),
      h("a", { class: "grow desc", href: "#/contas/" + a.id, style: { textDecoration: "none", color: "inherit" } },
        h("b", { text: a.name }),
        h("small", { text: owed > 0 ? (next ? "próxima devolução " + fmtDate(next.date) + (next.date < today() ? " (atrasada)" : "") : "sem data combinada") : "quitado" })),
      h("span", { class: "amt " + (owed > 0 ? "" : "muted"), text: owed > 0 ? brl(owed) : "Quitado" }),
      h("span", { class: "row-actions" },
        owed > 0 ? h("button", { class: "btn small primary", type: "button", text: "Recebi", onclick: () => openReceiveForm(app, a) }) : null,
        owed > 0 ? confirmButton("Dar como perdido", "Confirmar: virar despesa", () => writeOff(app, a), "btn small") : null))))
      : h("p", { class: "hint", text: "Quando emprestar dinheiro a alguém, registre aqui: o valor sai da conta, fica como \"a receber\" e diminui sozinho quando a pessoa devolve. Não conta como gasto nem como receita." }));
}
