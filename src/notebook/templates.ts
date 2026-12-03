/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Ready-made notebooks for common analyses. Each asks for the table and the few columns it
// needs (guessed from their names, always changeable), then writes plain, readable code that
// runs on the kernel: pandas for the data work, the engine (studio.run) for the statistics.
import type { KernelLanguage } from './jupyter';

export interface TemplateField { key: string; label: string; hint: string; guess: RegExp; optional?: boolean }

export interface NotebookTemplate {
  id: string;
  title: string;
  blurb: string;
  /** Languages it's written for. */
  languages: KernelLanguage[];
  fields: TemplateField[];
  cells: (lang: KernelLanguage, table: string, f: Record<string, string>) => Array<{ kind: 'code' | 'text'; source: string }>;
}

const q = (s: string) => JSON.stringify(s);
const v = (table: string) => table.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1').toLowerCase() || 'df';
const load = (lang: KernelLanguage, table: string) => lang === 'python'
  ? `import studio\nimport pandas as pd\n\n${v(table)} = studio.table(${q(table)})\n${v(table)}.head()`
  : `${v(table)} <- studio::table(${q(table)})\nhead(${v(table)})`;
/** R: a list of records (the engine's JSON) as a data frame; missing or nested fields become NA. */
const R_RECORDS = 'records <- function(x) {\n  keys <- unique(unlist(lapply(x, names)))\n  do.call(rbind, lapply(x, function(r) as.data.frame(setNames(lapply(keys, function(k) { v <- r[[k]]; if (is.null(v) || length(v) != 1) NA else v }), keys))))\n}\n';
const text = (source: string) => ({ kind: 'text' as const, source });
const code = (source: string) => ({ kind: 'code' as const, source });

export const TEMPLATES: NotebookTemplate[] = [
  {
    id: 'explore', title: 'Explore a table', blurb: 'Size, types, missing values, summaries and how the numbers relate.',
    languages: ['python', 'r'], fields: [],
    cells: (lang, t) => {
      const d = v(t);
      return lang === 'python' ? [
        text(`# Exploring ${t}\nWhat the table holds, what’s missing and how the columns relate.`),
        code(load(lang, t)),
        code(`# Size and types\nprint(f"{len(${d}):,} rows × {${d}.shape[1]} columns")\n${d}.dtypes.to_frame("type")`),
        code(`# Missing values, worst first\nmissing = ${d}.isna().mean().sort_values(ascending=False)\n(missing[missing > 0] * 100).round(1).to_frame("% missing")`),
        code(`# Summary of the numbers\n${d}.describe().T`),
        code(`# How the numbers relate\nimport matplotlib.pyplot as plt\ncorr = ${d}.select_dtypes("number").corr()\nplt.figure(figsize=(7, 6))\nplt.imshow(corr, cmap="RdBu", vmin=-1, vmax=1)\nplt.xticks(range(len(corr)), corr.columns, rotation=90)\nplt.yticks(range(len(corr)), corr.columns)\nplt.colorbar(shrink=0.8)\nplt.title("Correlation")\nplt.show()`),
      ] : [
        text(`# Exploring ${t}\nWhat the table holds, what’s missing and how the columns relate.`),
        code(load(lang, t)),
        code(`# Size and types\ncat(nrow(${d}), "rows ×", ncol(${d}), "columns\\n")\nstr(${d})`),
        code(`# Missing values, worst first\nmissing <- sort(colMeans(is.na(${d})) * 100, decreasing = TRUE)\nround(missing[missing > 0], 1)`),
        code(`# Summary of every column\nsummary(${d})`),
        code(`# How the numbers relate\nnums <- ${d}[sapply(${d}, is.numeric)]\nround(cor(nums, use = "pairwise.complete.obs"), 2)`),
      ];
    },
  },
  {
    id: 'predict', title: 'Predict a column', blurb: 'AutoML on the engine: models compared fairly, the champion scored on unseen rows.',
    languages: ['python', 'r'],
    fields: [{ key: 'target', label: 'Column to predict', hint: 'Yes/no, a category or a number', guess: /churn|target|label|converted|outcome|default|fraud|class|y$/i }],
    cells: (lang, t, f) => lang === 'python' ? [
      text(`# Predicting ${f.target}\nThe engine tries several model families with cross-validation, then scores the best one on rows it never saw.`),
      code(load(lang, t)),
      code(`# Train (this runs on the engine and can take a minute)\nres = studio.run("ml.automl", ${q(t)}, target=${q(f.target)})\nprint(f"Champion: {res['champion']['label']} · task: {res['task']}")\npd.DataFrame(res["test"].items(), columns=["metric", "test score"])`),
      code(`# Every model tried, best first\nboard = pd.DataFrame(res["leaderboard"])
board[[c for c in ["label", "cvMean", "cvSd"] if c in board]].rename(columns={"label": "model", "cvMean": "cross-validated score", "cvSd": "spread"})`),
    ] : [
      text(`# Predicting ${f.target}`),
      code(load(lang, t)),
      code(`res <- studio::run("ml.automl", ${q(t)}, target = ${q(f.target)})\ncat("Champion:", res$champion$label, "\\n")\nstr(res$test)`),
    ],
  },
  {
    id: 'ab', title: 'A/B test', blurb: 'Did a variant change the outcome? Effect, confidence interval and a traffic-split check.',
    languages: ['python', 'r'],
    fields: [
      { key: 'variant', label: 'Variant column', hint: 'Which group each row was in', guess: /variant|group|arm|treatment|bucket|experiment|version/i },
      { key: 'metric', label: 'Outcome', hint: '0/1 conversion or a number', guess: /convert|purchase|click|revenue|amount|outcome|success|churn/i },
    ],
    cells: (lang, t, f) => lang === 'python' ? [
      text(`# A/B test: ${f.metric} by ${f.variant}`),
      code(load(lang, t)),
      code(`# Rows in each group\n${v(t)}[${q(f.variant)}].value_counts()`),
      code(`res = studio.run("exp.ab_test", ${q(t)}, variant=${q(f.variant)}, metric=${q(f.metric)})\nprint("Traffic split looks", "wrong: check the assignment" if res["sampleRatio"]["mismatch"] else "as intended")\npd.DataFrame(res["variants"])`),
    ] : [
      text(`# A/B test: ${f.metric} by ${f.variant}`),
      code(load(lang, t)),
      code(`res <- studio::run("exp.ab_test", ${q(t)}, variant = ${q(f.variant)}, metric = ${q(f.metric)})\n${R_RECORDS}records(res$variants)`),
    ],
  },
  {
    id: 'forecast', title: 'Forecast', blurb: 'The next periods of a number over time, with a range, from models tested on the past.',
    languages: ['python', 'r'],
    fields: [
      { key: 'date', label: 'Date column', hint: 'When each row happened', guess: /date|time|day|month|week|period|created|ts$/i },
      { key: 'value', label: 'Number to forecast', hint: 'Summed per period', guess: /revenue|sales|amount|value|total|count|orders|units|charges/i },
    ],
    cells: (lang, t, f) => lang === 'python' ? [
      text(`# Forecasting ${f.value}`),
      code(load(lang, t)),
      code(`res = studio.run("ts.forecast", ${q(t)}, date=${q(f.date)}, value=${q(f.value)}, horizon=12)\nprint(f"Best model: {res['best']} · {res['frequency']} data, {res['points']} points")\nforecast = pd.DataFrame(res["forecast"])\nforecast`),
      code(`# The forecast with its range\nimport matplotlib.pyplot as plt\nforecast["date"] = pd.to_datetime(forecast["date"])\nplt.figure(figsize=(9, 4))\nplt.plot(forecast["date"], forecast["value"], color="#0071e3", marker="o")\nif forecast["lower"].notna().any():\n    plt.fill_between(forecast["date"], forecast["lower"], forecast["upper"], color="#0071e3", alpha=0.15)\nplt.title("Forecast of ${f.value}")\nplt.show()`),
    ] : [
      text(`# Forecasting ${f.value}`),
      code(load(lang, t)),
      code(`res <- studio::run("ts.forecast", ${q(t)}, date = ${q(f.date)}, value = ${q(f.value)}, horizon = 12)\n${R_RECORDS}records(res$forecast)`),
    ],
  },
  {
    id: 'cohorts', title: 'Cohort retention', blurb: 'Of the customers who started in a month, how many came back in the months after.',
    languages: ['python'],
    fields: [
      { key: 'id', label: 'Customer column', hint: 'Who each row is about', guess: /customer|user|client|account|member|id$/i },
      { key: 'date', label: 'Date column', hint: 'When they were active', guess: /date|time|day|created|ordered|ts$/i },
    ],
    cells: (_l, t, f) => {
      const d = v(t);
      return [
        text(`# Cohort retention\nEach row is the month customers first appeared; each column, months since then.`),
        code(load('python', t)),
        code(`# Month of each row, and each customer's first month\n${d}[${q(f.date)}] = pd.to_datetime(${d}[${q(f.date)}], errors="coerce")\n${d}["month"] = ${d}[${q(f.date)}].dt.to_period("M")\n${d}["cohort"] = ${d}.groupby(${q(f.id)})["month"].transform("min")\n${d}["months_since"] = (${d}["month"] - ${d}["cohort"]).apply(lambda p: p.n)`),
        code(`# Share of each cohort still active, by months since their start\ncounts = ${d}.groupby(["cohort", "months_since"])[${q(f.id)}].nunique().unstack(fill_value=0)\nretention = (counts.div(counts[0], axis=0) * 100).round(1)\nretention`),
        code(`import matplotlib.pyplot as plt\nplt.figure(figsize=(10, 5))\nplt.imshow(retention, cmap="Blues", aspect="auto", vmin=0, vmax=100)\nplt.yticks(range(len(retention)), retention.index.astype(str))\nplt.xlabel("Months since first activity")\nplt.colorbar(label="% still active")\nplt.title("Cohort retention")\nplt.show()`),
      ];
    },
  },
  {
    id: 'rfm', title: 'Customer segments (RFM)', blurb: 'Score customers on how recently, how often and how much they buy, then name the segments.',
    languages: ['python'],
    fields: [
      { key: 'id', label: 'Customer column', hint: 'Who bought', guess: /customer|user|client|account|member|id$/i },
      { key: 'date', label: 'Date column', hint: 'When they bought', guess: /date|time|day|created|ordered|ts$/i },
      { key: 'amount', label: 'Amount column', hint: 'How much they spent', guess: /amount|revenue|sales|total|price|spend|value|charges/i },
    ],
    cells: (_l, t, f) => {
      const d = v(t);
      return [
        text(`# Customer segments (RFM)\nRecency: days since the last purchase. Frequency: purchases. Monetary: total spent. Each is scored 1–5 by quintile.`),
        code(load('python', t)),
        code(`${d}[${q(f.date)}] = pd.to_datetime(${d}[${q(f.date)}], errors="coerce")\nnow = ${d}[${q(f.date)}].max() + pd.Timedelta(days=1)\nrfm = ${d}.groupby(${q(f.id)}).agg(recency=(${q(f.date)}, lambda s: (now - s.max()).days), frequency=(${q(f.date)}, "count"), monetary=(${q(f.amount)}, "sum"))\nrfm["R"] = pd.qcut(rfm["recency"].rank(method="first"), 5, labels=[5, 4, 3, 2, 1]).astype(int)\nrfm["F"] = pd.qcut(rfm["frequency"].rank(method="first"), 5, labels=[1, 2, 3, 4, 5]).astype(int)\nrfm["M"] = pd.qcut(rfm["monetary"].rank(method="first"), 5, labels=[1, 2, 3, 4, 5]).astype(int)\nrfm.head()`),
        code(`# Name the segments\ndef segment(r):\n    if r.R >= 4 and r.F >= 4: return "Champions"\n    if r.R >= 3 and r.F >= 3: return "Loyal"\n    if r.R >= 4: return "New"\n    if r.R <= 2 and r.F >= 3: return "At risk"\n    if r.R <= 2: return "Lost"\n    return "Needs attention"\n\nrfm["segment"] = rfm.apply(segment, axis=1)\nrfm.groupby("segment").agg(customers=("R", "size"), avg_spend=("monetary", "mean")).sort_values("customers", ascending=False).round(1)`),
      ];
    },
  },
  {
    id: 'clusters', title: 'Find groups (clustering)', blurb: 'Rows that look alike, grouped by the engine, with what makes each group different.',
    languages: ['python', 'r'], fields: [],
    cells: (lang, t) => lang === 'python' ? [
      text(`# Groups in ${t}\nThe engine picks how many groups fit best and describes each one.`),
      code(load(lang, t)),
      code(`res = studio.run("unsup.cluster", ${q(t)})\nprint(f"{res['k']} groups")\npd.DataFrame([{"group": p.get("label"), "rows": p.get("size"), "stands out for": ", ".join(f"{d['direction']} {d['feature']}" for d in p.get("distinctive", [])[:3])} for p in res["profiles"]])`),
      code(`# The groups on a map (similar rows sit close together)\nimport matplotlib.pyplot as plt\nm = pd.DataFrame(res["map"])\nplt.figure(figsize=(7, 5))\nplt.scatter(m["x"], m["y"], c=m["cluster"], cmap="tab10", s=10, alpha=0.7)\nplt.title("Groups")\nplt.axis("off")\nplt.show()`),
    ] : [
      text(`# Groups in ${t}`),
      code(load(lang, t)),
      code(`res <- studio::run("unsup.cluster", ${q(t)})\ncat(res$k, "groups\\n")\nstr(res$profiles[[1]])`),
    ],
  },
  {
    id: 'causal', title: 'Causal effect', blurb: 'What a treatment did to an outcome, adjusting for differences between who got it and who didn’t.',
    languages: ['python', 'r'],
    fields: [
      { key: 'treatment', label: 'Treatment column', hint: 'Yes/no: who got it', guess: /treat|promo|campaign|discount|offer|exposed|program|coupon/i },
      { key: 'outcome', label: 'Outcome', hint: 'What it might have changed', guess: /churn|convert|revenue|amount|spend|outcome|purchase|charges/i },
      { key: 'covariates', label: 'Adjust for', hint: 'Comma-separated columns that differ between the groups', guess: /age|tenure|income|region|gender|segment/i },
    ],
    cells: (lang, t, f) => {
      const cov = (f.covariates || '').split(',').map(s => s.trim()).filter(Boolean);
      return lang === 'python' ? [
        text(`# Effect of ${f.treatment} on ${f.outcome}\nPropensity weighting compares like with like; the balance table shows whether that worked.`),
        code(load(lang, t)),
        code(`res = studio.run("causal.propensity", ${q(t)}, treatment=${q(f.treatment)}, outcome=${q(f.outcome)}, covariates=${JSON.stringify(cov)}, method="aipw")\nprint(f"Effect ({res['estimand']}): {res['effect']:.4g}, 95% interval {res['ci'][0]:.4g} to {res['ci'][1]:.4g}")\nprint(f"{res['treated']:,} treated · {res['control']:,} not")`),
        code(`# Balance after adjustment (|SMD| under 0.1 is good)\npd.DataFrame(res["balance"])`),
      ] : [
        text(`# Effect of ${f.treatment} on ${f.outcome}`),
        code(load(lang, t)),
        code(`res <- studio::run("causal.propensity", ${q(t)}, treatment = ${q(f.treatment)}, outcome = ${q(f.outcome)}, covariates = list(${cov.map(q).join(', ')}), method = "aipw")\ncat("Effect:", res$effect, " interval:", unlist(res$ci), "\\n")`),
      ];
    },
  },
];

/** How well a column name fits a field: the earlier the word in its list, the better (Infinity: no fit). */
function fit(guess: RegExp, column: string): number {
  const words = guess.source.split('|');
  const i = words.findIndex(w => new RegExp(w, guess.flags).test(column));
  return i < 0 ? Infinity : i;
}

/** The column each field most likely means, from the names (best fit; a field never reuses another's). */
export function guessFields(t: NotebookTemplate, columns: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const used = new Set<string>();
  for (const f of t.fields) {
    if (f.key === 'covariates') {
      out[f.key] = columns.filter(c => f.guess.test(c) && !used.has(c)).slice(0, 4).join(', ');
      continue;
    }
    const free = columns.filter(c => !used.has(c));
    const ranked = free.map(c => [c, fit(f.guess, c)] as const).filter(([, n]) => n < Infinity).sort((a, b) => a[1] - b[1]);
    const pick = ranked[0]?.[0] ?? free[0] ?? '';
    out[f.key] = pick;
    if (pick) used.add(pick);
  }
  return out;
}
