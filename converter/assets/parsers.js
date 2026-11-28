// Bank statement parser. Runs in the browser (and in Node for tests). Pure functions, no network, no storage.
// Input: pages = [[{str, x, y, w}]] from pdf.js getTextContent (x/y in PDF points, y grows upward).
// Generic column engine (header detection + right-edge amount alignment + running-balance checks),
// with bank profiles for detection, header synonyms and quirks.

export const BANKS = [
  { id: "rbc", name: "RBC Royal Bank", detect: /\bRBC\b|Royal Bank of Canada/i },
  { id: "td", name: "TD Canada Trust", detect: /\bTD Canada Trust\b|\bTD Bank\b|Toronto-Dominion|^TD\b.*\b(Visa|Mastercard|Aeroplan|Cash Back|First Class)\b/im },
  { id: "scotia", name: "Scotiabank", detect: /Scotiabank|Bank of Nova Scotia/i },
  { id: "bmo", name: "BMO Bank of Montreal", detect: /\bBMO\b|Bank of Montreal/i },
  { id: "cibc", name: "CIBC", detect: /\bCIBC\b|Canadian Imperial Bank/i },
  { id: "tangerine", name: "Tangerine", detect: /\bTangerine\b/i },
  { id: "simplii", name: "Simplii Financial", detect: /\bSimplii\b/i },
  { id: "desjardins", name: "Desjardins", detect: /\bDesjardins\b/i },
];
const COLS = [ // header text -> column role (first match wins)
  ["bal", /^(balance|solde)\b|balance\s*\(\$\)/i],
  ["post", /^post(ing|ed)?\.?\s*date|^date (d'inscription|de report|de l'inscription|of posting)/i],
  ["date", /^(trans(action)?\.?\s+)?date\b|^date d|^posted\b/i],
  ["cat", /spend categor|^categor|^catégorie/i],
  ["code", /^code$/i],
  ["out", /withdraw|debit|deducted|funds out|cheques|retrait|paid out|^charges$|^frais$|^fees$/i],
  ["in", /deposit|credit|added|funds in|dépôt|depot|paid in/i],
  ["amount", /^amount|montant/i],
  ["desc", /description|transactions?$|details|particulars/i],
];
const roleOf = s => { const c = COLS.find(([, rx]) => rx.test(s)); return c ? c[0] : null; };
const MON = { jan: 1, feb: 2, fev: 2, "fév": 2, mar: 3, apr: 4, avr: 4, may: 5, mai: 5, jun: 6, juin: 6, jul: 7, juil: 7, aug: 8, aou: 8, "aoû": 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12, "déc": 12 };
const MONRX = "(jan|feb|f[ée]v|mar|apr|avr|may|mai|juin|jun|juil|jul|aug|ao[uû]|sept|sep|oct|nov|d[ée]c)[a-zé]*\\.?";
const DATE_RX = [
  { rx: /^(\d{4})-(\d{2})-(\d{2})$/, f: m => [+m[1], +m[2], +m[3]] },
  { rx: /^(\d{4})\/(\d{2})\/(\d{2})$/, f: m => [+m[1], +m[2], +m[3]] },
  { rx: new RegExp(`^(\\d{1,2})\\s*${MONRX}(?:,?\\s*(\\d{4}))?$`, "i"), f: m => [m[3] ? +m[3] : null, mon(m[2]), +m[1]] },
  { rx: new RegExp(`^${MONRX}\\s*(\\d{1,2})(?:,?\\s*(\\d{4}))?$`, "i"), f: m => [m[3] ? +m[3] : null, mon(m[1]), +m[2]] },
];
function mon(s) { s = s.toLowerCase().replace(/\.$/, ""); for (const k of Object.keys(MON).sort((a, b) => b.length - a.length)) if (s.startsWith(k)) return MON[k]; return null; }
export function parseDateToken(s) {
  s = s.trim();
  for (const d of DATE_RX) { const m = s.match(d.rx); if (m) { const r = d.f(m); if (r[1] && r[2] >= 1 && r[2] <= 31) return r; } }
  return null;
}
// money: 1,234.56 | 1 234,56 | -45.00 | (45.00) | 45.00- | 45.00 CR/DR | $45.00
const MONEY_RX = /^\(?-?\$?\s?(\d{1,3}(?:[ ,\u00a0\u202f]\d{3})*|\d+)([.,]\d{2})\)?\s?(-|CR|DR|OD)?$/i;
export function parseMoney(s) {
  s = s.trim(); const m = s.match(MONEY_RX); if (!m) return null;
  const whole = m[1].replace(/[ ,\u00a0\u202f]/g, ""); const v = parseFloat(whole + "." + m[2].slice(1));
  const neg = /^\(|^-|^\(?-|^\$?-/.test(s) || m[3] === "-" || /DR|OD/i.test(m[3] || "");
  return { v, neg, cr: /CR/i.test(m[3] || "") };
}
const OPEN_RX = /opening balance|balance forward|previous (statement |account )?balance|solde pr[ée]c[ée]dent|solde d.ouverture|solde report[ée]|starting balance/i;
const CLOSE_RX = /closing balance|closing totals|ending balance|solde final|solde de fermeture|solde à la fin|solde de clôture|new balance|^total balance/i;
const SKIP_RX = /carried forward|brought forward|^page \d|continued|suite à la page|^total(s)? |account summary|sommaire/i;
const TOTAL_RX = /^(sub)?totals?\b|^sous-total|^total des/i;
const CARD_RX = /\b(visa|mastercard|american express|amex)\b|minimum payment|paiement minimum|credit card|carte de crédit/i;
const SEC_CREDIT_RX = /^(your )?payments( and| &)?( other)?( credits)?$|^vos paiements|^paiements/i;
const SEC_DEBIT_RX = /^(your )?new charges|^purchases|^vos nouveaux|^nouveaux achats|^achats/i;

function lineify(items) {
  const rows = [];
  for (const it of items) {
    if (!it.str) continue;
    // nearest existing row within a size-relative tolerance (baselines wobble a little in many PDF producers)
    const tol = Math.max(2.5, 0.4 * (it.h || 8.5));
    let r = null, bd = 1e9;
    for (const q of rows) { const d = Math.abs(q.y - it.y); if (d < tol && d < bd) { bd = d; r = q; } }
    if (!r) { if (!it.str.trim()) continue; r = { y: it.y, ys: 0, n: 0, items: [] }; rows.push(r); }
    r.items.push(it); if (it.str.trim()) { r.ys += it.y; r.n++; r.y = r.ys / r.n; }
  }
  rows.sort((a, b) => b.y - a.y);
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x);
    const toks = []; let pendingSpace = false;
    for (const it of r.items) {
      const size = it.h || 8.5, gapMax = size * 0.62;
      if (!it.str.trim()) { const last = toks[toks.length - 1]; if (last && (it.w || 0) <= gapMax) pendingSpace = true; else if (last) last.closed = true; continue; }
      const last = toks[toks.length - 1]; const x1 = it.x + (it.w || it.str.length * size * 0.5);
      const gap = last ? it.x - last.x1 : 1e9;
      if (last && !last.closed && gap < gapMax && gap > -1) { last.s += (pendingSpace || gap > size * 0.03 || /^\s|\s$/.test(it.str) ? " " : "") + it.str; last.x1 = x1; last.segs.push({ s: it.str, x0: it.x, x1 }); }
      else toks.push({ s: it.str, x0: it.x, x1, segs: [{ s: it.str, x0: it.x, x1 }] });
      pendingSpace = false;
    }
    toks.forEach(t => t.s = t.s.replace(/\s+/g, " ").trim());
    r.toks = toks.filter(t => t.s);
    r.text = r.toks.map(t => t.s).join(" ");
  }
  return rows;
}
function headerFrom(toks) {
  if (toks.some(t => parseMoney(t.s))) return null;
  const roles = toks.map(t => roleOf(t.s));
  const set = new Set(roles.filter(Boolean));
  if ((set.has("bal") || set.has("post")) && (set.has("date") || set.has("desc")) && (set.has("out") || set.has("in") || set.has("amount")))
    return toks.map((t, k) => ({ role: roles[k], x0: t.x0, x1: t.x1, label: t.s })).filter(c => c.role);
  return null;
}
function mergeRows(a, b) {   // two-line column headers: join labels whose x-ranges overlap
  const ov = (u, t) => Math.min(u.x1, t.x1) - Math.max(u.x0, t.x0);
  const out = [];
  for (const t of a.toks) {    // a top label that spans two bottom labels was glued by tight spacing: split it back
    const under = b.toks.filter(u => ov(u, t) > -2);
    if (under.length >= 2 && t.segs && t.segs.length >= 2) {
      const groups = new Map();
      for (const g of t.segs) { const u = under.reduce((p, q) => ov(q, g) > ov(p, g) ? q : p); if (!groups.has(u)) groups.set(u, []); groups.get(u).push(g); }
      for (const gs of groups.values()) out.push({ s: gs.map(g => g.s).join(" ").replace(/\s+/g, " ").trim(), x0: gs[0].x0, x1: gs[gs.length - 1].x1 });
    } else out.push({ ...t });
  }
  for (const t of b.toks) {
    let o = null, bo = -2;
    for (const u of out) { const v = ov(u, t); if (v > bo) { bo = v; o = u; } }
    if (o) { o.s = o.s + " " + t.s; o.x0 = Math.min(o.x0, t.x0); o.x1 = Math.max(o.x1, t.x1); } else out.push({ ...t });
  }
  return out.sort((p, q) => p.x0 - q.x0);
}
function headerAt(rows, i) {
  let cols = headerFrom(rows[i].toks);
  if (cols) return { idx: i, cols };
  if (i + 1 < rows.length && rows[i].y - rows[i + 1].y < 12) {
    cols = headerFrom(mergeRows(rows[i], rows[i + 1]));
    if (cols) return { idx: i + 1, cols };
  }
  return null;
}
function findHeader(rows) { for (let i = 0; i < rows.length; i++) { const h = headerAt(rows, i); if (h) return h; } return null; }
function periodOf(text) {
  const out = [];
  const add = (y, m, d) => { if (y && m && d) out.push(new Date(Date.UTC(y, m - 1, d))); };
  text = text.split("\n").filter(l => !/\bdue\b|échéance|date limite/i.test(l)).join("\n");
  for (const m of text.matchAll(/(\d{4})[-\/](\d{2})[-\/](\d{2})/g)) add(+m[1], +m[2], +m[3]);
  for (const m of text.matchAll(new RegExp(`${MONRX}\\s+(\\d{1,2}),?\\s+(\\d{4})`, "gi"))) add(+m[3], mon(m[1]), +m[2]);
  for (const m of text.matchAll(new RegExp(`(\\d{1,2})\\s+${MONRX}\\s+(\\d{4})`, "gi"))) add(+m[3], mon(m[2]), +m[1]);
  for (const m of text.matchAll(new RegExp(`${MONRX}\\s*(\\d{1,2})\\/(\\d{2})\\b`, "gi"))) add(2000 + +m[3], mon(m[1]), +m[2]);
  for (const m of text.matchAll(new RegExp(`${MONRX}\\s+(\\d{1,2})\\s+(?:to|-|au)\\s+${MONRX}\\s+(\\d{1,2}),?\\s+(\\d{4})`, "gi"))) { const m1 = mon(m[1]), m2 = mon(m[3]); add(+m[5] - (m1 > m2 ? 1 : 0), m1, +m[2]); add(+m[5], m2, +m[4]); }
  if (!out.length) return null;
  out.sort((a, b) => a - b);
  return { start: out[0], end: out[out.length - 1] };
}
const iso = d => d.toISOString().slice(0, 10);
function withYear(ymd, period, lastIso) {
  let [y, m, d] = ymd;
  if (!y) {
    if (period) {
      y = period.end.getUTCFullYear();
      if (new Date(Date.UTC(y, m - 1, d)) - period.end > 5 * 864e5) y -= 1;
    } else if (lastIso) { y = +lastIso.slice(0, 4); if (m < +lastIso.slice(5, 7) - 6) y += 1; }
    else y = new Date().getUTCFullYear();
  }
  return iso(new Date(Date.UTC(y, m - 1, d)));
}

export function detectBank(text) {   // the bank named EARLIEST in the statement wins (merchant names further down don't)
  let best = null, bi = 1e9;
  for (const b of BANKS) { const m = text.match(b.detect); if (m && m.index < bi) { bi = m.index; best = b; } }
  return best || { id: "generic", name: "Other bank (generic table reader)" };
}

export function parseStatement(pages) {
  const allRows = pages.map(lineify);
  const top = allRows[0] || [];
  const h0 = findHeader(top);
  const headRows = h0 ? top.slice(0, Math.max(h0.idx - 1, 0)) : top.slice(0, 40);
  const headText = headRows.map(r => r.text).join("\n");
  const bank = detectBank(headText + "\n" + allRows.flat().slice(0, 80).map(r => r.text).join("\n"));
  const period = periodOf(headText) || periodOf(top.slice(0, 40).map(r => r.text).join("\n"));
  const isCard = !!(h0 && h0.cols.some(c => c.role === "post")) || (!h0?.cols.some(c => c.role === "bal") && CARD_RX.test(headText));
  // summary box above the table: "Opening balance ... $x", "New balance ... $x"
  let sumOpen = null, sumClose = null;
  for (const r of headRows) r.toks.forEach((t, k) => {
    const isO = OPEN_RX.test(t.s), isC = CLOSE_RX.test(t.s); if (!isO && !isC) return;
    for (const u of r.toks.slice(k + 1)) { const mv = parseMoney(u.s); if (mv) { const v = mv.neg ? -mv.v : mv.v; if (isO && sumOpen === null) sumOpen = v; if (isC && !isO && sumClose === null) sumClose = v; break; } if (OPEN_RX.test(u.s) || CLOSE_RX.test(u.s)) break; }
  });
  const tx = [], warnings = []; const accounts = [{ opening: null, closing: null }];
  let textStarts = [], numEnds = [], cols = null, lastDate = null, mode = "columns", suspended = false, why = null, minX = 0, maxX = 1e9, catCol = null, sec = 0;
  const acct = () => accounts[accounts.length - 1];
  const acctTx = () => tx.filter(t => t.account === accounts.length - 1).length;
  const apply = (c) => {
    if (suspended && why === "closed" && acctTx()) accounts.push({ opening: null, closing: null });
    suspended = false; why = null; cols = c; mode = "columns";
    minX = Math.min(...c.map(k => k.x0)); maxX = Math.max(...c.map(k => k.x1)); catCol = c.find(k => k.role === "cat") || null;
    textStarts = c.filter(k => ["desc", "cat", "code"].includes(k.role)).map(k => k.x0);
    numEnds = c.filter(k => ["out", "in", "amount", "bal"].includes(k.role)).map(k => k.x1);
  };
  let skippedSections = 0;
  allRows.forEach((rows, pi) => {
    const h = findHeader(rows); let start = 0;
    if (h) {
      apply(h.cols); start = h.idx + 1;
      for (const r of rows.slice(0, h.idx)) { if (SEC_CREDIT_RX.test(r.text)) sec = 1; else if (SEC_DEBIT_RX.test(r.text)) sec = -1; }
    }
    if (!cols) mode = "fallback";
    let prevY = null;
    for (let i = start; i < rows.length; i++) {
      const hh = headerAt(rows, i);
      if (hh) { apply(hh.cols); i = hh.idx; prevY = rows[i].y; continue; }
      const r = rows[i];
      let toks = cols ? r.toks.filter(t => t.x1 >= minX - 8 && t.x0 <= maxX + 30) : r.toks;   // drop margin marks / barcodes
      if (cols) toks = toks.flatMap(t => splitAtColumns(t, textStarts, numEnds));
      const money = [], text = [], cat = []; let dateTok = null;
      for (const t of toks) {
        const mv = parseMoney(t.s);
        if (catCol && !mv && t.x0 >= catCol.x0 - 5) { cat.push(t.s); continue; }
        if (mv) { money.push({ ...t, ...mv }); continue; }
        const dv = parseDateToken(t.s);
        if (!dateTok) { if (dv && (!cols || near(cols, "date", t) || t.x0 < 80)) { dateTok = { ...t, ymd: dv }; continue; } }
        else if (dv && !text.length) continue;               // posting date column (cards)
        // a date glued to a description, e.g. "15 Oct SHELL ..."
        if (!dateTok && text.length === 0) { const m = t.s.match(/^(\S+\s\S+)\s(.+)$/); const dv2 = m && parseDateToken(m[1]); if (dv2) { dateTok = { ...t, ymd: dv2 }; text.push({ ...t, s: m[2] }); continue; } }
        text.push(t);
      }
      const desc = text.map(t => t.s).join(" ").trim();
      if (!money.length && !dateTok) {
        if (SEC_CREDIT_RX.test(desc)) { sec = 1; prevY = r.y; continue; }
        if (SEC_DEBIT_RX.test(desc)) { sec = -1; prevY = r.y; continue; }
        // a table header we can't map (loan, investments, fee table): skip that section until the next real header
        const roles = new Set(toks.map(t => roleOf(t.s)).filter(Boolean));
        if (toks.length >= 3 && roles.has("bal") && (roles.has("date") || roles.has("desc"))) { suspended = true; why = "pseudo"; skippedSections++; prevY = r.y; continue; }
      }
      if (suspended) { prevY = r.y; continue; }
      if (SKIP_RX.test(desc) && !money.length) { prevY = r.y; continue; }
      if (TOTAL_RX.test(desc)) { prevY = r.y; continue; }
      let amtTok = null, balTok = null;
      if (cols && mode === "columns") {
        for (const m of money) { const c = nearestNum(cols, m); if (c.role === "bal") balTok = m; else amtTok = { ...m, role: c.role }; }
      } else if (money.length) {               // fallback: last number = balance when 2+ numbers
        if (money.length >= 2) { balTok = money[money.length - 1]; amtTok = { ...money[money.length - 2], role: "amount" }; }
        else amtTok = { ...money[0], role: "amount" };
      }
      if (dateTok) lastDate = withYear(dateTok.ymd, period, lastDate);
      const sv = m => m.neg ? -m.v : m.v;
      if (OPEN_RX.test(desc) && desc.length < 60 && (balTok || money.length === 1)) {
        if (acct().opening === null && !acctTx()) acct().opening = sv(balTok || money[0]);
        prevY = r.y; continue;
      }
      if (CLOSE_RX.test(desc) && desc.length < 60) { const m = balTok || money[money.length - 1]; if (m) acct().closing = sv(m); suspended = true; why = "closed"; prevY = r.y; continue; }
      if (!desc && !dateTok && money.length && !balTok && tx.length && cols) { suspended = true; why = "closed"; prevY = r.y; continue; }   // unlabelled totals row ends the table
      if (amtTok && (dateTok || (lastDate && !isCard)) && (mode === "columns" || dateTok)) {
        let sign, amount = Math.round(amtTok.v * 100) / 100;
        if (isCard && amtTok.role !== "out" && amtTok.role !== "in") {
          const stmtNeg = amtTok.neg || amtTok.cr || sec === 1;      // card: credits/payments reduce what you owe
          sign = stmtNeg ? 1 : -1;
        } else sign = amtTok.role === "out" ? -1 : amtTok.role === "in" ? 1 : (amtTok.neg ? -1 : amtTok.cr ? 1 : 0);
        const t = { date: lastDate, description: desc, amount: sign === 0 ? amount : sign * amount, signKnown: sign !== 0, balance: balTok ? sv(balTok) : null, page: pi + 1, account: accounts.length - 1 };
        if (catCol) t.category = cat.join(" ");
        tx.push(t);
      } else if (!isCard && !money.length && desc && tx.length && prevY !== null && prevY - r.y < 15 && (!cols || near(cols, "desc", text[0], 25))) {
        tx[tx.length - 1].description += " " + desc;   // wrapped description line
      } else if (balTok && !amtTok && tx.length && tx[tx.length - 1].balance === null && !desc) {
        tx[tx.length - 1].balance = sv(balTok);
      }
      prevY = r.y;
    }
  });
  if (accounts[0].opening === null && sumOpen !== null) accounts[0].opening = sumOpen;
  if (accounts[0].closing === null && sumClose !== null && accounts.length === 1) accounts[0].closing = sumClose;
  // signs from running balance where unknown (single amount column w/o markers, fallback mode); per account
  let run = null, curA = -1;
  for (const t of tx) {
    if (t.account !== curA) { curA = t.account; run = isCard ? null : accounts[curA].opening; }
    if (!t.signKnown && run !== null && t.balance !== null) {
      if (Math.abs(run - t.amount - t.balance) < 0.005) t.amount = -t.amount;
      t.signKnown = Math.abs(run + t.amount - t.balance) < 0.005;
    }
    if (run !== null) run = Math.round((run + t.amount) * 100) / 100;
    if (t.balance !== null) {
      t.check = run === null ? "n/a" : Math.abs(run - t.balance) < 0.005 ? "ok" : "mismatch";
      run = t.balance;
    } else t.check = "n/a";
  }
  accounts.forEach((a, k) => {
    const mine = tx.filter(t => t.account === k);
    a.count = mine.length; a.net = Math.round(mine.reduce((s, t) => s + t.amount, 0) * 100) / 100;
    const lastBal = [...mine].reverse().find(t => t.balance !== null);
    if (a.closing === null && lastBal) a.closing = lastBal.balance;
    a.reconciled = a.opening !== null && a.closing !== null ? Math.abs((isCard ? a.opening - a.net : a.opening + a.net) - a.closing) < 0.005 : null;
  });
  const sum = Math.round(tx.reduce((a, t) => a + t.amount, 0) * 100) / 100;
  const opening = accounts[0].opening, closing = accounts[0].closing;
  const rec = accounts.map(a => a.reconciled);
  const reconciled = rec.includes(false) ? false : rec.includes(true) ? true : null;
  const mism = tx.filter(t => t.check === "mismatch").length;
  if (opening === null) warnings.push(isCard ? "No previous balance found, so totals can't be fully checked." : "No opening balance found, so totals can't be fully checked.");
  if (mism) warnings.push(`${mism} row(s) don't match the running balance. Check them against the PDF.`);
  if (!tx.length) warnings.push("No transactions found. This PDF may be scanned (an image) or use a layout we don't read yet.");
  if (tx.some(t => !t.signKnown)) warnings.push("Some amounts have no debit/credit marker, so their sign is a guess.");
  if (accounts.length > 1) warnings.push(`This statement has ${accounts.length} accounts; each row is tagged with its account number (1, 2, ...).`);
  if (skippedSections) warnings.push(`Skipped ${skippedSections} section(s) with a different table layout (for example a loan or fee summary).`);
  if (isCard) warnings.push("Credit card statement: purchases are shown as money out (negative), payments and refunds as money in (positive).");
  return { bank: bank.id, bankName: bank.name, kind: isCard ? "card" : "bank", mode, period: period ? { start: iso(period.start), end: iso(period.end) } : null,
           opening, closing, accounts: accounts.map(({ opening, closing, count, reconciled }) => ({ opening, closing, count, reconciled })),
           totals: { in: round(tx.filter(t => t.amount > 0).reduce((a, t) => a + t.amount, 0)), out: round(-tx.filter(t => t.amount < 0).reduce((a, t) => a + t.amount, 0)), net: sum },
           reconciled, transactions: tx.map(({ signKnown, ...t }) => t), warnings };
}
// Columns set tight together can make two cells' text touch (e.g. code "PWW" + description). If a piece of a
// merged token starts right where a text column starts, cut the token there.
function splitAtColumns(t, starts, numEnds = []) {
  if (!t.segs || t.segs.length < 2) return [t];
  // text cell running into a right-aligned amount: "Recreation138.86" -> "Recreation" + "138.86"
  if (!parseMoney(t.s) && numEnds.some(x => Math.abs(t.x1 - x) <= 3)) {
    for (let k = 1; k < t.segs.length; k++) {
      const tail = t.segs.slice(k), m = joinSegs(tail);
      if (parseMoney(m) && !parseMoney(joinSegs(t.segs.slice(k - 1)))) {
        const head = t.segs.slice(0, k);
        return [...splitAtColumns({ s: joinSegs(head), x0: head[0].x0, x1: head[head.length - 1].x1, segs: head }, starts), { s: m, x0: tail[0].x0, x1: tail[tail.length - 1].x1, segs: tail }];
      }
    }
  }
  if (!starts.length) return [t];
  const out = []; let cur = [t.segs[0]];
  for (const g of t.segs.slice(1)) {
    const prev = cur[cur.length - 1];
    if (starts.some(x => Math.abs(g.x0 - x) <= 2.5 && prev.x0 < x - 2.5)) { out.push(cur); cur = [g]; } else cur.push(g);
  }
  out.push(cur);
  if (out.length === 1) return [t];
  return out.map(gs => ({ s: joinSegs(gs), x0: gs[0].x0, x1: gs[gs.length - 1].x1, segs: gs }));
}
function joinSegs(gs) {
  let s = "";
  gs.forEach((g, k) => { if (k) { const gap = g.x0 - gs[k - 1].x1; if (gap > 0.6 || /\s$/.test(gs[k - 1].s) || /^\s/.test(g.s)) s += " "; } s += g.s; });
  return s.replace(/\s+/g, " ").trim();
}
const round = v => Math.round(v * 100) / 100;
function near(cols, role, t, tol = 45) { const c = cols.find(c => c.role === role); return c && t && Math.abs(t.x0 - c.x0) < tol; }
function nearestNum(cols, m) {
  let best = null, bd = 1e9;
  for (const c of cols) { if (!["out", "in", "amount", "bal"].includes(c.role)) continue; const d = Math.abs(m.x1 - c.x1); if (d < bd) { bd = d; best = c; } }
  return best || { role: "amount" };
}

// ---- exports ----
export function toCSV(res) {
  const q = s => /[",\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s);
  const hasCat = res.transactions.some(t => t.category), multi = res.transactions.some(t => t.account > 0);
  const lines = [["Date", "Description", ...(hasCat ? ["Category"] : []), "Withdrawal", "Deposit", "Amount", "Balance", "Balance check", ...(multi ? ["Account"] : [])].join(",")];
  for (const t of res.transactions) lines.push([t.date, q(t.description), ...(hasCat ? [q(t.category || "")] : []), t.amount < 0 ? (-t.amount).toFixed(2) : "", t.amount > 0 ? t.amount.toFixed(2) : "", t.amount.toFixed(2), t.balance === null ? "" : t.balance.toFixed(2), t.check, ...(multi ? [(t.account || 0) + 1] : [])].join(","));
  return lines.join("\r\n") + "\r\n";
}
export async function extractPages(pdf) {
  const pages = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p); const tc = await page.getTextContent();
    pages.push(tc.items.filter(i => "str" in i).map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.transform[0]) || Math.abs(i.transform[3]) || i.height })));
  }
  return pages;
}
export const _test = { lineify, findHeader, headerFrom, mergeRows };   // for the Node test scripts only
