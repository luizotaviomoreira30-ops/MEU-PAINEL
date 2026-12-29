// Automated checks of the financial rules. Run: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../shared/fincore.js";

const acc = (id, type = "corrente", opening = 0) => ({ id, type, opening });
const txn = (o) => ({ status: "efetivado", date: "2026-11-10", ...o });
const card = { id: "nu", closingDay: 3, dueDay: 10, limit: 500000 };

test("1. transferência entre contas próprias não é receita nem despesa", () => {
  const accounts = [acc("a", "corrente", 100000), acc("b", "poupanca", 0)];
  const txns = [txn({ kind: "transferencia", fromId: "a", toId: "b", amount: 30000 })];
  const s = F.monthSummary(txns, "2026-11");
  assert.equal(s.income, 0);
  assert.equal(s.expense, 0);
  const bal = F.balances(accounts, txns);
  assert.equal(bal.a, 70000);
  assert.equal(bal.b, 30000);
  assert.equal(F.netWorth(accounts, [], txns).net, 100000, "patrimônio não muda com transferência");
});

test("2. compra no cartão é despesa na data da compra", () => {
  const txns = [txn({ kind: "despesa", cardId: "nu", amount: 12000, date: "2026-11-20", invoice: F.invoiceFor("2026-11-20", 3, 10), categoryId: "lazer" })];
  assert.equal(F.monthSummary(txns, "2026-11").expense, 12000);
  assert.equal(F.monthSummary(txns, "2026-12").expense, 0, "não aparece de novo no mês da fatura");
  assert.equal(F.cardDebt(card, txns), 12000);
});

test("3. pagamento de fatura não gera segunda despesa", () => {
  const accounts = [acc("a", "corrente", 100000)];
  const txns = [
    txn({ kind: "despesa", cardId: "nu", amount: 12000, date: "2026-11-01", invoice: "2026-11" }),
    txn({ kind: "pagamento_fatura", fromId: "a", toId: "nu", amount: 12000, date: "2026-11-10", invoice: "2026-11" })
  ];
  assert.equal(F.monthSummary(txns, "2026-11").expense, 12000, "a despesa conta uma vez só");
  assert.equal(F.balances(accounts, txns).a, 88000, "o dinheiro sai da conta");
  assert.equal(F.cardDebt(card, txns), 0, "o cartão fica quitado");
  const inv = F.invoiceSummary(card, txns, "2026-11", "2026-11-15");
  assert.equal(inv.total, 12000);
  assert.equal(inv.open, 0);
  assert.equal(inv.status, "paga");
  assert.equal(F.netWorth(accounts, [card], txns).net, 88000);
});

test("4. parcelas caem nas faturas futuras certas e somam o valor exato", () => {
  // Compra de R$ 100,00 em 3x no dia 05/11, depois do fechamento (dia 3): primeira fatura vence em dezembro.
  const parts = F.buildInstallments({ kind: "despesa", amount: 10000, date: "2026-11-05", desc: "Tênis", categoryId: "compras" }, 3, card, "g1");
  assert.deepEqual(parts.map(p => p.invoice), ["2026-12", "2027-01", "2027-02"]);
  assert.deepEqual(parts.map(p => p.amount), [3334, 3333, 3333]);
  assert.equal(parts.reduce((s, p) => s + p.amount, 0), 10000);
  assert.ok(parts.every(p => p.date === "2026-11-05" && p.installment.of === 3));
  assert.equal(F.monthSummary(parts, "2026-11").expense, 10000, "despesa reconhecida na compra");
  assert.equal(F.invoiceSummary(card, parts, "2027-01", "2026-11-17").total, 3333);
  assert.equal(F.cardLimit(card, parts).used, 10000, "o limite usado inclui as parcelas futuras");
  // Fechamento: compra no próprio dia do fechamento vai para a próxima fatura.
  assert.equal(F.invoiceFor("2026-11-03", 3, 10), "2026-12");
  assert.equal(F.invoiceFor("2026-11-02", 3, 10), "2026-11");
  // Vencimento antes do fechamento (fecha 28, vence 5): fatura vence no mês seguinte ao fechamento.
  assert.equal(F.invoiceFor("2026-11-10", 28, 5), "2026-12");
  assert.equal(F.invoiceFor("2026-11-29", 28, 5), "2027-01");
  assert.deepEqual(F.invoiceDates("2026-12", 28, 5), { closing: "2026-11-28", due: "2026-12-05" });
});

test("5. lançamentos previstos não somam como realizados", () => {
  const accounts = [acc("a", "corrente", 0)];
  const txns = [
    txn({ kind: "receita", accountId: "a", amount: 500000, categoryId: "salario" }),
    txn({ kind: "despesa", accountId: "a", amount: 150000, status: "previsto", categoryId: "moradia" })
  ];
  const s = F.monthSummary(txns, "2026-11");
  assert.equal(s.income, 500000);
  assert.equal(s.expense, 0);
  assert.equal(s.plannedExpense, 150000, "o previsto aparece separado");
  assert.equal(F.balances(accounts, txns).a, 500000, "saldo só com o que foi efetivado");
  assert.equal(F.monthSummary(txns, "2026-11", { includePlanned: true }).expense, 150000, "na projeção ele entra");
});

test("6. contas recorrentes não são geradas em duplicidade", () => {
  const rule = { id: "aluguel", day: 31, startMonth: "2026-11", template: { kind: "despesa", amount: 120000, accountId: "a", desc: "Aluguel" } };
  const first = F.recurrenceOccurrences(rule, "2026-11", 3);
  assert.deepEqual(first.map(o => o.id), ["aluguel_2026-11", "aluguel_2026-12", "aluguel_2027-01"]);
  assert.deepEqual(first.map(o => o.date), ["2026-11-30", "2026-12-31", "2027-01-31"], "dia 31 vira o último dia do mês");
  assert.ok(first.every(o => o.status === "previsto"));
  const existing = new Set(first.map(o => o.id));
  assert.equal(F.missingOccurrences(rule, existing, "2026-11", 3).length, 0, "gerar de novo não cria nada");
  assert.deepEqual(F.missingOccurrences(rule, existing, "2026-11", 4).map(o => o.id), ["aluguel_2027-02"]);
  // Mesmo uma ocorrência excluída continua com o id ocupado: não é recriada.
  assert.equal(F.missingOccurrences(rule, new Set(["aluguel_2026-11"]), "2026-11", 1).length, 0);
});

test("7. estorno devolve o dinheiro e reduz a despesa da categoria", () => {
  const accounts = [acc("a", "corrente", 100000)];
  const txns = [
    txn({ kind: "despesa", accountId: "a", amount: 20000, categoryId: "compras" }),
    txn({ kind: "estorno", accountId: "a", amount: 5000, categoryId: "compras", refundOf: "x" })
  ];
  const s = F.monthSummary(txns, "2026-11");
  assert.equal(s.expense, 15000);
  assert.equal(s.byCategory.compras, 15000);
  assert.equal(s.income, 0, "estorno não é receita");
  assert.equal(F.balances(accounts, txns).a, 85000);
  // No cartão, o estorno abate da fatura.
  const cardTx = [
    txn({ kind: "despesa", cardId: "nu", amount: 20000, date: "2026-11-01", invoice: "2026-11" }),
    txn({ kind: "estorno", cardId: "nu", amount: 20000, date: "2026-11-02", invoice: "2026-11" })
  ];
  assert.equal(F.cardDebt(card, cardTx), 0);
  assert.equal(F.invoiceSummary(card, cardTx, "2026-11", "2026-11-20").total, 0);
});

test("8. saldo = saldo inicial + operações efetivadas (inclusive ajuste e data de corte)", () => {
  const a = acc("a", "corrente", 10000);
  const txns = [
    txn({ kind: "receita", accountId: "a", amount: 5000, date: "2026-11-01" }),
    txn({ kind: "despesa", accountId: "a", amount: 2000, date: "2026-11-05" }),
    txn({ kind: "despesa", accountId: "a", amount: 999, date: "2026-11-06", status: "previsto" }),
    txn({ kind: "ajuste", accountId: "a", delta: -300, date: "2026-11-07" }),
    txn({ kind: "despesa", accountId: "a", amount: 1000, date: "2026-11-08", deleted: true })
  ];
  assert.equal(F.accountBalance(a, txns), 12700);
  assert.equal(F.accountBalance(a, txns, "2026-11-04"), 15000, "saldo numa data passada");
  // Conta paga com atraso: vale a data de pagamento.
  const late = [txn({ kind: "despesa", accountId: "a", amount: 1000, date: "2026-11-01", paidDate: "2026-11-20" })];
  assert.equal(F.accountBalance(a, late, "2026-11-10"), 10000);
  assert.equal(F.accountBalance(a, late, "2026-11-20"), 9000);
});

test("9. patrimônio líquido desconta dívidas e cartões", () => {
  const accounts = [acc("a", "corrente", 500000), acc("emp", "divida", -1000000), acc("hist", "externo", 0)];
  const txns = [
    txn({ kind: "despesa", cardId: "nu", amount: 30000, invoice: "2026-11" }),
    txn({ kind: "transferencia", fromId: "a", toId: "emp", amount: 100000 }),   // pagou parcela do empréstimo
    txn({ kind: "despesa", accountId: "hist", amount: 99999 })                   // histórico fora do patrimônio
  ];
  const nw = F.netWorth(accounts, [card], txns);
  assert.equal(nw.assets, 400000);
  assert.equal(nw.liabilities, 900000 + 30000);
  assert.equal(nw.net, 400000 - 930000);
});

test("10. aplicar em investimento não é receita nem despesa", () => {
  const accounts = [acc("a", "corrente", 100000), acc("cdb", "investimento", 0)];
  const txns = [txn({ kind: "transferencia", fromId: "a", toId: "cdb", amount: 60000, subtype: "aplicacao" })];
  const s = F.monthSummary(txns, "2026-11");
  assert.equal(s.income + s.expense, 0);
  const nw = F.netWorth(accounts, [], txns);
  assert.equal(nw.invested, 60000);
  assert.equal(nw.cash, 40000);
  assert.equal(nw.net, 100000);
});

test("11. resgate e rendimento têm classificação própria", () => {
  const accounts = [acc("a", "corrente", 0), acc("cdb", "investimento", 60000)];
  const txns = [
    txn({ kind: "rendimento", accountId: "cdb", amount: 800, categoryId: "rendimentos" }),
    txn({ kind: "transferencia", fromId: "cdb", toId: "a", amount: 20000, subtype: "resgate" })
  ];
  const s = F.monthSummary(txns, "2026-11");
  assert.equal(s.income, 0, "resgate não é receita");
  assert.equal(s.yields, 800, "rendimento fica em linha própria");
  assert.equal(s.result, 800);
  const bal = F.balances(accounts, txns);
  assert.equal(bal.cdb, 40800);
  assert.equal(bal.a, 20000);
});

test("12. histórico: exclusão lógica e trilha de auditoria", () => {
  const a = acc("a", "corrente", 0);
  const before = txn({ kind: "despesa", accountId: "a", amount: 1000, desc: "Café" });
  const after = { ...before, amount: 1200 };
  const entry = F.auditEntry("editar", "finTxns", "t1", before, after, 123);
  assert.deepEqual(entry.changed, ["amount"]);
  assert.equal(entry.before.amount, 1000);
  assert.equal(entry.after.amount, 1200);
  const removed = { ...after, deleted: true, deletedAt: 456 };
  assert.equal(F.accountBalance(a, [removed]), 0, "excluído não conta");
  assert.ok(removed.amount === 1200, "mas o registro continua guardado");
  assert.deepEqual(F.auditEntry("excluir", "finTxns", "t1", after, removed, 456).changed.sort(), ["deleted", "deletedAt"]);
});

test("validação de lançamentos", () => {
  const accounts = [acc("a"), acc("b")];
  const ok = { kind: "transferencia", fromId: "a", toId: "b", amount: 100, date: "2026-11-01", status: "efetivado" };
  assert.equal(F.validateTxn(ok, { accounts }), null);
  assert.match(F.validateTxn({ ...ok, toId: "a" }, { accounts }), /diferentes/);
  assert.match(F.validateTxn({ ...ok, amount: 0 }, { accounts }), /maior que zero/);
  assert.match(F.validateTxn({ kind: "despesa", amount: 100, date: "2026-11-01", status: "efetivado" }), /conta ou o cartão/);
  assert.match(F.validateTxn({ kind: "despesa", cardId: "nu", amount: 100, date: "2026-11-01", status: "efetivado" }), /fatura/);
});

test("orçamento e alertas de 50, 75, 90 e 100%", () => {
  assert.equal(F.budgetStatus(70000, 30000).level, 0);
  assert.equal(F.budgetStatus(70000, 35000).level, 50);
  assert.equal(F.budgetStatus(70000, 53000).level, 75);
  assert.equal(F.budgetStatus(70000, 63000).level, 90);
  assert.equal(F.budgetStatus(70000, 71000).level, 100);
  assert.equal(F.budgetStatus(70000, 71000).remaining, -1000);
});

test("valores em reais viram centavos sem erro de arredondamento", () => {
  assert.equal(F.toCents("1.234,56"), 123456);
  assert.equal(F.toCents("0,1"), 10);
  assert.equal(F.toCents("R$ 12"), 1200);
  assert.equal(F.toCents(0.1 + 0.2), 30);
  assert.ok(Number.isNaN(F.toCents("abc")));
});

test("possíveis duplicados", () => {
  const txns = [
    txn({ id: "1", kind: "despesa", accountId: "a", amount: 4590, desc: "Mercado Extra", date: "2026-11-10" }),
    txn({ id: "2", kind: "despesa", accountId: "a", amount: 4590, desc: "mercado", date: "2026-11-11" }),
    txn({ id: "3", kind: "despesa", accountId: "a", amount: 4590, desc: "Farmácia", date: "2026-11-10" })
  ];
  const d = F.possibleDuplicates(txns);
  assert.equal(d.length, 1);
  assert.deepEqual(d[0].map(t => t.id), ["1", "2"]);
});

test("contas a pagar e receber: previstos e faturas em aberto, vencidas marcadas", () => {
  const today = "2026-11-18";
  const txns = [
    txn({ id: "luz", kind: "despesa", status: "previsto", accountId: "a", amount: 18000, date: "2026-11-15" }),            // vencida
    txn({ id: "agua", kind: "despesa", status: "previsto", accountId: "a", amount: 9000, date: "2026-11-01", dueDate: "2026-11-25" }),
    txn({ id: "sal", kind: "receita", status: "previsto", accountId: "a", amount: 300000, date: "2026-12-05" }),
    txn({ id: "paga", kind: "despesa", status: "efetivado", accountId: "a", amount: 5000, date: "2026-11-20" }),         // já paga: fora
    txn({ id: "poup", kind: "transferencia", status: "previsto", fromId: "a", toId: "p", amount: 10000, date: "2026-11-20" }), // entre contas: fora
    txn({ id: "emp", kind: "transferencia", subtype: "pagamento_divida", status: "previsto", fromId: "a", toId: "d", amount: 40000, date: "2026-11-28" }),
    txn({ id: "del", kind: "despesa", status: "previsto", accountId: "a", amount: 7000, date: "2026-11-22", deleted: true }),
    // card: purchase on 05/11 goes to the December invoice (closes 03/12, due 10/12); a payment of 100 leaves 200 open
    txn({ id: "tv", kind: "despesa", cardId: "nu", amount: 30000, date: "2026-11-05", invoice: "2026-12" }),
    txn({ id: "pg", kind: "pagamento_fatura", fromId: "a", toId: "nu", amount: 10000, date: "2026-11-06", invoice: "2026-12" })
  ];
  const items = F.payables(txns, [card], today);
  assert.deepEqual(items.map(x => x.key), ["t:luz", "t:agua", "t:emp", "t:sal", "f:nu:2026-12"]);
  assert.equal(items[0].overdue, true);
  assert.equal(items[1].due, "2026-11-25");            // the due date wins over the entry date
  assert.equal(items.at(-1).amount, 20000);            // invoice: only what is still open
  const tot = F.payablesTotals(items);
  assert.deepEqual(tot, { pay: 18000 + 9000 + 40000 + 20000, receive: 300000, payLate: 18000, receiveLate: 0 });
  assert.deepEqual(F.payables(txns, [card], today, { from: "2026-11-18", to: "2026-11-30" }).map(x => x.key), ["t:agua", "t:emp"]);
});

test("emprestei dinheiro: fica a receber, entra no patrimônio e não no saldo das contas", () => {
  const accounts = [acc("nu", "corrente", 100000), { id: "joao", type: "receber", opening: 0 }];
  const lend = txn({ id: "l", kind: "transferencia", fromId: "nu", toId: "joao", amount: 50000, subtype: F.transferSubtype(accounts[0], accounts[1]) });
  assert.equal(lend.subtype, "emprestimo_concedido");
  const before = F.netWorth(accounts, [], []), after = F.netWorth(accounts, [], [lend]);
  assert.equal(after.net, before.net);                 // lending does not change what you own
  assert.equal(after.cash, 50000);                     // it leaves the account
  assert.equal(after.receivable, 50000);               // and becomes money to receive
  assert.equal(F.monthSummary([lend], "2026-11").result, 0);   // not an expense
  const back = txn({ id: "b", kind: "transferencia", fromId: "joao", toId: "nu", amount: 20000, subtype: F.transferSubtype(accounts[1], accounts[0]) });
  assert.equal(back.subtype, "recebimento_emprestimo");
  assert.equal(F.balances(accounts, [lend, back]).joao, 30000);  // 300 still to receive
  assert.equal(F.monthSummary([lend, back], "2026-11").income, 0);  // not income either
  const planned = txn({ id: "p", kind: "transferencia", fromId: "joao", toId: "nu", amount: 30000, status: "previsto", date: "2026-12-10", subtype: "recebimento_emprestimo" });
  const items = F.payables([lend, back, planned], [], "2026-11-18");
  assert.deepEqual(items.map(x => [x.key, x.type]), [["t:p", "receber"]]);
});

test("recebi de volta: abate parcelas combinadas em ordem; o que passa do devido é receita", () => {
  const pending = [{ id: "p2", amount: 25000, date: "2027-01-10" }, { id: "p1", amount: 25000, date: "2026-12-10" }];
  // partial: 200 of the first 250
  assert.deepEqual(F.applyReceipt({ amount: 20000, owed: 50000, pending }),
    { settle: [], reduce: [{ id: "p1", amount: 5000 }], cancel: [], transfer: 20000, extra: 0, remaining: 30000 });
  // exactly the first installment
  assert.deepEqual(F.applyReceipt({ amount: 25000, owed: 50000, pending }),
    { settle: ["p1"], reduce: [], cancel: [], transfer: 0, extra: 0, remaining: 25000 });
  // everything plus 100 extra: both settled, extra is income, nothing left
  assert.deepEqual(F.applyReceipt({ amount: 60000, owed: 50000, pending }),
    { settle: ["p1", "p2"], reduce: [], cancel: [], transfer: 0, extra: 10000, remaining: 0 });
  // lump sum paying the whole debt when the plan was bigger: open plan is cancelled
  assert.deepEqual(F.applyReceipt({ amount: 30000, owed: 30000, pending }),
    { settle: ["p1"], reduce: [], cancel: ["p2"], transfer: 5000, extra: 0, remaining: 0 });
  // no plan at all
  assert.deepEqual(F.applyReceipt({ amount: 10000, owed: 30000, pending: [] }),
    { settle: [], reduce: [], cancel: [], transfer: 10000, extra: 0, remaining: 20000 });
  // nothing owed: all of it is extra income
  assert.equal(F.applyReceipt({ amount: 5000, owed: 0 }).extra, 5000);
});

// ---------- balancete ----------
const tbAccounts = [
  { id: "nu", name: "Nubank", type: "corrente", opening: 100000 },
  { id: "cdb", name: "CDB", type: "investimento", opening: 0 },
  { id: "emp", name: "Empréstimo", type: "divida", opening: -500000 },
  { id: "joao", name: "João", type: "receber", opening: 0 },
  { id: "ext", name: "Histórico", type: "externo", opening: 0 }
];
const tbCards = [{ id: "roxo", name: "Roxinho", closingDay: 3, dueDay: 10, limit: 500000 }];
const tbCats = F.DEFAULT_CATEGORIES;
const tbTxns = [
  txn({ id: "o1", kind: "receita", accountId: "nu", amount: 20000, date: "2026-10-01", categoryId: "salario" }),
  txn({ id: "o2", kind: "despesa", accountId: "nu", amount: 5000, date: "2026-10-10", categoryId: "alimentacao" }),
  txn({ id: "t1", kind: "receita", accountId: "nu", amount: 300000, date: "2026-11-05", categoryId: "salario" }),
  txn({ id: "t2", kind: "despesa", accountId: "nu", amount: 20000, date: "2026-11-06", categoryId: "alimentacao" }),
  txn({ id: "t3", kind: "despesa", cardId: "roxo", amount: 30000, date: "2026-11-07", categoryId: "compras", invoice: "2026-12" }),
  txn({ id: "t4", kind: "estorno", cardId: "roxo", amount: 5000, date: "2026-11-08", categoryId: "compras", invoice: "2026-12" }),
  txn({ id: "t5", kind: "pagamento_fatura", fromId: "nu", toId: "roxo", amount: 10000, date: "2026-11-09", invoice: "2026-12" }),
  txn({ id: "t6", kind: "transferencia", fromId: "nu", toId: "cdb", amount: 50000, date: "2026-11-10", subtype: "aplicacao" }),
  txn({ id: "t7", kind: "rendimento", accountId: "cdb", amount: 1000, date: "2026-11-11", categoryId: "rendimentos" }),
  txn({ id: "t8", kind: "transferencia", fromId: "emp", toId: "nu", amount: 100000, date: "2026-11-12", subtype: "emprestimo" }),
  txn({ id: "t9", kind: "transferencia", fromId: "nu", toId: "emp", amount: 20000, date: "2026-11-13", subtype: "pagamento_divida" }),
  txn({ id: "t10", kind: "transferencia", fromId: "nu", toId: "joao", amount: 30000, date: "2026-11-14", subtype: "emprestimo_concedido" }),
  txn({ id: "t11", kind: "ajuste", accountId: "nu", delta: -1500, date: "2026-11-15" }),
  txn({ id: "t12", kind: "despesa", accountId: "ext", amount: 7000, date: "2026-11-16", categoryId: "outros" }),
  txn({ id: "t13", kind: "despesa", accountId: "nu", amount: 12000, date: "2026-11-28", paidDate: "2026-12-02", categoryId: "contas_casa" }),
  txn({ id: "t14", kind: "despesa", accountId: "nu", amount: 9999, date: "2026-11-20", status: "previsto", categoryId: "lazer" }),
  txn({ id: "t15", kind: "despesa", accountId: "nu", amount: 4444, date: "2026-11-21", categoryId: "lazer", deleted: true })
];
const tb = opts => F.trialBalance({ accounts: tbAccounts, cards: tbCards, categories: tbCats, txns: tbTxns, from: "2026-11-01", to: "2026-11-30", ...opts });
const line = (r, key) => r.lines.find(l => l.key === key);

test("balancete: fecha (débitos = créditos) e bate com Contas, Visão geral e resultado do mês", () => {
  const r = tb();
  assert.equal(r.totals.debit, r.totals.credit);
  assert.equal(r.totals.debitBalances, r.totals.creditBalances);
  assert.equal(r.equityEnd, r.assetsMinusLiabilities);
  assert.ok(r.balanced);
  assert.deepEqual(r.problems, []);
  // each account and card equals the Contas screen on the same day
  const bal = F.balances(tbAccounts, tbTxns, "2026-11-30");
  for (const id of ["nu", "cdb", "emp", "joao"]) assert.equal(line(r, "acc:" + id).cur, bal[id], id);
  assert.equal(line(r, "card:roxo").cur, -F.cardDebt(tbCards[0], tbTxns, "2026-11-30"));
  // the result is the month's result (same rules as the overview)
  assert.equal(r.result, F.monthSummary(tbTxns, "2026-11").result);
  // equity at the start and at the end against net worth; the only difference at the end is the bill
  // recognized in November and paid in December (competência)
  assert.equal(r.equityStart, F.netWorth(tbAccounts, tbCards, tbTxns, "2026-10-31").net);
  assert.equal(line(r, "pend:pagar").cur, -12000);
  assert.equal(r.equityEnd, F.netWorth(tbAccounts, tbCards, tbTxns, "2026-11-30").net - 12000);
  // the expense paid from the "fora do saldo" account goes against equity, not against an account
  assert.equal(line(r, "pl:externo").cur, -7000);
  assert.equal(line(r, "pl:ajustes").cur, 1500);
  // refund reduces the expense line; investment income is income
  assert.equal(line(r, "desp:compras").cur, 25000);
  assert.equal(line(r, "rec:rendimentos").cur, -1000);
  // income and expense start from zero in the period
  assert.equal(line(r, "rec:salario").prev, 0);
  assert.equal(line(r, "desp:alimentacao").prev, 0);
  assert.equal(line(r, "pl:inicio").prev, -r.equityStart);
});

test("balancete: regime de caixa, previstos e razão", () => {
  const caixa = tb({ basis: "caixa" });
  assert.ok(caixa.balanced);
  assert.equal(caixa.result, F.monthSummary(tbTxns, "2026-11").result + 12000);   // paid only in December
  assert.equal(line(caixa, "pend:pagar"), undefined);
  assert.equal(caixa.equityEnd, F.netWorth(tbAccounts, tbCards, tbTxns, "2026-11-30").net);
  const dec = tb({ basis: "caixa", from: "2026-12-01", to: "2026-12-31" });
  assert.equal(line(dec, "desp:contas_casa").cur, 12000);
  const plan = tb({ includePlanned: true });
  assert.ok(plan.balanced);
  assert.equal(plan.totals.debit, tb().totals.debit + 9999);
  const nu = F.ledgerOf(tb(), "acc:nu");
  assert.equal(nu.prev, 100000 + 20000 - 5000);
  assert.equal(nu.cur, line(tb(), "acc:nu").cur);
  assert.equal(nu.rows.length, 8);
  // a broken entry (expense with no account) is listed and the totals show the difference
  const broken = F.trialBalance({ accounts: tbAccounts, cards: tbCards, categories: tbCats, from: "2026-11-01", to: "2026-11-30",
    txns: [txn({ id: "x", kind: "despesa", amount: 100, date: "2026-11-02", categoryId: "outros" })] });
  assert.equal(broken.problems.length, 1);
  assert.equal(broken.totals.debit - broken.totals.credit, 100);
  assert.ok(!broken.balanced);
});

// ---------- importar extrato ----------
import fs from "node:fs";
const fixture = name => fs.readFileSync(new URL("./fixtures/" + name, import.meta.url), "utf8");
const impCtx = { targetType: "conta", targetId: "nu", targetName: "Nubank", ownNames: ["Luiz Otávio Moreira"],
  accounts: [{ id: "nu", name: "Nubank", type: "corrente", opening: 0 }], cards: [{ id: "roxo", name: "Roxinho", closingDay: 3, dueDay: 10 }], categories: F.DEFAULT_CATEGORIES, txns: [] };

test("importar: lê OFX do banco (SGML), com saldo final e linhas iguais repetidas", () => {
  const s = F.parseOFX(fixture("extrato-conta.ofx"));
  assert.equal(s.card, false);
  assert.equal(s.lines.length, 10);
  assert.deepEqual(s.balance, { amount: 9000, date: "2026-11-30" });
  assert.deepEqual(s.lines[1], { ref: "teste-0002", date: "2026-11-09", amount: -95000, memo: "Pagamento de fatura", type: "DEBIT", seq: 1 });
  assert.equal(s.lines.reduce((a, l) => a + l.amount, 0), 9000 - 50000);   // the test account starts with 500,00
  assert.equal(s.lines[7].seq, 2);   // second identical bakery payment on the same day
  assert.notEqual(F.importId("nu", s.lines[6]), F.importId("nu", s.lines[7]));
  assert.throws(() => F.parseOFX("isso não é ofx"));
});

test("importar: sugere tipo e categoria (Pix próprio, fatura, aplicação, resgate, padaria)", () => {
  const s = F.parseOFX(fixture("extrato-conta.ofx"));
  const k = s.lines.map(l => F.suggestImport(l, impCtx));
  assert.equal(k[0].kind, "transferencia"); assert.ok(k[0].own); assert.equal(k[0].newAccount.name, "Mercado Pago");
  assert.equal(k[1].kind, "pagamento_fatura"); assert.equal(k[1].counterpartId, "roxo");
  assert.equal(k[2].kind, "receita"); assert.equal(k[2].desc, "Pix de Fulana De Teste");
  assert.equal(k[3].kind, "despesa");
  assert.equal(k[4].kind, "transferencia"); assert.equal(k[4].newAccount.name, "RDB Nubank"); assert.equal(k[4].newAccount.type, "investimento");
  assert.equal(k[5].kind, "transferencia");
  assert.equal(k[6].categoryId, "alimentacao"); assert.equal(k[6].desc, "Pix para Padaria Pao Quente Ltda");
  assert.equal(k[8].desc, "Pix para Ciclano Exemplo");
  assert.equal(k[9].desc, "Transferência de Beltrano Exemplo");
  // history wins over keywords: the same description used before brings back its category
  const withHistory = { ...impCtx, txns: [txn({ id: "h", kind: "despesa", desc: "Pix para Ciclano Exemplo", categoryId: "lazer", amount: 1, accountId: "nu" })] };
  assert.equal(F.suggestImport(s.lines[8], withHistory).categoryId, "lazer");
});

test("importar: CSV do Nubank (conta e cartão) e CSV manual", () => {
  const rows = F.parseCSV(fixture("nubank-conta.csv"));
  const p = F.detectCsvPreset(rows);
  assert.equal(p.key, "nubank_conta");
  const lines = F.csvLines(rows, p.map);
  assert.deepEqual(lines.map(l => [l.date, l.amount, l.ref]), [["2026-11-09", 100000, "csv-0001"], ["2026-11-24", -650, "csv-0002"], ["2026-11-25", -2000, "csv-0003"]]);
  assert.equal(F.cleanStatementDesc(lines[2].memo), "Farmacia Teste");
  const card = F.parseCSV(fixture("nubank-cartao.csv"));
  const pc = F.detectCsvPreset(card);
  assert.equal(pc.key, "nubank_cartao");
  const cl = F.csvLines(card, pc.map);
  assert.deepEqual(cl.map(l => l.amount), [-1250, -2390, 95000, 1000]);   // purchases become money out
  const cctx = { ...impCtx, targetType: "cartao" };
  assert.deepEqual(cl.map(l => F.suggestImport(l, cctx).kind), ["despesa", "despesa", "ignorar", "estorno"]);
  assert.equal(F.suggestImport(cl[1], cctx).categoryId, "transporte");
  // a hand-mapped file: semicolons, Brazilian numbers, no header
  const own = F.parseCSV("05/11/2026;Mercado Bom;-1.234,56\n06/11/2026;Salario;3.000,00\n");
  assert.deepEqual(F.csvLines(own, { header: false, date: 0, desc: 1, amount: 2 }).map(l => l.amount), [-123456, 300000]);
  assert.equal(F.parseMoneyText("R$ (10,00)"), -1000);
  assert.equal(F.parseDateText("5/1/26"), "2026-01-05");
});

test("importar: já importado, já existe, previsto correspondente e lançamento gerado", () => {
  const s = F.parseOFX(fixture("extrato-conta.ofx"));
  const target = { accountId: "nu" };
  const padaria = s.lines[6], igreja = s.lines[3];
  const id = F.importId("nu", padaria);
  const txns = [
    txn({ id, kind: "despesa", accountId: "nu", amount: 650, date: "2026-11-24", desc: "x" }),
    txn({ id: "manual", kind: "despesa", accountId: "nu", amount: 2000, date: "2026-11-25", desc: "Pix para Ciclano Exemplo" }),
    txn({ id: "prev", kind: "despesa", accountId: "nu", amount: 800, date: "2026-11-15", status: "previsto", desc: "Dízimo" })
  ];
  assert.equal(F.importStatus(padaria, { id, txns, target, desc: "Pix para Padaria Pao Quente Ltda" }).status, "importado");
  assert.equal(F.importStatus(s.lines[8], { id: F.importId("nu", s.lines[8]), txns, target, desc: "Pix para Ciclano Exemplo" }).status, "existe");
  assert.deepEqual(F.importStatus(igreja, { id: F.importId("nu", igreja), txns, target, desc: "Pix para Igreja Sao Teste" }), { status: "previsto", matchId: "prev" });
  assert.equal(F.importStatus(s.lines[9], { id: F.importId("nu", s.lines[9]), txns, target, desc: "x" }).status, "novo");
  // a planned entry that an earlier import marked as paid counts as already imported
  const paid = [txn({ id: "prev", kind: "despesa", accountId: "nu", amount: 800, date: "2026-11-15", paidDate: "2026-11-13", desc: "Dízimo",
    importedFrom: { app: "extrato", ref: igreja.ref, matched: true } })];
  assert.equal(F.importStatus(igreja, { id: F.importId("nu", igreja), txns: paid, target, desc: "Pix para Igreja Sao Teste" }).status, "importado");
  // what gets saved
  const accounts = [...impCtx.accounts, { id: "rdb", name: "RDB Nubank", type: "investimento" }, { id: "mp", name: "Mercado Pago", type: "corrente" }];
  const meta = { format: "ofx", batch: "b1", file: "extrato.ofx" };
  const ap = F.importTxn({ line: s.lines[4], choice: { kind: "transferencia", counterpartId: "rdb" }, target, accounts, cards: impCtx.cards, meta });
  assert.deepEqual([ap.fromId, ap.toId, ap.amount, ap.subtype], ["nu", "rdb", 50000, "aplicacao"]);
  const own = F.importTxn({ line: s.lines[0], choice: { kind: "transferencia", counterpartId: "mp" }, target, accounts, cards: impCtx.cards, meta });
  assert.deepEqual([own.fromId, own.toId, own.amount], ["mp", "nu", 100000]);
  const fat = F.importTxn({ line: s.lines[1], choice: { kind: "pagamento_fatura", counterpartId: "roxo" }, target, accounts, cards: impCtx.cards, meta });
  assert.deepEqual([fat.kind, fat.fromId, fat.toId, fat.invoice], ["pagamento_fatura", "nu", "roxo", "2026-11"]);  // paid on 09/11: the invoice due 10/11
  const exp = F.importTxn({ line: padaria, choice: { kind: "despesa", categoryId: "alimentacao", desc: "Padaria" }, target, accounts, cards: impCtx.cards, meta });
  assert.deepEqual([exp.kind, exp.amount, exp.accountId, exp.categoryId, exp.desc, exp.importedFrom.batch, exp.importedFrom.ref], ["despesa", 650, "nu", "alimentacao", "Padaria", "b1", "teste-0007"]);
  // every saved entry is valid for the engine
  for (const t of [ap, own, fat, exp]) assert.equal(F.validateTxn(t, { accounts, cards: impCtx.cards }), null);
  // card: purchase goes to its invoice, credit to an estorno
  const buy = F.importTxn({ line: { date: "2026-11-05", amount: -1250, memo: "Padaria" }, choice: { kind: "despesa" }, target: { cardId: "roxo" }, accounts, cards: impCtx.cards, meta });
  assert.deepEqual([buy.kind, buy.cardId, buy.invoice, buy.amount], ["despesa", "roxo", "2026-12", 1250]);
});

test("a pagar: totais por dia, por semana (segunda a domingo) e por categoria", () => {
  assert.equal(F.weekStartIso("2026-12-07"), "2026-12-07");   // segunda
  assert.equal(F.weekStartIso("2026-12-13"), "2026-12-07");   // domingo fica na semana que começou na segunda
  assert.equal(F.weekStartIso("2027-01-01"), "2026-12-28");   // virada de ano
  assert.equal(F.addDaysIsoUTC("2026-12-28", 7), "2027-01-04");
  const items = [
    { type: "pagar", due: "2026-12-08", amount: 10000, txn: { categoryId: "luz" } },
    { type: "pagar", due: "2026-12-08", amount: 5000, txn: { categoryId: "agua" } },
    { type: "pagar", due: "2026-12-15", amount: 30000, invoice: { id: "x" } },
    { type: "pagar", due: "2026-12-16", amount: 2000, txn: { categoryId: "luz" } },
    { type: "pagar", due: "2026-12-17", amount: 1000, txn: {} },
    { type: "receber", due: "2026-12-10", amount: 300000, txn: { categoryId: "sal" } }
  ];
  assert.deepEqual(F.payablesByDay(items, "pagar"), { "2026-12-08": 15000, "2026-12-15": 30000, "2026-12-16": 2000, "2026-12-17": 1000 });
  assert.deepEqual(F.payablesByDay(items, "receber"), { "2026-12-10": 300000 });
  assert.deepEqual(F.payablesByWeek(items, "pagar", "2026-12-09", "2026-12-27"),
    [{ start: "2026-12-07", amount: 15000 }, { start: "2026-12-14", amount: 33000 }, { start: "2026-12-21", amount: 0 }]);
  assert.deepEqual(F.payablesByCategory(items, "pagar"), [
    { key: "fatura", amount: 30000, count: 1 }, { key: "luz", amount: 12000, count: 2 }, { key: "agua", amount: 5000, count: 1 }, { key: "", amount: 1000, count: 1 }]);
});

test("relatório completo: contas, investimentos, emprestei, dívidas, cartões e o que vence", () => {
  const today = "2026-12-10";
  const accounts = [
    acc("nu", "corrente", 150000), acc("poup", "poupanca", 50000), { ...acc("velha", "corrente", 0), status: "encerrada" },
    acc("cdb", "investimento", 200000), acc("joao", "receber", 0), acc("carro", "divida", -1200000),
    acc("hist", "externo", 999999), { ...acc("apagada", "corrente", 70000), deleted: true }
  ];
  const nuCard = { id: "c1", name: "Roxinho", closingDay: 3, dueDay: 10, limit: 500000 };
  const txns = [
    txn({ kind: "transferencia", fromId: "nu", toId: "joao", amount: 30000, date: "2026-12-01" }),
    txn({ kind: "transferencia", subtype: "recebimento_emprestimo", fromId: "joao", toId: "nu", amount: 30000, date: "2027-01-05", status: "previsto" }),
    txn({ kind: "transferencia", fromId: "nu", toId: "carro", amount: 100000, date: "2026-12-05" }),
    txn({ kind: "transferencia", fromId: "nu", toId: "carro", subtype: "pagamento_divida", amount: 100000, date: "2027-01-05", status: "previsto" }),
    txn({ kind: "transferencia", fromId: "nu", toId: "carro", subtype: "pagamento_divida", amount: 100000, date: "2026-12-20", status: "previsto" }),
    ...F.buildInstallments({ kind: "despesa", amount: 60000, date: "2026-12-04", categoryId: "compras" }, 3, nuCard, "g1"),
    txn({ kind: "despesa", accountId: "nu", amount: 8000, date: "2026-12-15", status: "previsto", categoryId: "luz" }),
    txn({ kind: "despesa", accountId: "nu", amount: 5000, date: "2026-12-12", status: "previsto", deleted: true })
  ];
  const p = F.financialPosition({ accounts, cards: [nuCard], txns, today, days: 30 });
  assert.deepEqual(p.cash.map(a => a.id), ["nu", "poup"], "conta encerrada sem saldo, apagada e histórico ficam de fora");
  assert.equal(p.totals.cash, 150000 - 30000 - 100000 + 50000);
  assert.equal(p.totals.invested, 200000);
  assert.equal(p.receivables[0].owed, 30000);
  assert.equal(p.receivables[0].plannedCount, 1);
  assert.equal(p.debts[0].owed, 1100000, "dívida em positivo, já descontado o que foi pago");
  assert.equal(p.debts[0].plannedCount, 2);
  assert.equal(p.debts[0].nextDue, "2026-12-20");
  assert.equal(p.debts[0].lastDue, "2027-01-05");
  const c = p.cards[0];
  assert.equal(c.debt, 60000, "parcelas futuras contam na dívida do cartão");
  assert.equal(c.available, 440000);
  assert.equal(c.current.id, "2027-01");
  assert.equal(c.current.open, 20000);
  assert.equal(c.future, 40000);
  assert.equal(p.totals.cards, 60000);
  assert.equal(p.worth.net, p.totals.cash + p.totals.invested + p.totals.receivable - p.totals.debts - p.totals.cards);
  // Próximos 30 dias (até 09/01): luz 15/12, parcela do carro 20/12 e 05/01, fatura de janeiro; a receber: João 05/01.
  assert.deepEqual(p.upcoming.filter(x => x.type === "pagar").map(x => x.due), ["2026-12-15", "2026-12-20", "2027-01-05"], "fatura de 10/01 fica fora dos 30 dias");
  assert.equal(p.totals.pay, 208000);
  assert.equal(p.totals.receive, 30000);
});

test("recorrência com mês final: não passa do último mês", () => {
  const rule = { id: "r1", day: 10, startMonth: "2027-01", endMonth: "2027-10", template: { kind: "receita", amount: 1295, desc: "Netflix" } };
  const occ = F.recurrenceOccurrences(rule, "2027-01", 12);
  assert.equal(occ.length, 10);
  assert.equal(occ[0].date, "2027-01-10");
  assert.equal(occ[9].date, "2027-10-10");
  assert.equal(F.recurrenceOccurrences({ ...rule, endMonth: undefined }, "2027-01", 12).length, 12, "sem mês final, segue repetindo");
});
