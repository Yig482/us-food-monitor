// Pulls XBRL "company facts" from SEC EDGAR (data.sec.gov) and turns them into
// comparable trailing-twelve-month (TTM), annual and quarterly metrics.

export const COMPANIES = [
  { ticker: "GIS", cik: 40704, name: "General Mills", short: "General Mills" },
  { ticker: "KHC", cik: 1637459, name: "Kraft Heinz", short: "Kraft Heinz" },
  { ticker: "MDLZ", cik: 1103982, name: "Mondelez International", short: "Mondelez" },
  { ticker: "HSY", cik: 47111, name: "The Hershey Company", short: "Hershey" },
  { ticker: "CAG", cik: 23217, name: "Conagra Brands", short: "Conagra" },
  { ticker: "CPB", cik: 16732, name: "The Campbell's Company", short: "Campbell's" },
  { ticker: "HRL", cik: 48465, name: "Hormel Foods", short: "Hormel" },
  { ticker: "SJM", cik: 91419, name: "J.M. Smucker", short: "Smucker" },
  { ticker: "MKC", cik: 63754, name: "McCormick & Company", short: "McCormick" },
  { ticker: "POST", cik: 1530950, name: "Post Holdings", short: "Post" },
];

// Priority lists: for each period the first tag with a value wins. Companies
// switch tags over the years, so tags are merged period by period.
const TAGS = {
  revenue: ["RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "Revenues", "SalesRevenueNet", "SalesRevenueGoodsNet"],
  cogs: ["CostOfGoodsAndServicesSold", "CostOfRevenue", "CostOfGoodsSold"],
  sga: ["SellingGeneralAndAdministrativeExpense"],
  selling: ["SellingAndMarketingExpense", "MarketingAndAdvertisingExpense", "SellingExpense"],
  admin: ["GeneralAndAdministrativeExpense"],
  opInc: ["OperatingIncomeLoss"],
  netInc: ["NetIncomeLoss", "ProfitLoss"],
  da: ["DepreciationDepletionAndAmortization", "DepreciationAndAmortization", "DepreciationAmortizationAndAccretionNet"],
  dep: ["Depreciation"],
  amort: ["AmortizationOfIntangibleAssets"],
  cfo: ["NetCashProvidedByUsedInOperatingActivities"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
  dividends: ["PaymentsOfDividendsCommonStock", "PaymentsOfDividends"],
  impairCombined: ["GoodwillAndIntangibleAssetImpairment"],
  impairGoodwill: ["GoodwillImpairmentLoss"],
  impairIntangible: ["ImpairmentOfIntangibleAssetsExcludingGoodwill", "ImpairmentOfIntangibleAssetsIndefinitelivedExcludingGoodwill"],
  // balance sheet (instants)
  inventory: ["InventoryNet", "InventoryGross"],
  receivables: ["AccountsReceivableNetCurrent", "ReceivablesNetCurrent", "AccountsNotesAndLoansReceivableNetCurrent", "AccountsAndOtherReceivablesNetCurrent"],
  payables: ["AccountsPayableCurrent", "AccountsPayableTradeCurrent"],
  assets: ["Assets"],
  equity: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
  cash: ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"],
  ltdNoncurrent: ["LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations"],
  ltdCurrent: ["LongTermDebtCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent"],
  shortBorrow: ["ShortTermBorrowings", "CommercialPaper"],
  debtCurrent: ["DebtCurrent"],
  debtTotal: ["DebtLongtermAndShorttermCombinedAmount"],
  ltdInclCurrent: ["LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities", "LongTermDebt"],
};
const INSTANT = new Set(["inventory", "receivables", "payables", "assets", "equity", "cash", "ltdNoncurrent", "ltdCurrent", "shortBorrow", "debtCurrent", "debtTotal", "ltdInclCurrent"]);

const DAY = 86400000;
const d = (s) => Date.parse(s + "T00:00:00Z");
const days = (a, b) => Math.round((d(b) - d(a)) / DAY);
const near = (a, b, tol = 10) => Math.abs(days(a, b)) <= tol;

// Build { durations: [{start,end,val,filed,form,accn}], instants: [{end,val,...}] } per concept
function extract(facts, concept) {
  const g = facts["us-gaap"] || {};
  const tags = TAGS[concept];
  const byKey = new Map();
  tags.forEach((tag, priority) => {
    const units = g[tag] && g[tag].units && g[tag].units.USD;
    if (!units) return;
    for (const v of units) {
      if (!/^10-[KQ]/.test(v.form || "")) continue;
      const key = (v.start || "") + "|" + v.end;
      const prev = byKey.get(key);
      // lower priority index wins; for same tag prefer most recent filing (restated figures)
      if (!prev || priority < prev.priority || (priority === prev.priority && v.filed > prev.filed)) {
        byKey.set(key, { start: v.start, end: v.end, val: v.val, filed: v.filed, form: v.form, accn: v.accn, priority });
      }
    }
  });
  return [...byKey.values()];
}

class Series {
  constructor(rows, instant) {
    this.instant = instant;
    this.rows = rows;
  }
  at(end) {
    // instant value at (or within a few days of) a date
    let best = null;
    for (const r of this.rows) if (!r.start && near(r.end, end, 5)) if (!best || Math.abs(days(r.end, end)) < Math.abs(days(best.end, end))) best = r;
    return best ? best.val : null;
  }
  dur(end, minDays, maxDays) {
    let best = null;
    for (const r of this.rows) {
      if (!r.start || !near(r.end, end, 5)) continue;
      const len = days(r.start, r.end);
      if (len >= minDays && len <= maxDays && (!best || days(best.start, best.end) < len)) best = r;
    }
    return best;
  }
  annual(end) {
    const r = this.dur(end, 350, 380);
    return r ? r.val : null;
  }
  // Year-to-date value ending at `end` (longest duration under a year)
  ytd(end) {
    return this.dur(end, 80, 300);
  }
  quarter(end) {
    const r = this.dur(end, 80, 100);
    return r ? r.val : null;
  }
}

function buildCompany(meta, json) {
  const facts = json.facts || {};
  const S = {};
  for (const c of Object.keys(TAGS)) S[c] = new Series(extract(facts, c), INSTANT.has(c));

  // Fiscal year ends = end dates of annual revenue periods from 10-K filings
  const fyEnds = [...new Set(S.revenue.rows.filter((r) => r.start && r.form.startsWith("10-K") && days(r.start, r.end) >= 350 && days(r.start, r.end) <= 380).map((r) => r.end))].sort();
  // Period ends we can compute TTM for: every 10-Q / 10-K period end of revenue
  const allEnds = [...new Set(S.revenue.rows.filter((r) => r.start).map((r) => r.end))].sort();
  const latestEnd = allEnds[allEnds.length - 1];

  const prevFyEnd = (end) => [...fyEnds].reverse().find((e) => d(e) < d(end) - 20 * DAY);
  const yearBefore = (end) => allEnds.find((e) => near(e, new Date(d(end) - 364 * DAY).toISOString().slice(0, 10), 10));

  // Derived concepts with fallbacks
  const flowGet = {
    sga: (fn) => {
      const v = fn(S.sga);
      if (v != null) return v;
      const a = fn(S.selling), b = fn(S.admin);
      return a != null && b != null ? a + b : null;
    },
    impair: (fn) => {
      const v = fn(S.impairCombined);
      if (v != null) return v;
      const a = fn(S.impairGoodwill), b = fn(S.impairIntangible);
      return a == null && b == null ? null : (a || 0) + (b || 0);
    },
    da: (fn) => {
      const v = fn(S.da);
      if (v != null) return v;
      const a = fn(S.dep), b = fn(S.amort);
      return a != null ? a + (b || 0) : null;
    },
  };
  const flow = (concept, fn) => (flowGet[concept] ? flowGet[concept](fn) : fn(S[concept]));

  // TTM for a flow concept at period end E
  function ttm(concept, E, zero = false) {
    return flow(concept, (s) => {
      const a = s.annual(E);
      if (a != null) return a;
      const fy = prevFyEnd(E);
      if (!fy) return null;
      let fyVal = s.annual(fy);
      let cur = s.ytd(E);
      if (zero) {
        // sparse items (impairments): missing pieces mean "none reported"
        const len = cur ? days(cur.start, cur.end) : null;
        let prior = null;
        if (cur) for (const r of s.rows) if (r.start && near(r.end, new Date(d(E) - 364 * DAY).toISOString().slice(0, 10), 10) && Math.abs(days(r.start, r.end) - len) <= 10) prior = r;
        if (fyVal == null && !cur && !prior) return null;
        return (fyVal || 0) + (cur ? cur.val : 0) - (prior ? prior.val : 0);
      }
      if (fyVal == null || !cur) return null;
      const curLen = days(cur.start, cur.end);
      // prior-year YTD of the same length
      let prior = null;
      for (const r of s.rows) {
        if (!r.start) continue;
        if (near(r.end, new Date(d(E) - 364 * DAY).toISOString().slice(0, 10), 10) && Math.abs(days(r.start, r.end) - curLen) <= 10) prior = r;
      }
      if (!prior) return null;
      return fyVal + cur.val - prior.val;
    });
  }
  // Single-quarter value (Q4 = FY - 9M YTD)
  function q(concept, E) {
    return flow(concept, (s) => {
      const v = s.quarter(E);
      if (v != null) return v;
      const a = s.annual(E);
      if (a == null) return null;
      for (const r of s.rows) {
        if (!r.start) continue;
        const len = days(r.start, r.end);
        if (len >= 250 && len <= 290 && d(r.end) < d(E) && d(r.end) > d(E) - 120 * DAY) return a - r.val;
      }
      return null;
    });
  }
  const inst = (concept, E) => S[concept].at(E);
  function totalDebt(E) {
    const direct = inst("debtTotal", E);
    if (direct != null) return direct;
    const non = inst("ltdNoncurrent", E);
    if (non == null) {
      const incl = inst("ltdInclCurrent", E);
      return incl == null ? null : incl + (inst("shortBorrow", E) || 0);
    }
    const dc = inst("debtCurrent", E);
    if (dc != null) return non + dc;
    return non + (inst("ltdCurrent", E) || 0) + (inst("shortBorrow", E) || 0);
  }

  function metricsAt(E, getFlow, getImpair) {
    const rev = getFlow("revenue", E), cogs = getFlow("cogs", E), sga = getFlow("sga", E), op = getFlow("opInc", E),
      ni = getFlow("netInc", E), da = getFlow("da", E), cfo = getFlow("cfo", E), capex = getFlow("capex", E), div = getFlow("dividends", E);
    const inv = inst("inventory", E), rec = inst("receivables", E), pay = inst("payables", E), cash = inst("cash", E), eq = inst("equity", E), assets = inst("assets", E);
    const debt = totalDebt(E);
    const r = (a, b) => (a == null || b == null || b === 0 ? null : a / b);
    const impair = getImpair ? getImpair(E) || 0 : 0;
    const ebitda = op != null && da != null ? op + da + impair : null;
    const invDays = inv != null && cogs ? (inv / cogs) * 365 : null;
    const recDays = rec != null && rev ? (rec / rev) * 365 : null;
    const payDays = pay != null && cogs ? (pay / cogs) * 365 : null;
    const fcf = cfo != null && capex != null ? cfo - capex : null;
    const netDebt = debt != null && cash != null ? debt - cash : null;
    return {
      impairments: impair, revenue: rev, grossProfit: rev != null && cogs != null ? rev - cogs : null, ebitda, opInc: op, netInc: ni, fcf,
      grossMargin: rev != null && cogs != null ? (rev - cogs) / rev : null,
      ebitdaMargin: r(ebitda, rev), opMargin: r(op, rev), netMargin: r(ni, rev), sgaPct: r(sga, rev),
      invDays, recDays, payDays,
      ccc: invDays != null && recDays != null && payDays != null ? invDays + recDays - payDays : null,
      totalDebt: debt, cash, netDebt, ndEbitda: ebitda != null && ebitda > 0 ? r(netDebt, ebitda) : null,
      roe: eq != null && eq > 0 ? r(ni, eq) : null, equity: eq, assets,
      fcfMargin: r(fcf, rev), fcfConversion: r(fcf, ni), payout: r(div, ni),
    };
  }

  // Latest TTM and the year-ago TTM for growth
  const ttmNow = metricsAt(latestEnd, ttm, (e) => ttm("impair", e, true));
  const yAgo = yearBefore(latestEnd);
  const revYearAgo = yAgo ? ttm("revenue", yAgo) : null;
  ttmNow.revGrowth = ttmNow.revenue != null && revYearAgo ? ttmNow.revenue / revYearAgo - 1 : null;
  const latestQRev = q("revenue", latestEnd), yAgoQRev = yAgo ? q("revenue", yAgo) : null;
  ttmNow.qRevGrowth = latestQRev != null && yAgoQRev ? latestQRev / yAgoQRev - 1 : null;

  // Last 5 fiscal years
  const annual = fyEnds.slice(-5).map((E) => {
    const m = metricsAt(E, (c, e) => flow(c, (s) => s.annual(e)), (e) => flow("impair", (s) => s.annual(e)));
    return { period: E, ...pick(m, ["revenue", "grossMargin", "ebitdaMargin", "opMargin", "netMargin", "ccc", "ndEbitda", "roe", "fcfMargin"]) };
  });

  // Last 12 quarters (single-quarter figures)
  const qEnds = allEnds.filter((e) => d(e) > d(latestEnd) - 3 * 366 * DAY);
  const quarterly = qEnds
    .map((E) => {
      const rev = q("revenue", E), cogs = q("cogs", E), op = q("opInc", E);
      const ya = yearBefore(E);
      const yaRev = ya ? q("revenue", ya) : null;
      return {
        period: E,
        revenue: rev,
        grossMargin: rev != null && cogs != null ? (rev - cogs) / rev : null,
        opMargin: rev != null && op != null ? op / rev : null,
        revGrowth: rev != null && yaRev ? rev / yaRev - 1 : null,
      };
    })
    .filter((x) => x.revenue != null);

  // Latest filing (from the facts' own filing metadata)
  let latest = null;
  for (const c of ["revenue", "netInc", "assets"]) for (const r of S[c].rows) if (!latest || r.filed > latest.filed) latest = r;
  const filing = latest
    ? {
        form: latest.form,
        filed: latest.filed,
        period: latestEnd,
        url: `https://www.sec.gov/Archives/edgar/data/${meta.cik}/${latest.accn.replace(/-/g, "")}/${latest.accn}-index.htm`,
      }
    : null;

  return {
    ...meta,
    entityName: json.entityName,
    fiscalYearEnd: fyEnds[fyEnds.length - 1] || null,
    ttmEnd: latestEnd,
    filing,
    ttm: ttmNow,
    annual,
    quarterly,
  };
}

function pick(o, keys) {
  const out = {};
  keys.forEach((k) => (out[k] = o[k]));
  return out;
}

export async function fetchCompanyFacts(cik, userAgent) {
  const url = `https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, "0")}.json`;
  const res = await fetch(url, { headers: { "User-Agent": userAgent, Accept: "application/json" } });
  if (!res.ok) throw new Error(`SEC ${res.status} for CIK ${cik}`);
  return res.json();
}

// Fetch all companies with limited concurrency (SEC asks for <= 10 requests/second)
export async function buildSector({ userAgent }) {
  const out = [];
  const errors = [];
  const queue = COMPANIES.slice();
  async function worker() {
    while (queue.length) {
      const meta = queue.shift();
      try {
        const json = await fetchCompanyFacts(meta.cik, userAgent);
        out.push(buildCompany(meta, json));
      } catch (e) {
        errors.push({ ticker: meta.ticker, error: String(e.message || e) });
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  out.sort((a, b) => COMPANIES.findIndex((c) => c.ticker === a.ticker) - COMPANIES.findIndex((c) => c.ticker === b.ticker));
  return { generatedAt: new Date().toISOString(), source: "SEC EDGAR XBRL company facts (data.sec.gov)", companies: out, errors };
}

export { buildCompany };
