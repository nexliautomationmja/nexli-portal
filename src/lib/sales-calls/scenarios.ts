import { AGENCY } from "@/lib/drs-pricing";

/**
 * The ad-spend scenarios post from the Nexli library (Dec 10 2026, Marcel:
 * "add right below the pricing … that same post to show the numbers … right
 * under the terms … the 2nd post" of nexli.net/educational-library). The
 * same math and words as the site's post (nexli.net lib/education-library.ts
 * SCENARIO_DATA + the 'ad-spend-scenarios' caption, lib/roas-calc.ts
 * runScenario and its VSL benchmarks for high-income earners): best case,
 * average and below average from one month of ads at the budget the
 * prospect picks, each new client a $30,000 planning engagement. Copied, not
 * shared (the site is its own repo): keep the numbers in step by hand when
 * the site's change. Client-safe.
 */

export type ScenarioCase = "best" | "average" | "worst";

export interface ScenarioOutcome {
  calls: number;
  /** Booked calls that happen. */
  held: number;
  /** Rounded the way the calculator's sheet rounds: what revenue is built on. */
  clients: number;
  revenue: number;
  roas: number;
}

export interface ScenarioData {
  /** One new client's fee. */
  price: number;
  /** How long dialing in the messaging typically takes (the ramp card). */
  testingDays: number;
  /** The budget the cards open on. */
  start: number;
  runs: { spend: number; cases: Record<ScenarioCase, ScenarioOutcome> }[];
  /** The calculator's inputs per case: cost per booked call, show-up % and close %. */
  inputs: Record<ScenarioCase, { cpbc: number; show: number; close: number }>;
}

/** nexli.net lib/roas-calc.ts VSL_GRID.b2c: [cost per lead, cost per booked call, show %, close %]. */
const VSL_B2C: Record<ScenarioCase, { cpl: number; cpbc: number; show: number; close: number }> = {
  best: { cpl: 70, cpbc: 150, show: 70, close: 40 },
  average: { cpl: 100, cpbc: 200, show: 50, close: 30 },
  worst: { cpl: 200, cpbc: 400, show: 30, close: 10 },
};

/** Sheets' ROUND: half away from zero, on a 15-significant-digit value (nexli.net roas-calc sheetRound). */
function sheetRound(x: number): number {
  if (!Number.isFinite(x)) return 0;
  const clean = Number(x.toPrecision(15));
  return Math.sign(clean) * Math.round(Math.abs(clean));
}

/** nexli.net roas-calc runScenario, the parts the cards show. */
function runScenario(spend: number, price: number, s: (typeof VSL_B2C)[ScenarioCase]): ScenarioOutcome {
  const calls = s.cpbc > 0 ? spend / s.cpbc : 0;
  const showed = (calls * s.show) / 100;
  const clients = sheetRound((showed * s.close) / 100);
  const revenue = clients * price;
  return { calls: Math.round(calls), held: Math.round(showed), clients, revenue, roas: spend > 0 ? revenue / spend : 0 };
}

const CASES: ScenarioCase[] = ["best", "average", "worst"];

export const SCENARIO_PRICE = 30_000;
/** $5,000 (the minimum ad budget), $10,000 and $15,000 a month. */
export const SCENARIO_SPENDS = [AGENCY.MIN_AD_BUDGET_CENTS / 100, 10_000, 15_000];
/** nexli.net lib/agency-offer.ts AGENCY_ENGAGEMENT_LOW / HIGH: what planning engagements usually run. */
const ENGAGEMENT_LOW = 15_000;
const ENGAGEMENT_HIGH = 55_000;

export const SCENARIOS: ScenarioData = {
  price: SCENARIO_PRICE,
  testingDays: 90,
  start: 10_000,
  runs: SCENARIO_SPENDS.map((spend) => ({
    spend,
    cases: Object.fromEntries(CASES.map((k) => [k, runScenario(spend, SCENARIO_PRICE, VSL_B2C[k])])) as Record<ScenarioCase, ScenarioOutcome>,
  })),
  inputs: Object.fromEntries(CASES.map((k) => [k, { cpbc: VSL_B2C[k].cpbc, show: VSL_B2C[k].show, close: VSL_B2C[k].close }])) as ScenarioData["inputs"],
};

/** The slides, in the post's order: the ramp straight after the three cases. */
export const SCENARIO_VIEWS = ["cover", "best", "average", "worst", "ramp", "compare", "assumptions"] as const;
export type ScenarioView = (typeof SCENARIO_VIEWS)[number];

export const ROAS_CALCULATOR_URL = "https://www.nexli.net/roas-calculator";

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const usdShort = (n: number) => `$${Math.round(n / 1000)}K`;

/** The post's caption, as on the site, with "the price carousel" pointing at the pricing just above it on this page. */
export const SCENARIO_CAPTION = `What your ad budget could turn into: best case, average and below average.\n\nTap ${SCENARIO_SPENDS.map(usdShort)
  .join(", ")
  .replace(
    /, ([^,]*)$/,
    " or $1"
  )} a month on any slide and every slide moves with it. The math is the ROAS calculator’s: its benchmarks for cost per booked call, show-up rate and close rate, with each new client a ${usd(SCENARIO_PRICE)} tax planning engagement. Planning engagements usually run ${usd(ENGAGEMENT_LOW)} to ${usd(ENGAGEMENT_HIGH)}.\n\nTypically, the first ${SCENARIOS.testingDays} days are testing: dialing in the angles and messaging that work for your firm, and it’s different for every business and every ad account. Think of your first property deal: you invest in it, build it up, then sell. Once the messaging is dialed in, that’s when the better scenarios come into reach.\n\nIt counts your ad spend, not our fee: that’s the pricing above. Benchmark inputs, not a forecast for your firm. Run it with your own fee and budget in the calculator.`;
