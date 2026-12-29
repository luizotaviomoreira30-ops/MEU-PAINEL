// Financial rules shared by Meu Financeiro, Meu Painel and the automated tests.
// Pure functions only: no Firebase, no DOM. Every amount is an integer number of cents.

/* ---------------- vocabulary ---------------- */
export const ACCOUNT_TYPES = {
  corrente: { label: "Conta corrente", group: "ativo" },
  poupanca: { label: "Poupança", group: "ativo" },
  dinheiro: { label: "Dinheiro em espécie", group: "ativo" },
  investimento: { label: "Investimentos", group: "ativo" },
  // Money lent to someone: it still belongs to you (asset), but it is not in any account yet.
  receber: { label: "Valores a receber (emprestei)", group: "ativo" },
  divida: { label: "Empréstimo / financiamento", group: "passivo" },
  externo: { label: "Histórico (fora do saldo)", group: "fora" }
};
export const KINDS = {
  receita: "Receita",
  despesa: "Despesa",
  transferencia: "Transferência",
  pagamento_fatura: "Pagamento de fatura",
  estorno: "Estorno",
  ajuste: "Ajuste de saldo",
  rendimento: "Rendimento"
};
export const STATUS = { efetivado: "Efetivado", previsto: "Previsto" };
export const DEFAULT_CATEGORIES = [
  ["salario", "Salário", "receita"], ["renda_extra", "Renda extra", "receita"], ["servicos", "Serviços", "receita"],
  ["rendimentos", "Rendimentos", "receita"], ["reembolsos", "Reembolsos", "receita"], ["outras_receitas", "Outras receitas", "receita"],
  ["moradia", "Moradia", "despesa"], ["alimentacao", "Alimentação", "despesa"], ["transporte", "Transporte", "despesa"],
  ["saude", "Saúde", "despesa"], ["educacao", "Educação", "despesa"], ["lazer", "Lazer", "despesa"],
  ["compras", "Compras pessoais", "despesa"], ["assinaturas", "Assinaturas", "despesa"], ["contas_casa", "Contas domésticas", "despesa"],
  ["impostos", "Impostos", "despesa"], ["dividas", "Dívidas", "despesa"], ["outros", "Outros", "despesa"]
].map(([id, name, kind], i) => ({ id, name, kind, order: i }));
export const BUDGET_LEVELS = [50, 75, 90, 100];

/* ---------------- money and dates ---------------- */
export const toCents = v => {
  const n = typeof v === "string" ? parseMoney(v) : Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};
export const fromCents = c => (Number(c) || 0) / 100;
// Accepts "45,90", "45.90", "1.234,56", "R$ 12" and "1234.5".
export function parseMoney(s) {
  let t = String(s ?? "").replace(/[R$\s ]/g, "");
  if (!t) return NaN;
  const neg = t.startsWith("-");
  t = t.replace(/^-/, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? (neg ? -1 : 1) * Math.round(n * 100) / 100 : NaN;
}
const pad = n => String(n).padStart(2, "0");
export const monthOf = iso => String(iso).slice(0, 7);
export const daysInMonth = mk => new Date(Number(mk.slice(0, 4)), Number(mk.slice(5, 7)), 0).getDate();
export function addMonths(mk, n) {
  const y = Number(mk.slice(0, 4)), m = Number(mk.slice(5, 7)) - 1 + n;
  const d = new Date(y, m, 1);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1);
}
export const dayIn = (mk, day) => mk + "-" + pad(Math.min(Math.max(1, Number(day) || 1), daysInMonth(mk)));
export function monthsBetween(from, to, max = 120) {
  const out = [];
  for (let m = from; m <= to && out.length < max; m = addMonths(m, 1)) out.push(m);
  return out;
}

/* ---------------- lifecycle ---------------- */
export const isLive = t => !!t && !t.deleted;
export const isRealized = t => isLive(t) && t.status === "efetivado";
// When money actually moved: the payment date if there is one, otherwise the movement date.
export const effectiveDate = t => t.paidDate || t.date;

export function validateTxn(t, { accounts = [], cards = [] } = {}) {
  if (!t || !KINDS[t.kind]) return "Escolha o tipo do lançamento.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date || "")) return "Informe a data.";
  if (t.kind === "ajuste") { if (!Number.isInteger(t.delta) || t.delta === 0) return "Informe a diferença do ajuste."; }
  else if (!Number.isInteger(t.amount) || t.amount <= 0) return "O valor precisa ser maior que zero.";
  if (!STATUS[t.status]) return "Escolha se o lançamento já foi efetivado ou é previsto.";
  const acc = id => accounts.some(a => a.id === id), card = id => cards.some(c => c.id === id);
  if (t.kind === "transferencia") {
    if (!t.fromId || !t.toId) return "Escolha as contas de origem e de destino.";
    if (t.fromId === t.toId) return "A origem e o destino precisam ser contas diferentes.";
    if (accounts.length && (!acc(t.fromId) || !acc(t.toId))) return "Conta de origem ou destino não encontrada.";
  } else if (t.kind === "pagamento_fatura") {
    if (!t.fromId || !t.toId) return "Escolha a conta que paga e o cartão.";
    if (!/^\d{4}-\d{2}$/.test(t.invoice || "")) return "Informe a fatura que está sendo paga.";
    if (cards.length && !card(t.toId)) return "Cartão não encontrado.";
  } else if (t.kind === "despesa" || t.kind === "estorno") {
    if (!t.accountId && !t.cardId) return "Escolha a conta ou o cartão.";
    if (t.accountId && t.cardId) return "Escolha conta ou cartão, não os dois.";
    if (t.cardId && !/^\d{4}-\d{2}$/.test(t.invoice || "")) return "Compra no cartão precisa da fatura.";
  } else if (!t.accountId) return "Escolha a conta.";
  return null;
}

/* ---------------- account balances ---------------- */
// What a realized transaction does to each account, in cents ("asset sign": money you have).
export function accountEffects(t) {
  if (!isRealized(t)) return [];
  const a = t.amount;
  switch (t.kind) {
    case "receita": case "rendimento": return t.accountId ? [[t.accountId, a]] : [];
    case "despesa": return t.accountId ? [[t.accountId, -a]] : [];
    case "estorno": return t.accountId ? [[t.accountId, a]] : [];
    case "ajuste": return t.accountId ? [[t.accountId, t.delta]] : [];
    case "transferencia": return [[t.fromId, -a], [t.toId, a]];
    case "pagamento_fatura": return [[t.fromId, -a]];
    default: return [];
  }
}
// Opening balance is stored in asset sign: a loan of R$ 10.000 is opening -1000000.
export function accountBalance(account, txns, upTo = null) {
  let bal = Number(account.opening) || 0;
  for (const t of txns) {
    if (upTo && effectiveDate(t) > upTo) continue;
    for (const [id, d] of accountEffects(t)) if (id === account.id) bal += d;
  }
  return bal;
}
export function balances(accounts, txns, upTo = null) {
  const out = Object.fromEntries(accounts.map(a => [a.id, Number(a.opening) || 0]));
  for (const t of txns) {
    if (upTo && effectiveDate(t) > upTo) continue;
    for (const [id, d] of accountEffects(t)) if (id in out) out[id] += d;
  }
  return out;
}
export const accountGroup = a => (ACCOUNT_TYPES[a.type] || ACCOUNT_TYPES.corrente).group;
// Accounts whose balance is money you can spend now (what "Saldo das contas" adds up).
export const CASH_TYPES = ["corrente", "poupanca", "dinheiro"];
export const isCashAccount = a => CASH_TYPES.includes(a.type);
// What a transfer between two of your accounts means, from their types.
export function transferSubtype(from, to) {
  if (to && to.type === "investimento") return "aplicacao";
  if (from && from.type === "investimento") return "resgate";
  if (to && to.type === "divida") return "pagamento_divida";
  if (from && from.type === "divida") return "emprestimo";
  if (to && to.type === "receber") return "emprestimo_concedido";
  if (from && from.type === "receber") return "recebimento_emprestimo";
  return null;
}

/* ---------------- credit cards and invoices ---------------- */
// An invoice is named by its due month. A purchase on or after the closing day goes to the next one.
export function invoiceFor(dateIso, closingDay, dueDay) {
  const mk = monthOf(dateIso), day = Number(dateIso.slice(8, 10));
  const closeMonth = day >= Number(closingDay) ? addMonths(mk, 1) : mk;
  return Number(dueDay) > Number(closingDay) ? closeMonth : addMonths(closeMonth, 1);
}
export function invoiceDates(invoiceId, closingDay, dueDay) {
  const due = dayIn(invoiceId, dueDay);
  const closeMonth = Number(dueDay) > Number(closingDay) ? invoiceId : addMonths(invoiceId, -1);
  return { closing: dayIn(closeMonth, closingDay), due };
}
// What a transaction does to a card's debt (positive = you owe more).
export function cardEffect(t, cardId) {
  if (!isRealized(t)) return 0;
  if (t.kind === "despesa" && t.cardId === cardId) return t.amount;
  if (t.kind === "estorno" && t.cardId === cardId) return -t.amount;
  if (t.kind === "pagamento_fatura" && t.toId === cardId) return -t.amount;
  return 0;
}
export function cardDebt(card, txns, upTo = null) {
  let debt = 0;
  for (const t of txns) {
    if (upTo && effectiveDate(t) > upTo) continue;
    debt += cardEffect(t, card.id);
  }
  return debt;
}
export function cardLimit(card, txns) {
  const used = Math.max(0, cardDebt(card, txns));
  const limit = Number(card.limit) || 0;
  return { limit, used, available: limit - used };
}
export function invoiceSummary(card, txns, invoiceId, today) {
  const items = txns.filter(t => isLive(t) && t.cardId === card.id && t.invoice === invoiceId && (t.kind === "despesa" || t.kind === "estorno"));
  const payments = txns.filter(t => isRealized(t) && t.kind === "pagamento_fatura" && t.toId === card.id && t.invoice === invoiceId);
  const total = items.filter(isRealized).reduce((s, t) => s + (t.kind === "estorno" ? -t.amount : t.amount), 0);
  const paid = payments.reduce((s, t) => s + t.amount, 0);
  const open = total - paid;
  const { closing, due } = invoiceDates(invoiceId, card.closingDay, card.dueDay);
  let status;
  if (today < closing) status = "aberta";
  else if (total <= 0 && paid === 0) status = "sem_valor";
  else if (open <= 0) status = "paga";
  else if (today > due) status = "vencida";
  else status = paid > 0 ? "parcial" : "fechada";
  return { id: invoiceId, cardId: card.id, items, payments, total, paid, open, closing, due, status };
}
export const INVOICE_STATUS = { aberta: "Aberta", fechada: "Fechada", parcial: "Paga em parte", paga: "Paga", vencida: "Vencida", sem_valor: "Sem lançamentos" };
// Invoices that have any item or payment, plus the current one.
export function cardInvoiceIds(card, txns, today) {
  const ids = new Set([invoiceFor(today, card.closingDay, card.dueDay)]);
  for (const t of txns) {
    if (!isLive(t)) continue;
    if ((t.cardId === card.id || (t.kind === "pagamento_fatura" && t.toId === card.id)) && t.invoice) ids.add(t.invoice);
  }
  return [...ids].sort();
}

/* ---------------- bills to pay and to receive ---------------- */
// Planned entries and card invoices with something left to pay, by due date.
// Overdue = due before today and still not paid. Transfers between your own accounts are not bills;
// a planned payment to a debt account is.
export function payables(txns, cards, today, { from = "0000-01-01", to = "9999-12-31" } = {}) {
  const out = [];
  for (const t of txns) {
    if (!isLive(t) || t.status !== "previsto" || t.cardId) continue;
    const type = t.kind === "receita" || t.kind === "rendimento" || (t.kind === "transferencia" && t.subtype === "recebimento_emprestimo") ? "receber"
      : t.kind === "despesa" || (t.kind === "transferencia" && t.subtype === "pagamento_divida") ? "pagar" : null;
    if (!type) continue;
    const due = t.dueDate || t.date;
    if (due < from || due > to) continue;
    out.push({ key: "t:" + t.id, type, due, amount: t.amount, overdue: due < today, txn: t });
  }
  for (const c of cards) {
    for (const id of cardInvoiceIds(c, txns, today)) {
      const inv = invoiceSummary(c, txns, id, today);
      if (inv.open <= 0 || inv.due < from || inv.due > to) continue;
      out.push({ key: "f:" + c.id + ":" + id, type: "pagar", due: inv.due, amount: inv.open, overdue: inv.due < today, invoice: inv, card: c });
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.type.localeCompare(b.type));
}
/* ---------------- bills dashboard ---------------- */
// Monday of the week of a date (AAAA-MM-DD), and a date n days later. Pure date math, no time zone.
export function weekStartIso(iso) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  return d.toISOString().slice(0, 10);
}
export function addDaysIsoUTC(iso, n) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// Totals of one type ("pagar" or "receber") by due date: { "2026-12-10": cents }.
export function payablesByDay(items, type) {
  const out = {};
  for (const x of items) if (x.type === type) out[x.due] = (out[x.due] || 0) + x.amount;
  return out;
}
// Totals by week (Monday start) for every week from `from` to `to`, empty weeks included: [{ start, amount }].
export function payablesByWeek(items, type, from, to) {
  const out = [];
  for (let w = weekStartIso(from); w <= to; w = addDaysIsoUTC(w, 7)) out.push({ start: w, amount: 0 });
  for (const x of items) {
    if (x.type !== type) continue;
    const slot = out.find(o => o.start === weekStartIso(x.due));
    if (slot) slot.amount += x.amount;
  }
  return out;
}
// Totals by category, largest first. Card invoices are one group ("fatura"); no category is "".
export function payablesByCategory(items, type) {
  const map = new Map();
  for (const x of items) {
    if (x.type !== type) continue;
    const key = x.invoice ? "fatura" : (x.txn && x.txn.categoryId) || "";
    const cur = map.get(key) || { key, amount: 0, count: 0 };
    cur.amount += x.amount; cur.count++;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount || a.key.localeCompare(b.key));
}

/* ---------------- money lent to someone ---------------- */
// How a payment received from someone who owes you is applied. Up to what is owed, it pays the planned
// repayments in date order (a fully covered one is marked as received, a partly covered one is reduced) and
// the rest lowers the debt; anything above what was owed is extra income (interest, a tip).
// When nothing is left to receive, planned repayments still open are cancelled.
// pending: planned repayments [{ id, amount, date }]. Returns what to change; nothing is written here.
export function applyReceipt({ amount, owed, pending = [] }) {
  const principal = Math.max(0, Math.min(amount, Math.max(0, owed)));
  const settle = [], reduce = [];
  let left = principal, settled = 0;
  const open = [...pending].sort((a, b) => a.date.localeCompare(b.date));
  for (const p of open) {
    if (left <= 0) break;
    if (left >= p.amount) { settle.push(p.id); left -= p.amount; settled += p.amount; }
    else { reduce.push({ id: p.id, amount: p.amount - left }); left = 0; }
  }
  const remaining = Math.max(0, owed - principal);
  let cancel = [];
  if (remaining === 0) { cancel = open.filter(p => !settle.includes(p.id)).map(p => p.id); reduce.length = 0; }
  return { settle, reduce, cancel, transfer: principal - settled, extra: amount - principal, remaining };
}

export function payablesTotals(items) {
  const sum = (type, overdue) => items.filter(x => x.type === type && (overdue == null || x.overdue === overdue)).reduce((s, x) => s + x.amount, 0);
  return { pay: sum("pagar"), receive: sum("receber"), payLate: sum("pagar", true), receiveLate: sum("receber", true) };
}

/* ---------------- installments ---------------- */
export function splitInstallments(totalCents, n) {
  const part = Math.floor(totalCents / n);
  return Array.from({ length: n }, (_, i) => part + (i === 0 ? totalCents - part * n : 0));
}
// One transaction per installment: all keep the purchase date (expense recognized at purchase),
// each one lands on its own invoice.
export function buildInstallments(base, n, card, group) {
  const first = invoiceFor(base.date, card.closingDay, card.dueDay);
  return splitInstallments(base.amount, n).map((amount, i) => ({
    ...base, amount, cardId: card.id, accountId: null, status: "efetivado",
    invoice: addMonths(first, i),
    installment: n > 1 ? { group, n: i + 1, of: n, total: base.amount } : null
  }));
}

/* ---------------- monthly results ---------------- */
// Income and expenses by movement date. Transfers, invoice payments and adjustments never count.
export function monthSummary(txns, mk, { includePlanned = false } = {}) {
  let income = 0, yields = 0, expense = 0, refunds = 0, plannedIncome = 0, plannedExpense = 0;
  const byCategory = {};
  for (const t of txns) {
    if (!isLive(t) || monthOf(t.date) !== mk) continue;
    const realized = t.status === "efetivado";
    if (!realized && !includePlanned) {
      if (t.kind === "receita") plannedIncome += t.amount;
      if (t.kind === "despesa") plannedExpense += t.amount;
      continue;
    }
    if (t.kind === "receita") income += t.amount;
    else if (t.kind === "rendimento") yields += t.amount;
    else if (t.kind === "despesa") { expense += t.amount; byCategory[t.categoryId || "outros"] = (byCategory[t.categoryId || "outros"] || 0) + t.amount; }
    else if (t.kind === "estorno") { refunds += t.amount; byCategory[t.categoryId || "outros"] = (byCategory[t.categoryId || "outros"] || 0) - t.amount; }
  }
  const netExpense = expense - refunds;
  return { month: mk, income, yields, expense: netExpense, grossExpense: expense, refunds, result: income + yields - netExpense, byCategory, plannedIncome, plannedExpense };
}

/* ---------------- net worth ---------------- */
export function netWorth(accounts, cards, txns, upTo = null, otherAssets = []) {
  const bal = balances(accounts.filter(a => accountGroup(a) !== "fora"), txns, upTo);
  let assets = 0, liabilities = 0, invested = 0, cash = 0, receivable = 0;
  for (const a of accounts) {
    const g = accountGroup(a);
    if (g === "fora" || a.status === "encerrada" && !bal[a.id]) continue;
    const b = bal[a.id] || 0;
    if (g === "passivo") liabilities += -b;
    else if (b >= 0) { assets += b; if (a.type === "investimento") invested += b; else if (a.type === "receber") receivable += b; else cash += b; }
    else liabilities += -b;   // an overdrawn account is money owed
  }
  let cardsDebt = 0;
  for (const c of cards) cardsDebt += Math.max(0, cardDebt(c, txns, upTo));
  liabilities += cardsDebt;
  const other = otherAssets.reduce((s, x) => s + (Number(x.value) || 0), 0);
  assets += other;
  return { assets, liabilities, net: assets - liabilities, invested, cash, receivable, cardsDebt, otherAssets: other };
}

/* ---------------- full position report ---------------- */
// Everything you have and owe on a date: accounts, investments, money lent, loans, cards and
// what falls due in the next days. Planned entries are estimates; balances count only what happened.
export function financialPosition({ accounts = [], cards = [], txns = [], today, days = 30 }) {
  const live = txns.filter(isLive);
  const accs = accounts.filter(a => !a.deleted && accountGroup(a) !== "fora");
  const bal = balances(accs, live, today);
  const keep = a => a.status !== "encerrada" || bal[a.id];
  const typeLabel = a => (ACCOUNT_TYPES[a.type] || ACCOUNT_TYPES.corrente).label;
  const planned = pred => live.filter(t => t.kind === "transferencia" && t.status === "previsto" && pred(t))
    .sort((x, y) => (x.dueDate || x.date).localeCompare(y.dueDate || y.date));
  const plan = list => ({ plannedCount: list.length, plannedTotal: list.reduce((s, t) => s + t.amount, 0),
    nextDue: list.length ? list[0].dueDate || list[0].date : null, nextAmount: list.length ? list[0].amount : 0,
    lastDue: list.length ? list[list.length - 1].dueDate || list[list.length - 1].date : null });
  const row = a => ({ id: a.id, name: a.name || "", institution: a.institution || "", type: a.type, typeLabel: typeLabel(a), status: a.status || "ativa", balance: bal[a.id] || 0 });
  const byName = (x, y) => x.name.localeCompare(y.name, "pt-BR");

  const cash = accs.filter(a => isCashAccount(a) && keep(a)).map(row).sort(byName);
  const investments = accs.filter(a => a.type === "investimento" && keep(a)).map(row).sort(byName);
  const receivables = accs.filter(a => a.type === "receber" && keep(a)).map(a => ({ ...row(a), owed: bal[a.id] || 0, ...plan(planned(t => t.fromId === a.id)) }))
    .filter(r => r.owed || r.plannedCount).sort(byName);
  const debts = accs.filter(a => a.type === "divida" && keep(a)).map(a => ({ ...row(a), owed: -(bal[a.id] || 0), ...plan(planned(t => t.toId === a.id)) }))
    .filter(r => r.owed || r.plannedCount).sort(byName);

  const cardRows = cards.filter(c => !c.deleted).map(c => {
    const debt = Math.max(0, cardDebt(c, live, today));
    const { limit } = cardLimit(c, live);
    const currentId = invoiceFor(today, c.closingDay, c.dueDay);
    const invs = cardInvoiceIds(c, live, today).map(id => invoiceSummary(c, live, id, today)).filter(i => i.open > 0);
    const current = invoiceSummary(c, live, currentId, today);
    const sum = f => invs.filter(f).reduce((s, i) => s + i.open, 0);
    const next = invs.filter(i => i.status !== "aberta" || i.id === currentId).sort((x, y) => x.due.localeCompare(y.due))[0] || null;
    return { id: c.id, name: c.name || "", institution: c.institution || "", status: c.status || "ativo", limit, used: debt, available: limit - debt, debt,
      current: { id: currentId, open: Math.max(0, current.open), due: current.due, status: current.status },
      next: next ? { id: next.id, open: next.open, due: next.due, status: next.status } : null,
      overdue: sum(i => i.status === "vencida"), future: sum(i => i.id > currentId) };
  }).filter(c => c.status !== "cancelado" || c.debt).sort(byName);

  const to = addDaysIsoUTC(today, days);
  const upcoming = payables(live, cards.filter(c => !c.deleted), today, { to });
  const total = list => list.reduce((s, r) => s + r.balance, 0);
  const worth = netWorth(accs, cards.filter(c => !c.deleted), live, today);
  return {
    asOf: today, days, worth,
    totals: { cash: total(cash), invested: total(investments), receivable: receivables.reduce((s, r) => s + r.owed, 0),
      debts: debts.reduce((s, r) => s + r.owed, 0), cards: cardRows.reduce((s, c) => s + c.debt, 0),
      cardLimit: cardRows.reduce((s, c) => s + c.limit, 0), ...payablesTotals(upcoming) },
    cash, investments, receivables, debts, cards: cardRows, upcoming
  };
}

/* ---------------- recurring entries ---------------- */
// Deterministic ids make generation idempotent: the same month never produces two entries.
export const occurrenceId = (ruleId, mk) => ruleId + "_" + mk;
export function recurrenceOccurrences(rule, fromMk, count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const mk = addMonths(fromMk, i);
    if (rule.startMonth && mk < rule.startMonth) continue;
    if (rule.endMonth && mk > rule.endMonth) break;
    out.push({ ...rule.template, id: occurrenceId(rule.id, mk), date: dayIn(mk, rule.day), status: "previsto",
      recurrence: { ruleId: rule.id, period: mk } });
  }
  return out;
}
export function missingOccurrences(rule, existingIds, fromMk, count) {
  const have = existingIds instanceof Set ? existingIds : new Set(existingIds);
  return recurrenceOccurrences(rule, fromMk, count).filter(o => !have.has(o.id));
}

/* ---------------- budget ---------------- */
export function budgetStatus(limit, spent) {
  const pct = limit > 0 ? Math.round(spent / limit * 100) : 0;
  const level = [...BUDGET_LEVELS].reverse().find(l => pct >= l) || 0;
  return { limit, spent, remaining: limit - spent, pct, level };
}

/* ---------------- planning ---------------- */
// Expected movements in a window: planned entries plus open card invoices, by due date.
export function upcoming(txns, cards, fromIso, toIso, today) {
  const list = [];
  for (const t of txns) {
    if (!isLive(t) || t.status !== "previsto" || t.cardId) continue;
    const when = t.dueDate || t.date;
    if (when >= fromIso && when <= toIso) list.push({ type: t.kind === "receita" || t.kind === "rendimento" ? "receber" : "pagar", date: when, amount: t.amount, txn: t });
  }
  for (const c of cards) {
    for (const id of cardInvoiceIds(c, txns, today)) {
      const inv = invoiceSummary(c, txns, id, today);
      if (inv.open > 0 && inv.due >= fromIso && inv.due <= toIso) list.push({ type: "pagar", date: inv.due, amount: inv.open, invoice: inv, card: c });
    }
  }
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

/* ---------------- audit trail ---------------- */
export function auditEntry(action, entity, entityId, before, after, at) {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  const changed = [...keys].filter(k => JSON.stringify((before || {})[k]) !== JSON.stringify((after || {})[k]));
  return { action, entity, entityId, at, changed, before: before || null, after: after || null };
}

/* ---------------- checks used by the insights ---------------- */
// Same amount, same account or card, dates up to a day apart and the same first word.
export function possibleDuplicates(txns) {
  const live = txns.filter(t => isLive(t) && (t.kind === "despesa" || t.kind === "receita"));
  const key = t => (t.desc || "").trim().toLowerCase().split(/\s+/)[0] || "";
  const out = [];
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j];
    if (a.amount !== b.amount || a.kind !== b.kind || (a.accountId || a.cardId) !== (b.accountId || b.cardId)) continue;
    if (a.installment && b.installment && a.installment.group === b.installment.group) continue;
    if (a.recurrence && b.recurrence && a.recurrence.ruleId === b.recurrence.ruleId) continue;
    const gap = Math.abs((Date.parse(a.date) - Date.parse(b.date)) / 86400000);
    if (gap <= 1 && key(a) === key(b)) out.push([a, b]);
  }
  return out;
}

/* ---------------- trial balance (balancete de verificação) ---------------- */
// Every transaction becomes a debit and a credit of the same value. Accounts and cards always move on the day the
// money moved (paidDate or date, the same date the Contas screen uses), so their balances match that screen.
// Income and expense lines follow the chosen basis: "competencia" (the transaction date) or "caixa" (the payment
// date). Under "competencia", something paid on another day passes through a "pendentes" line in between.
// Amounts are cents; balances are debit-positive (an asset with money is positive, a debt is negative).
const TB_CASH = new Set(["corrente", "poupanca", "dinheiro"]);
function tbLegs(t, accById) {
  const acc = id => { if (!id) return null; const a = accById[id]; return a && accountGroup(a) === "fora" ? "pl:externo" : "acc:" + id; };
  const card = id => id ? "card:" + id : null;
  const cat = (prefix, id) => prefix + (id || "none");
  switch (t.kind) {
    case "despesa": return { debit: cat("desp:", t.categoryId), credit: t.cardId ? card(t.cardId) : acc(t.accountId), amount: t.amount, nominal: "debit" };
    case "estorno": return { debit: t.cardId ? card(t.cardId) : acc(t.accountId), credit: cat("desp:", t.categoryId), amount: t.amount, nominal: "credit" };
    case "receita": return { debit: acc(t.accountId), credit: cat("rec:", t.categoryId), amount: t.amount, nominal: "credit" };
    case "rendimento": return { debit: acc(t.accountId), credit: cat("rec:", t.categoryId || "rendimentos"), amount: t.amount, nominal: "credit" };
    case "transferencia": return { debit: acc(t.toId), credit: acc(t.fromId), amount: t.amount };
    case "pagamento_fatura": return { debit: card(t.toId), credit: acc(t.fromId), amount: t.amount };
    case "ajuste": return t.delta >= 0 ? { debit: acc(t.accountId), credit: "pl:ajustes", amount: t.delta } : { debit: "pl:ajustes", credit: acc(t.accountId), amount: -t.delta };
    default: return null;
  }
}
// The dated debit/credit entries of one transaction, or null when it does not take part.
export function tbEntries(t, { accById = {}, basis = "competencia", includePlanned = false } = {}) {
  if (!isLive(t) || (t.status !== "efetivado" && !(includePlanned && t.status === "previsto"))) return null;
  const legs = tbLegs(t, accById);
  if (!legs || !(legs.amount > 0)) return null;
  const cashDate = t.status === "previsto" ? (t.dueDate || t.date) : (t.paidDate || t.date);
  const nomDate = basis === "caixa" ? cashDate : t.date;
  const { debit, credit, amount, nominal } = legs;
  const out = [];
  const post = (date, key, d, c) => { if (key) out.push({ date, key, debit: d, credit: c, txn: t }); };
  if (nominal && nomDate !== cashDate) {
    // Recognized on one day, paid on another: the difference waits in "pendentes".
    const bridge = nominal === "debit" ? "pend:pagar" : "pend:receber";
    if (nominal === "debit") { post(nomDate, debit, amount, 0); post(nomDate, bridge, 0, amount); post(cashDate, bridge, amount, 0); post(cashDate, credit, 0, amount); }
    else { post(nomDate, bridge, amount, 0); post(nomDate, credit, 0, amount); post(cashDate, debit, amount, 0); post(cashDate, bridge, 0, amount); }
  } else { post(cashDate, debit, amount, 0); post(cashDate, credit, 0, amount); }
  return { entries: out, broken: !debit || !credit };
}

export function trialBalance({ accounts = [], cards = [], categories = [], txns = [], from, to, basis = "competencia", includePlanned = false }) {
  const accById = Object.fromEntries(accounts.map(a => [a.id, a]));
  const prev = {}, mov = {}, entries = [], problems = [];
  const add = (obj, k, v) => { obj[k] = (obj[k] || 0) + v; };
  for (const a of accounts) if (!a.deleted && accountGroup(a) !== "fora") add(prev, "acc:" + a.id, Number(a.opening) || 0);
  for (const t of txns) {
    const r = tbEntries(t, { accById, basis, includePlanned });
    if (!r) continue;
    if (r.broken) problems.push(t);
    for (const e of r.entries) {
      if (e.date > to) continue;
      if (e.date < from) add(prev, e.key, e.debit - e.credit);
      else { entries.push(e); const m = mov[e.key] || (mov[e.key] = { debit: 0, credit: 0 }); m.debit += e.debit; m.credit += e.credit; }
    }
  }
  // Results and equity movements of earlier periods are already inside the equity at the start.
  const isReal = k => k.startsWith("acc:") || k.startsWith("card:") || k.startsWith("pend:");
  let start = 0;
  for (const [k, v] of Object.entries(prev)) { if (isReal(k)) start += v; else delete prev[k]; }
  prev["pl:inicio"] = -start;

  const leaf = (key, name) => {
    const p = prev[key] || 0, m = mov[key] || { debit: 0, credit: 0 };
    return { type: "leaf", key, name, prev: p, debit: m.debit, credit: m.credit, cur: p + m.debit - m.credit };
  };
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.name).localeCompare(String(b.name));
  const keysSeen = new Set([...Object.keys(prev), ...Object.keys(mov)]);
  const accLeaves = filter => accounts.filter(a => filter(a) && (!a.deleted || keysSeen.has("acc:" + a.id))).sort(byOrder).map(a => leaf("acc:" + a.id, a.name));
  // Ids that no longer exist still show, so nothing disappears from the totals.
  const orphanAcc = [...keysSeen].filter(k => k.startsWith("acc:") && !accById[k.slice(4)]).map(k => leaf(k, "Conta removida"));
  const cardLeaves = [...cards.filter(c => !c.deleted || keysSeen.has("card:" + c.id)).sort(byOrder).map(c => leaf("card:" + c.id, c.name)),
    ...[...keysSeen].filter(k => k.startsWith("card:") && !cards.some(c => "card:" + c.id === k)).map(k => leaf(k, "Cartão removido"))];
  const catLeaves = (prefix, kind) => {
    const known = categories.filter(c => c.kind === kind && (!c.deleted || keysSeen.has(prefix + c.id))).sort(byOrder);
    const ids = new Set(known.map(c => prefix + c.id));
    const extra = [...keysSeen].filter(k => k.startsWith(prefix) && !ids.has(k)).sort().map(k => {
      const c = categories.find(x => prefix + x.id === k);
      return { key: k, name: c ? c.name : k === prefix + "none" ? "Sem categoria" : "Categoria removida" };
    });
    return [...known.map(c => ({ key: prefix + c.id, name: c.name })), ...extra].map(x => leaf(x.key, x.name));
  };
  const sub = (code, name, leaves) => ({ type: "sub", code, name, leaves: leaves.map((l, i) => ({ ...l, code: code + "." + String(i + 1).padStart(2, "0") })) });
  const plain = (code, leaves) => leaves.map((l, i) => ({ ...l, code: code + "." + (i + 1) }));
  const groups = [
    { code: "1", name: "Ativo", subs: [
      sub("1.1", "Disponível", [...accLeaves(a => TB_CASH.has(a.type)), ...orphanAcc]),
      sub("1.2", "Investimentos", accLeaves(a => a.type === "investimento")),
      sub("1.3", "Valores a receber", accLeaves(a => a.type === "receber")),
      sub("1.4", "Recebimentos pendentes", keysSeen.has("pend:receber") ? [leaf("pend:receber", "A receber de lançamentos já reconhecidos")] : [])] },
    { code: "2", name: "Passivo", subs: [
      sub("2.1", "Cartões de crédito", cardLeaves),
      sub("2.2", "Empréstimos e financiamentos", accLeaves(a => a.type === "divida")),
      sub("2.3", "Pagamentos pendentes", keysSeen.has("pend:pagar") ? [leaf("pend:pagar", "A pagar de lançamentos já reconhecidos")] : [])] },
    { code: "3", name: "Patrimônio líquido", leaves: plain("3", [leaf("pl:inicio", "Patrimônio no início do período"), leaf("pl:ajustes", "Ajustes de saldo"),
      ...(keysSeen.has("pl:externo") ? [leaf("pl:externo", "Movimentos fora do saldo (histórico)")] : [])]) },
    { code: "4", name: "Receitas", leaves: plain("4", catLeaves("rec:", "receita")) },
    { code: "5", name: "Despesas", leaves: plain("5", catLeaves("desp:", "despesa")) }
  ];
  const sum = rows => rows.reduce((a, r) => ({ prev: a.prev + r.prev, debit: a.debit + r.debit, credit: a.credit + r.credit, cur: a.cur + r.cur }), { prev: 0, debit: 0, credit: 0, cur: 0 });
  const lines = [];
  for (const g of groups) {
    const subs = (g.subs || []).filter(s => s.leaves.length).map(s => ({ ...s, ...sum(s.leaves) }));
    const leaves = g.leaves || [];
    lines.push({ type: "group", code: g.code, name: g.name, level: 1, ...sum([...subs, ...leaves]) });
    for (const s of subs) { lines.push({ type: "sub", code: s.code, name: s.name, level: 2, prev: s.prev, debit: s.debit, credit: s.credit, cur: s.cur }); for (const l of s.leaves) lines.push({ ...l, level: 3 }); }
    for (const l of leaves) lines.push({ ...l, level: 2 });
  }
  const leafLines = lines.filter(l => l.type === "leaf");
  const total = k => leafLines.reduce((a, l) => a + l[k], 0);
  const nominalCur = leafLines.filter(l => l.key.startsWith("rec:") || l.key.startsWith("desp:")).reduce((a, l) => a + l.cur, 0);
  const equityCur = leafLines.filter(l => l.key.startsWith("pl:")).reduce((a, l) => a + l.cur, 0);
  const realCur = leafLines.filter(l => isReal(l.key)).reduce((a, l) => a + l.cur, 0);
  const result = -nominalCur;
  return {
    from, to, basis, includePlanned, lines, entries, problems,
    totals: { debit: total("debit"), credit: total("credit"),
      debitBalances: leafLines.reduce((a, l) => a + Math.max(0, l.cur), 0), creditBalances: leafLines.reduce((a, l) => a + Math.max(0, -l.cur), 0) },
    equityStart: start, result,
    equityEnd: -equityCur + result,       // from the equity side
    assetsMinusLiabilities: realCur,      // from the balance-sheet side: both must be equal
    balanced: total("debit") === total("credit") && -equityCur + result === realCur
  };
}
// The ledger of one line: what came in and out in the period, with the running balance.
export function ledgerOf(tb, key) {
  const line = tb.lines.find(l => l.key === key);
  let bal = line ? line.prev : 0;
  const rows = tb.entries.filter(e => e.key === key)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.txn.createdAt || 0) - (b.txn.createdAt || 0))
    .map(e => { bal += e.debit - e.credit; return { date: e.date, txn: e.txn, debit: e.debit, credit: e.credit, balance: bal }; });
  return { prev: line ? line.prev : 0, rows, cur: bal };
}

/* ---------------- bank statements: OFX and CSV ---------------- */
// Everything here only reads files and suggests; nothing is saved until the person confirms the preview.
// A statement line: { ref, date, amount, memo } with amount in cents, positive = money in (or a card credit).
const sNorm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
export function hashText(s) {
  let h = 0x811c9dc5;
  for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
const unEntity = s => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const ofxTag = (block, tag) => { const m = block.match(new RegExp("<" + tag + ">([^<\\r\\n]*)", "i")); return m ? unEntity(m[1].trim()) : ""; };
const ofxDate = v => /^\d{8}/.test(v) ? v.slice(0, 4) + "-" + v.slice(4, 6) + "-" + v.slice(6, 8) : "";
const textCents = s => { const n = parseFloat(String(s).replace(/\s/g, "").replace(",", ".")); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
// Same date, value and text in the same file get a sequence number, so their ids stay different and stable.
function withSeq(lines) {
  const seen = {};
  return lines.map(l => { const k = l.date + "|" + l.amount + "|" + sNorm(l.memo); seen[k] = (seen[k] || 0) + 1; return { ...l, seq: seen[k] }; });
}
// OFX 1.x (SGML, as Brazilian banks export it, with or without closing tags) and OFX 2 (XML).
export function parseOFX(text) {
  const t = String(text || "");
  if (!/<OFX>/i.test(t)) throw new Error("Arquivo não parece ser OFX.");
  const card = /<CCSTMTRS>/i.test(t);
  const blocks = [...t.matchAll(/<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi)].map(m => m[1]);
  const lines = blocks.map(b => ({ ref: ofxTag(b, "FITID"), date: ofxDate(ofxTag(b, "DTPOSTED")), amount: textCents(ofxTag(b, "TRNAMT")),
    memo: ofxTag(b, "MEMO") || ofxTag(b, "NAME"), type: ofxTag(b, "TRNTYPE") })).filter(l => l.date && Number.isFinite(l.amount) && l.amount !== 0);
  const ledger = (t.match(/<LEDGERBAL>([\s\S]*?)(?=<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>|<\/CCSTMTRS>)/i) || [])[1] || "";
  const bal = ledger ? { amount: textCents(ofxTag(ledger, "BALAMT")), date: ofxDate(ofxTag(ledger, "DTASOF")) } : null;
  return { format: "ofx", card, bank: ofxTag(t, "ORG"), start: ofxDate(ofxTag(t, "DTSTART")), end: ofxDate(ofxTag(t, "DTEND")),
    balance: bal && Number.isFinite(bal.amount) && bal.date ? bal : null, lines: withSeq(lines) };
}

// CSV with , ; or tab, quotes allowed.
export function parseCSV(text) {
  const src = String(text || "").replace(/^﻿/, "");
  const first = src.split(/\r?\n/).find(l => l.trim()) || "";
  const delim = [";", "\t", ","].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && src[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(x => x.trim())).filter(r => r.some(Boolean));
}
// "1.234,56", "-12.34", "R$ 10,00", "(10,00)" -> cents
export function parseMoneyText(s) {
  let v = String(s || "").replace(/R\$|\s/g, "");
  const neg = /^\(.*\)$/.test(v) || /^-/.test(v) || /-$/.test(v);
  v = v.replace(/[()\-+]/g, "");
  if (/,\d{1,2}$/.test(v)) v = v.replace(/\./g, "").replace(",", ".");
  else v = v.replace(/,/g, "");
  const n = parseFloat(v);
  return Number.isFinite(n) ? Math.round(n * 100) * (neg ? -1 : 1) : NaN;
}
export function parseDateText(s) {
  const v = String(s || "").trim();
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[1] + "-" + m[2] + "-" + m[3];
  m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return y + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0"); }
  return "";
}
// Known layouts: Nubank account (Data, Valor, Identificador, Descrição) and Nubank card (date, title, amount;
// a positive amount is a purchase). Others are mapped by hand: { header, date, amount, desc, ref?, outIsPositive }.
export const CSV_PRESETS = {
  nubank_conta: { label: "Nubank (conta)", test: h => h.map(sNorm).join(",") === "data,valor,identificador,descricao", header: true, date: 0, amount: 1, ref: 2, desc: 3, outIsPositive: false },
  nubank_cartao: { label: "Nubank (cartão)", test: h => ["date", "title", "amount"].every(x => h.map(sNorm).includes(x)),
    header: true, cols: { date: "date", desc: "title", amount: "amount" }, outIsPositive: true }
};
export function detectCsvPreset(rows) {
  const h = rows[0] || [];
  for (const [k, p] of Object.entries(CSV_PRESETS)) if (p.test(h)) {
    const map = { ...p };
    if (p.cols) for (const [field, name] of Object.entries(p.cols)) map[field] = h.map(sNorm).indexOf(name);
    return { key: k, map };
  }
  return null;
}
export function csvLines(rows, map) {
  const body = map.header ? rows.slice(1) : rows;
  const lines = body.map(r => {
    const amount = parseMoneyText(r[map.amount]);
    return { ref: map.ref != null && map.ref >= 0 ? (r[map.ref] || "") : "", date: parseDateText(r[map.date]),
      amount: Number.isFinite(amount) ? (map.outIsPositive ? -amount : amount) : NaN, memo: String(r[map.desc] || "").trim() };
  }).filter(l => l.date && Number.isFinite(l.amount) && l.amount !== 0);
  return withSeq(lines);
}

// "Transferência enviada pelo Pix - FULANO DE TAL - •••.123.456-•• - BANCO X (0001) Agência…" -> name and bank
const titleCase = s => /[a-z]/.test(s) ? s : s.toLowerCase().replace(/(^|[\s.(/-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const tidyName = s => titleCase(String(s || "").replace(/\s*\([^)]*\)\s*$/, "").trim());
export function counterparty(memo) {
  const parts = String(memo || "").split(" - ").map(x => x.trim());
  if (parts.length < 2 || !/^transfer[eê]ncia|^pix/i.test(parts[0])) return null;
  const bankPart = parts.slice(2).find(p => /\(\d{3,4}\)|banco|bco|pagamento|caixa|ltda|s\.a\.|\bip\b/i.test(p) && !/[•*]/.test(p)) || "";
  const bank = titleCase(bankPart.replace(/\(\d+\).*$/, "").replace(/\b(ip|ltda\.?|s\.?a\.?|instituicao de pagamento)\b/gi, "").replace(/[.\s-]+$/, "").replace(/\s{2,}/g, " ").trim());
  return { name: tidyName(parts[1]), bank };
}
export function cleanStatementDesc(memo) {
  const s = String(memo || "").replace(/\s+/g, " ").trim();
  const cp = counterparty(s);
  if (cp) {
    const head = sNorm(s.split(" - ")[0]);
    if (/enviad/.test(head)) return (/pix/.test(head) ? "Pix para " : "Transferência para ") + cp.name;
    if (/recebid/.test(head)) return (/pix/.test(head) ? "Pix de " : "Transferência de ") + cp.name;
  }
  let m;
  if ((m = s.match(/^Compra no d[eé]bito(?: via NuPay)? - (.+)$/i))) return titleCase(m[1]);
  if ((m = s.match(/^Pagamento de boleto efetuado - (.+)$/i))) return "Boleto " + titleCase(m[1]);
  return s.length > 90 ? s.slice(0, 89) + "…" : s;
}
// Words in the description that point to a category (first match wins).
const KEYWORDS = [
  [/mercado|supermerc|atacad|hortifrut|acougue|padaria|panific|ifood|restaur|lanchon|pizz|burger|cafe |cafeteria|doceria/, "alimentacao"],
  [/uber|99 ?app|99pop|posto|combust|gasolina|estaciona|pedagio|onibus|metro|sem parar/, "transporte"],
  [/farmac|drogaria|droga|hospital|clinica|laborat|odonto|dentista/, "saude"],
  [/netflix|spotify|youtube|prime video|disney|hbo|max |deezer|icloud|google one|chatgpt|openai|claude/, "assinaturas"],
  [/escola|faculdade|curso|udemy|alura|livraria/, "educacao"],
  [/aluguel|condominio|iptu/, "moradia"],
  [/energia|cemig|enel|copel|sabesp|copasa|agua|internet|vivo|claro|tim |oi /, "contas_casa"],
  [/cinema|ingresso|show|bar |cervej/, "lazer"],
  [/shopee|mercado livre|mercadolivre|amazon|magalu|americanas|shein|aliexpress/, "compras"],
  [/salario|folha|pagamento de salario/, "salario"]
];
// What a statement line probably is. ctx: { targetType: "conta" | "cartao", ownNames, accounts, cards, categories, txns }
export function suggestImport(line, ctx) {
  const memo = line.memo || "", n = sNorm(memo), desc = cleanStatementDesc(memo);
  const live = (ctx.accounts || []).filter(a => !a.deleted && a.status !== "encerrada");
  const cats = (ctx.categories || []).filter(c => !c.deleted && !c.archived);
  const catOk = (id, kind) => cats.some(c => c.id === id && c.kind === kind) ? id : null;
  const fromHistory = kind => {
    const key = sNorm(desc);
    const t = (ctx.txns || []).filter(x => isLive(x) && x.categoryId && sNorm(x.desc) === key).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
    return t && catOk(t.categoryId, kind) ? t.categoryId : null;
  };
  const byWords = kind => { for (const [re, id] of KEYWORDS) if (re.test(" " + n + " ")) { const ok = catOk(id, kind); if (ok) return ok; } return null; };
  const category = kind => fromHistory(kind) || byWords(kind) || catOk(kind === "despesa" ? "outros" : "outras_receitas", kind);
  if (ctx.targetType === "cartao") {
    if (line.amount < 0) return { kind: "despesa", categoryId: category("despesa"), desc };
    if (/pagamento|pgto/.test(n)) return { kind: "ignorar", desc, why: "O pagamento da fatura entra pelo extrato da conta." };
    return { kind: "estorno", categoryId: category("despesa"), desc };
  }
  const one = list => list.length === 1 ? list[0].id : null;
  if (line.amount < 0 && /pagamento de fatura|pagamento fatura|pgto fatura/.test(n)) return { kind: "pagamento_fatura", counterpartId: one((ctx.cards || []).filter(c => !c.deleted && c.status !== "cancelado")), desc: "Pagamento de fatura" };
  const invest = live.filter(a => a.type === "investimento");
  if (line.amount < 0 && /aplicac/.test(n)) return { kind: "transferencia", counterpartId: one(invest), newAccount: { name: ((desc.replace(/^aplica[cç][aã]o\s*/i, "") || "Investimento") + " " + (ctx.targetName || "")).trim(), type: "investimento" }, desc };
  if (line.amount > 0 && /resgate/.test(n)) return { kind: "transferencia", counterpartId: one(invest), newAccount: { name: ((desc.replace(/^resgate\s*/i, "") || "Investimento") + " " + (ctx.targetName || "")).trim(), type: "investimento" }, desc };
  if (line.amount > 0 && /rendimento/.test(n)) return { kind: "rendimento", categoryId: catOk("rendimentos", "receita"), desc };
  // Money between two accounts of the same person is a transfer, not income or expense.
  const cp = counterparty(memo);
  if (cp && (ctx.ownNames || []).some(own => { const o = sNorm(own).split(" ").filter(w => w.length > 2); const c = new Set(sNorm(cp.name).split(" ")); return o.length >= 2 && o.every(w => c.has(w)); })) {
    const bank = sNorm(cp.bank).split(" ")[0] || "";
    const same = live.filter(a => isCashAccount(a) && a.id !== ctx.targetId && bank && sNorm(a.name + " " + (a.institution || "")).includes(bank));
    return { kind: "transferencia", counterpartId: one(same), newAccount: cp.bank ? { name: cp.bank, type: "corrente" } : null, desc: (line.amount < 0 ? "Para " : "De ") + (cp.bank || "outra conta sua"), own: true };
  }
  if (line.amount < 0) return { kind: "despesa", categoryId: category("despesa"), desc };
  return { kind: "receita", categoryId: category("receita"), desc };
}

// Fixed id: importing the same file again never duplicates.
export const importId = (targetKey, line) => "imp_" + String(targetKey).replace(/[^A-Za-z0-9]/g, "") + "_" +
  (line.ref ? String(line.ref).replace(/[^A-Za-z0-9-]/g, "").slice(0, 64) : hashText(line.date + "|" + line.amount + "|" + sNorm(line.memo) + "|" + (line.seq || 1)));
// What a transaction does to the chosen account or card, as if it were already paid.
function effectOn(t, target) {
  const done = t.status === "efetivado" ? t : { ...t, status: "efetivado" };
  if (target.cardId) return -cardEffect(done, target.cardId);
  return accountEffects(done).filter(([id]) => id === target.accountId).reduce((s, [, d]) => s + d, 0);
}
const dayDiff = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
// "importado" (same id), "existe" (same date, value and description already there), "previsto" (a planned entry of the
// same value within 3 days: it can be marked as paid instead of creating another one) or "novo".
export function importStatus(line, { id, txns, target, desc }) {
  const live = txns.filter(isLive);
  if (live.some(t => t.id === id)) return { status: "importado" };
  const mine = live.filter(t => effectOn(t, target) === line.amount);
  // A planned entry an earlier import marked as paid carries the line's bank id.
  if (line.ref && mine.some(t => t.importedFrom && t.importedFrom.app === "extrato" && t.importedFrom.ref === line.ref)) return { status: "importado" };
  const d = sNorm(desc), m = sNorm(line.memo);
  if (mine.some(t => t.status === "efetivado" && effectiveDate(t) === line.date && (sNorm(t.desc) === d || sNorm(t.desc) === m || sNorm(t.notes) === m))) return { status: "existe" };
  const planned = mine.filter(t => t.status === "previsto" && dayDiff(t.dueDate || t.date, line.date) <= 3)
    .sort((a, b) => dayDiff(a.dueDate || a.date, line.date) - dayDiff(b.dueDate || b.date, line.date))[0];
  if (planned) return { status: "previsto", matchId: planned.id };
  return { status: "novo" };
}
// The invoice a payment made on this day pays: the last closed one (paid up to 5 days after its due date).
export function invoicePaidOn(dateIso, card) {
  const open = invoiceFor(dateIso, card.closingDay, card.dueDay), prev = addMonths(open, -1);
  const { due } = invoiceDates(prev, card.closingDay, card.dueDay);
  return dateIso <= addDaysIso(due, 5) ? prev : open;
}
const addDaysIso = (iso, n) => { const d = new Date(Date.parse(iso + "T12:00:00Z") + n * 86400000); return d.toISOString().slice(0, 10); };
// The transaction to save for a confirmed line. choice: { kind, categoryId, counterpartId, desc }.
export function importTxn({ line, choice, target, accounts = [], cards = [], meta }) {
  const accById = Object.fromEntries(accounts.map(a => [a.id, a]));
  const base = { desc: choice.desc || cleanStatementDesc(line.memo), date: line.date, status: "efetivado", categoryId: null, subcategory: "", method: "",
    tags: [], notes: line.memo, accountId: null, cardId: null, fromId: null, toId: null, invoice: null, dueDate: null, paidDate: null, subtype: null,
    importedFrom: { app: "extrato", ...meta, ref: line.ref || null } };
  const amount = Math.abs(line.amount);
  if (target.cardId) {
    const card = cards.find(c => c.id === target.cardId);
    const invoice = card ? invoiceFor(line.date, card.closingDay, card.dueDay) : null;
    if (choice.kind === "estorno") return { ...base, kind: "estorno", amount, cardId: target.cardId, invoice, categoryId: choice.categoryId || null };
    return { ...base, kind: "despesa", amount, cardId: target.cardId, invoice, method: "credito", categoryId: choice.categoryId || null };
  }
  const acc = target.accountId;
  switch (choice.kind) {
    case "receita": return { ...base, kind: "receita", amount, accountId: acc, categoryId: choice.categoryId || null };
    case "rendimento": return { ...base, kind: "rendimento", amount, accountId: acc, categoryId: choice.categoryId || "rendimentos" };
    case "pagamento_fatura": {
      const card = cards.find(c => c.id === choice.counterpartId);
      return { ...base, kind: "pagamento_fatura", amount, fromId: acc, toId: choice.counterpartId, invoice: card ? invoicePaidOn(line.date, card) : null };
    }
    case "transferencia": {
      const [from, to] = line.amount < 0 ? [acc, choice.counterpartId] : [choice.counterpartId, acc];
      return { ...base, kind: "transferencia", amount, fromId: from, toId: to, subtype: transferSubtype(accById[from], accById[to]) };
    }
    default: return { ...base, kind: "despesa", amount, accountId: acc, categoryId: choice.categoryId || null };
  }
}
