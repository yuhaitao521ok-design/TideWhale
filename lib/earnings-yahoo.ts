import {
  YAHOO_BROWSER_HEADERS,
  resetYahooAuth,
  yahooAuth,
  yahooFetch,
  yahooHosts,
} from "@/lib/yahoo-auth";
import type {
  EarningsCalendarRow,
  EarningsDetail,
  EarningsForecastRow,
  EarningsSession,
  EarningsSurpriseRow,
  FinancialStatement,
} from "@/lib/earnings";

/**
 * 财报站的备用数据源（Yahoo）：Nasdaq 会拒绝部分云厂商出口（Cloudflare 上表现为 520）。
 *  - v1/finance/visualization      财报日历（需要 crumb）
 *  - v10/finance/quoteSummary      近几季 EPS 与未来预期（需要 crumb）
 *  - fundamentals-timeseries       年度三大报表
 */

const PAGE_SIZE = 100;
const MAX_PAGES = 5;
const TIMEOUT_MS = 10_000;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** 需要 crumb 的请求：授权失效时重新握手一次，其他错误直接抛出 */
async function authed(path: string, body?: unknown): Promise<unknown> {
  for (let attempt = 0; ; attempt += 1) {
    const auth = await yahooAuth();
    const url = `${yahooHosts()[1]}${path}&crumb=${encodeURIComponent(auth.crumb)}`;
    const response = await yahooFetch(url, {
      method: body ? "POST" : "GET",
      headers: {
        ...YAHOO_BROWSER_HEADERS,
        Cookie: auth.cookie,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if ((response.status === 401 || response.status === 403) && attempt === 0) {
      resetYahooAuth();
      continue;
    }
    if (!response.ok) throw new Error(`Yahoo 财报接口异常（${response.status}）`);
    return response.json();
  }
}

function sessionOf(type: unknown, startsAt: unknown): EarningsSession {
  if (type === "BMO") return "pre";
  if (type === "AMC") return "post";
  // TAS = 给出了具体时间；其余（TNS）是未公布时段，时间只是占位
  if (type !== "TAS" || typeof startsAt !== "string") return "unknown";
  const date = new Date(startsAt);
  if (Number.isNaN(date.getTime())) return "unknown";
  const [hour, minute] = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(date)
    .split(":")
    .map(Number);
  const minutes = hour * 60 + minute;
  return minutes <= 9 * 60 + 30 ? "pre" : minutes >= 16 * 60 ? "post" : "unknown";
}

interface CalendarDocument {
  columns?: Array<{ id?: string }>;
  rows?: unknown[][];
}

export function parseYahooCalendar(document: CalendarDocument, date: string): EarningsCalendarRow[] {
  const at = new Map((document.columns ?? []).map((column, index) => [column.id, index]));
  return (document.rows ?? []).flatMap((row) => {
    const get = (id: string) => row[at.get(id) ?? -1];
    const symbol = String(get("ticker") ?? "").trim().toUpperCase();
    // 5 位且以 F / Y 结尾的是场外交易的外国股票，Nasdaq 日历里也没有
    if (!symbol || /^[A-Z]{4}[FY]$/.test(symbol)) return [];
    const event = get("eventname");
    return [
      {
        symbol,
        name: String(get("companyshortname") ?? symbol).trim(),
        date,
        session: sessionOf(get("startdatetimetype"), get("startdatetime")),
        marketCap: num(get("intradaymarketcap")),
        fiscalQuarterEnding:
          typeof event === "string" ? (/^[QH]\d \d{4}/.exec(event)?.[0] ?? null) : null,
        epsForecast: num(get("epsestimate")),
        estimates: null,
        lastYearEps: null,
      },
    ];
  });
}

export async function yahooEarningsCalendar(date: string): Promise<EarningsCalendarRow[]> {
  const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const rows = new Map<string, EarningsCalendarRow>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = (await authed("/v1/finance/visualization?lang=en-US&region=US", {
      entityIdType: "sp_earnings",
      sortField: "intradaymarketcap",
      sortType: "DESC",
      offset: page * PAGE_SIZE,
      size: PAGE_SIZE,
      includeFields: [
        "ticker",
        "companyshortname",
        "intradaymarketcap",
        "eventname",
        "startdatetime",
        "startdatetimetype",
        "epsestimate",
      ],
      query: {
        operator: "and",
        operands: [
          { operator: "eq", operands: ["region", "us"] },
          {
            operator: "or",
            operands: [
              { operator: "eq", operands: ["eventtype", "EAD"] },
              { operator: "eq", operands: ["eventtype", "ERA"] },
            ],
          },
          { operator: "gte", operands: ["startdatetime", date] },
          { operator: "lt", operands: ["startdatetime", next] },
        ],
      },
    })) as { finance?: { result?: Array<{ total?: number; documents?: CalendarDocument[] }> | null } };
    const result = data.finance?.result?.[0];
    if (!result) throw new Error("Yahoo 没有返回财报日历");
    const document = result.documents?.[0] ?? {};
    for (const row of parseYahooCalendar(document, date)) {
      if (!rows.has(row.symbol)) rows.set(row.symbol, row);
    }
    if ((page + 1) * PAGE_SIZE >= (result.total ?? 0) || !document.rows?.length) break;
  }
  return [...rows.values()];
}

type Raw = { raw?: number; fmt?: string } | null | undefined;

/** "2026-09-30" → "Sep 2026"，与 Nasdaq 的写法一致 */
function monthLabel(iso: string | undefined): string {
  const match = /^(\d{4})-(\d{2})/.exec(iso ?? "");
  return match ? `${MONTHS[Number(match[2]) - 1]} ${match[1]}` : "";
}

export interface YahooEarningsSummary {
  earningsHistory?: {
    history?: Array<{ quarter?: Raw; epsActual?: Raw; epsEstimate?: Raw; surprisePercent?: Raw }>;
  };
  earningsTrend?: {
    trend?: Array<{
      period?: string;
      endDate?: string;
      earningsEstimate?: { avg?: Raw; high?: Raw; low?: Raw; numberOfAnalysts?: Raw };
    }>;
  };
}

export function parseYahooEps(summary: YahooEarningsSummary): {
  surprise: EarningsSurpriseRow[];
  forecast: EarningsForecastRow[];
} {
  const surprise = (summary.earningsHistory?.history ?? [])
    .map((row) => {
      const ratio = num(row.surprisePercent?.raw);
      return {
        fiscalQuarterEnd: monthLabel(row.quarter?.fmt),
        reportedAt: null,
        eps: num(row.epsActual?.raw),
        consensus: num(row.epsEstimate?.raw),
        surprisePercent: ratio === null ? null : ratio * 100,
      };
    })
    .filter((row) => row.fiscalQuarterEnd && row.eps !== null)
    .reverse(); // Yahoo 从旧到新，页面从新到旧

  const forecast = (summary.earningsTrend?.trend ?? [])
    .filter((row) => row.period?.endsWith("q") && !row.period.startsWith("-"))
    .map((row) => ({
      fiscalEnd: monthLabel(row.endDate),
      consensusEps: num(row.earningsEstimate?.avg?.raw),
      high: num(row.earningsEstimate?.high?.raw),
      low: num(row.earningsEstimate?.low?.raw),
      estimates: num(row.earningsEstimate?.numberOfAnalysts?.raw),
    }))
    .filter((row) => row.fiscalEnd && row.consensusEps !== null);

  return { surprise, forecast };
}

export async function yahooEarningsEps(symbol: string) {
  const data = (await authed(
    `/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=earningsHistory,earningsTrend`,
  )) as { quoteSummary?: { result?: YahooEarningsSummary[] | null } };
  const result = data.quoteSummary?.result?.[0];
  if (!result) throw new Error("Yahoo 没有返回 EPS 数据");
  return parseYahooEps(result);
}

const STATEMENTS = {
  income: {
    title: "利润表",
    rows: [
      ["OperatingRevenue", "Total Revenue"],
      ["CostOfRevenue", "Cost of Revenue"],
      ["GrossProfit", "Gross Profit"],
      ["ResearchAndDevelopment", "Research and Development"],
      ["SellingGeneralAndAdministration", "Sales, General and Admin."],
      ["OperatingIncome", "Operating Income"],
      ["PretaxIncome", "Earnings Before Tax"],
      ["TaxProvision", "Income Tax"],
      ["NetIncome", "Net Income"],
    ],
  },
  balance: {
    title: "资产负债表",
    rows: [
      ["CashAndCashEquivalents", "Cash and Cash Equivalents"],
      ["CurrentAssets", "Total Current Assets"],
      ["TotalAssets", "Total Assets"],
      ["CurrentLiabilities", "Total Current Liabilities"],
      ["LongTermDebt", "Long-Term Debt"],
      ["TotalLiabilitiesNetMinorityInterest", "Total Liabilities"],
      ["StockholdersEquity", "Total Equity"],
    ],
  },
  cashflow: {
    title: "现金流",
    rows: [
      ["OperatingCashFlow", "Net Cash Flow-Operating"],
      ["CapitalExpenditure", "Capital Expenditures"],
      ["InvestingCashFlow", "Net Cash Flows-Investing"],
      ["FinancingCashFlow", "Net Cash Flows-Financing"],
      ["FreeCashFlow", "Free Cash Flow"],
    ],
  },
} as const;

type TimeseriesResult = { meta?: { type?: string[] } } & Record<string, unknown>;

export function parseYahooStatements(results: TimeseriesResult[]): EarningsDetail["statements"] {
  const series = new Map<string, Map<string, number>>();
  for (const result of results) {
    const type = result.meta?.type?.[0];
    if (!type) continue;
    const points = result[type] as
      | Array<{ asOfDate?: string; reportedValue?: Raw } | null>
      | undefined;
    const values = new Map<string, number>();
    for (const point of points ?? []) {
      const value = num(point?.reportedValue?.raw);
      if (point?.asOfDate && value !== null) values.set(point.asOfDate, value);
    }
    if (values.size > 0) series.set(type.replace(/^annual/, ""), values);
  }

  const build = (key: keyof typeof STATEMENTS): FinancialStatement | null => {
    const { title, rows } = STATEMENTS[key];
    const found = rows.flatMap(([type, label]) => {
      const values = series.get(type);
      return values ? [{ label, values }] : [];
    });
    const dates = [...new Set(found.flatMap((row) => [...row.values.keys()]))]
      .sort()
      .reverse()
      .slice(0, 4);
    if (dates.length === 0) return null;
    return {
      title,
      periods: dates,
      rows: found.map((row) => ({
        label: row.label,
        values: dates.map((date) => row.values.get(date) ?? null),
      })),
    };
  };

  return { income: build("income"), balance: build("balance"), cashflow: build("cashflow") };
}

export async function yahooStatements(symbol: string): Promise<EarningsDetail["statements"]> {
  const types = Object.values(STATEMENTS)
    .flatMap((item) => item.rows.map(([type]) => `annual${type}`))
    .join(",");
  const id = encodeURIComponent(symbol);
  const now = Math.floor(Date.now() / 1000);
  const response = await yahooFetch(
    `${yahooHosts()[0]}/ws/fundamentals-timeseries/v1/finance/timeseries/${id}` +
      `?symbol=${id}&type=${types}&period1=${now - 6 * 365 * 86_400}&period2=${now}`,
    { headers: YAHOO_BROWSER_HEADERS, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) },
  );
  if (!response.ok) throw new Error(`Yahoo 报表接口异常（${response.status}）`);
  const data = (await response.json()) as { timeseries?: { result?: TimeseriesResult[] | null } };
  return parseYahooStatements(data.timeseries?.result ?? []);
}
