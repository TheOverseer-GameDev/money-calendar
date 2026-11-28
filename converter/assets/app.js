// Private statement converter. Everything runs in this tab: pdf.js reads the file, parsers.js builds rows.
import * as pdfjsLib from "../vendor/pdf.min.mjs";
import { parseStatement, extractPages, toCSV } from "./parsers.js";
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.mjs", import.meta.url).href;
// Start the pdf.js worker and fetch the Excel writer right away, so after the page loads nothing else is needed (airplane mode works).
const worker = new pdfjsLib.PDFWorker({ name: "mt-pdf" });
const loadXLSX = () => window.XLSX ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement("script"); s.src = "vendor/xlsx.mini.min.js"; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
(window.requestIdleCallback || setTimeout)(() => loadXLSX().catch(() => {}));

const $ = s => document.querySelector(s);
const root = document.documentElement;
$("#theme").addEventListener("click", () => { const n = root.dataset.theme === "light" ? "dark" : "light"; root.dataset.theme = n; try { localStorage.setItem("theme", n); } catch (e) {} });

// --- privacy counter: requests to other origins since load (should stay 0); uploads are impossible under CSP connect-src 'none'
let other = 0;
try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (new URL(e.name, location.href).origin !== location.origin && !e.name.startsWith("blob:") && !e.name.startsWith("data:")) other++; $("#net-other").textContent = other; }).observe({ type: "resource", buffered: true }); } catch (e) {}

document.addEventListener("click", e => { const a = e.target.closest("a[aria-disabled=\"true\"]"); if (a) e.preventDefault(); });
// --- sheets
document.addEventListener("click", e => {
  const o = e.target.closest("[data-open]"); if (o) { const d = document.getElementById(o.dataset.open); if (d) { e.preventDefault(); d.showModal(); } return; }
  if (e.target.closest("[data-close]")) { e.target.closest("dialog").close(); return; }
  if (e.target.tagName === "DIALOG") { const r = e.target.getBoundingClientRect(); if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) e.target.close(); }
});

// --- input
const drop = $("#drop"), file = $("#file");
$("#pick").addEventListener("click", () => file.click());
file.addEventListener("change", () => file.files.length && handleFiles([...file.files]));
["dragenter", "dragover"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", e => { const fs = [...e.dataTransfer.files].filter(f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)); if (fs.length) handleFiles(fs); else showError("That doesn't look like a PDF."); });

document.querySelectorAll("[data-sample]").forEach(b => b.addEventListener("click", async () => {
  if (!window.MT_SAMPLES) await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "samples/samples.js"; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  const bin = Uint8Array.from(atob(window.MT_SAMPLES[b.dataset.sample]), c => c.charCodeAt(0));
  run([{ name: b.textContent + " synthetic sample.pdf", data: bin }], true);
}));

async function handleFiles(files) { run(await Promise.all(files.map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })))); }

let current = null, shown = 50;
async function run(items, sample = false) {
  $("#busy").hidden = false; $("#busy-t").textContent = "Reading on your device…";
  try {
    const results = [];
    for (const it of items) {
      const pdf = await pdfjsLib.getDocument({ data: it.data, worker, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
      const res = parseStatement(await extractPages(pdf)); res.file = it.name; results.push(res); await pdf.destroy();
      it.data = null;   // drop our reference to the file bytes
    }
    current = merge(results); current.sample = sample; shown = 50; render();
  } catch (e) { console.warn(e); showError("We couldn't read that PDF. It may be password-protected or damaged."); }
  finally { $("#busy").hidden = true; file.value = ""; }
}
function merge(rs) {
  if (rs.length === 1) return rs[0];
  const tx = rs.flatMap(r => r.transactions.map(t => ({ ...t, file: r.file }))).sort((a, b) => a.date.localeCompare(b.date));
  const r0 = rs[0]; const sum = k => Math.round(rs.reduce((a, r) => a + r.totals[k], 0) * 100) / 100;
  return { ...r0, bankName: [...new Set(rs.map(r => r.bankName))].join(" + "), transactions: tx, totals: { in: sum("in"), out: sum("out"), net: sum("net") },
           reconciled: rs.every(r => r.reconciled), warnings: rs.flatMap(r => r.warnings.map(w => `${r.file}: ${w}`)), period: null, files: rs.length };
}
const cad = v => (v < 0 ? "−$" : "$") + Math.abs(v).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function prettyDate(iso){ const d=new Date(String(iso).slice(0,10)+"T12:00:00Z"); if(isNaN(d)) return iso||""; const day=d.getUTCDate(), y=d.getUTCFullYear(); return `${MON[d.getUTCMonth()]} ${day}, ${y}`; }
function render() {
  const r = current; $("#result").hidden = false;
  $("#r-bank").textContent = r.bankName + (r.kind === "card" ? " · credit card" : "") + (r.sample ? " · synthetic sample" : "");
  $("#r-count").textContent = r.transactions.length;
  $("#r-period").textContent = r.period ? `${prettyDate(r.period.start)} – ${prettyDate(r.period.end)}` : r.files ? `${r.files} statements combined` : "";
  $("#r-in").textContent = cad(r.totals.in); $("#r-out").textContent = cad(r.totals.out); $("#r-net").textContent = cad(r.totals.net);
  const chk = $("#r-check");
  chk.textContent = r.reconciled ? "✓ Balances match" : r.reconciled === false ? "⚠ Check totals" : "Totals not checkable";
  $("#r-warn").innerHTML = (r.reconciled ? `<div class="warn ok">✓ Every row and the opening and closing balances add up${r.opening !== null && r.opening !== undefined ? ` (opening ${cad(r.opening)} → closing ${cad(r.closing)})` : ""}.</div>` : "")
    + r.warnings.map(w => `<div class="warn">⚠ ${esc(w)}</div>`).join("");
  const list = r.transactions.slice(0, shown);
  $("#r-list").innerHTML = list.map((t, i) => { const d = new Date(t.date + "T12:00:00Z");
    const sub = t.check === "mismatch" ? "Doesn't match balance" : t.balance !== null ? "Balance " + cad(t.balance) : "";
    return `<button class="row" data-i="${i}"><div class="datebox"><small>${MON[d.getUTCMonth()]}</small><b>${d.getUTCDate()}</b></div><div class="t"><b>${esc(t.description)}</b>${sub ? `<span class="${t.check === "mismatch" ? "bad" : ""}">${sub}</span>` : ""}</div><div class="r"><b class="num ${t.amount > 0 ? "amt-in" : "amt-out"}">${t.amount > 0 ? "+" : ""}${cad(t.amount)}</b></div></button>`; }).join("");
  $("#r-showing").textContent = `showing ${list.length} of ${r.transactions.length}`;
  $("#more").hidden = r.transactions.length <= shown;
  $("#result").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}
$("#more").addEventListener("click", () => { shown = 1e9; render(); });
$("#r-list").addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (!b) return; const t = current.transactions[+b.dataset.i];
  $("#row-body").innerHTML = `<div class="eyebrow">${esc(prettyDate(t.date))}</div><h2 id="sh-row-h">${esc(t.description)}</h2><div class="big num ${t.amount > 0 ? "amt-in" : ""}">${t.amount > 0 ? "+" : ""}${cad(t.amount)}</div>
   <div class="facts"><div class="fact"><span>Balance after</span><b>${t.balance === null ? "Not shown" : cad(t.balance)}</b></div><div class="fact"><span>Balance check</span><b>${t.check === "ok" ? "✓ Matches" : t.check === "mismatch" ? "⚠ Doesn't match" : "n/a"}</b></div><div class="fact"><span>Page</span><b>${t.page}</b></div><div class="fact"><span>Type</span><b>${t.amount > 0 ? "Deposit" : "Withdrawal"}</b></div></div>`;
  $("#sh-row").showModal(); });
function save(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
const base = () => `${(current.bank || "statement")}-${current.period ? current.period.end : "export"}`;
$("#dl-csv").addEventListener("click", () => save(new Blob(["\ufeff" + toCSV(current)], { type: "text/csv;charset=utf-8" }), base() + ".csv"));
$("#dl-xlsx").addEventListener("click", async () => {
  await loadXLSX();
  const hasCat = current.transactions.some(t => t.category), multi = current.transactions.some(t => t.account > 0);
  const rows = current.transactions.map(t => ({ Date: t.date, Description: t.description, ...(hasCat ? { Category: t.category || "" } : {}), Withdrawal: t.amount < 0 ? -t.amount : null, Deposit: t.amount > 0 ? t.amount : null, Amount: t.amount, Balance: t.balance, "Balance check": t.check, ...(multi ? { Account: (t.account || 0) + 1 } : {}) }));
  const ws = XLSX.utils.json_to_sheet(rows); ws["!cols"] = [{ wch: 11 }, { wch: 48 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 13 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Transactions");
  const out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  save(new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), base() + ".xlsx");
});
$("#clear").addEventListener("click", () => { current = null; $("#result").hidden = true; $("#r-list").innerHTML = ""; window.scrollTo({ top: 0, behavior: "smooth" }); });
function showError(msg) { $("#result").hidden = false; $("#r-list").innerHTML = ""; $("#r-warn").innerHTML = `<div class="warn">⚠ ${esc(msg)}</div>`; $("#r-count").textContent = "0"; }
