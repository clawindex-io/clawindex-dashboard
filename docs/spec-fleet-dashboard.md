# Implementation Spec — Economics Fleet Dashboard (MVP)

## Who it is for

A finance / back-office person who owns cost accountability but is NOT technical.
They do not investigate telemetry. They scan the fleet, see which agents deviate
from normal, and FORWARD that to the app owner or SRE. The dashboard's job is to
produce a forwardable, plain-language observation — not to explain, not to judge,
not to let them explore.

## Core principle: present, do not judge

The dashboard shows each agent's metrics against the fleet's typical value. It
does NOT apply thresholds, flags, verdicts, or "this is bad" framing. A 100%
escalation rate might be correct for an agent handling huge expense reports — the
tool cannot know the business context, so it does not editorialize. It shows the
number and the fleet-relative comparison; the human supplies the judgment.

No statistical framing (no standard deviation, no percentiles, no sigma). The
comparison is a plain multiple or difference against the fleet TYPICAL value:
"3x typical", "$25 above typical", "40% vs 8% typical". This is the language a
person carries into a budget meeting.

## Data source

Single fetch: GET /v1/agents (optionally with since/until; default is the API's
trailing 30 days). All computation is client-side from that array. No new
collector endpoint for MVP. The fleet "typical" values are computed in the
browser.

## Typical (median), computed honestly

The baseline for each metric is the MEDIAN across agents ("typical agent"), not
the mean — the median is robust to the outliers this tool exists to surface (one
$30 agent must not drag the baseline up and shrink everyone's apparent deviation).

Per metric, compute the median only over agents that HAVE that metric:
- Cost median: only over agents with a non-null estimated_cost_usd. Uncostable
  agents (null) are excluded so they do not drag "typical cost" toward zero.
- Same principle for every metric — exclude nulls from that metric's median.

Label it "typical" in the UI, not "median" (the user should not need the term).

### Small-fleet handling

Introduce a named constant MIN_FLEET_SIZE_FOR_TYPICAL (default 10), documented
as a chosen constant rather than a statistically derived cutoff. Make it
configurable alongside the collector base URL, not hardcoded.

When the number of identifiable agents is below this threshold, display a quiet
banner in Band 1 (same visual register as the honesty footer — no alert styling,
no icon, no color-coding):

  "Fleet has fewer than {MIN_FLEET_SIZE_FOR_TYPICAL} identifiable agents —
  'typical' values below may closely track one or two agents rather than
  reflecting a broader baseline."

The banner only appears below the threshold; it is absent otherwise. The
underlying median calculation does not change — no fallback to mean, no altered
math at low fleet sizes.

## Layout: three bands

### Band 1 — Fleet at a glance (summary strip)
- Total estimated spend, with coverage caveat inline:
  "$51.88 estimated - covers 94% of activity"
- Money on failures: total estimated_error_trace_cost_usd across the fleet —
  the amount of total estimated spend attributable to traces that ended in
  error. This is a SUBSET of total estimated spend, not a separate figure.
  State the relationship explicitly in the UI copy (e.g. "$51.88 estimated
  total spend, of which $12.40 was spent on failed traces"), not as two
  unrelated numbers side by side. Prominent.
- Typical (median) value for each metric shown in the table below, so the
  comparisons in the table are verifiable at a glance:
  typical cost, typical tokens, typical error rate, typical coverage.
- True fleet totals where a total is meaningful (total spans, total spend).

### Band 2 — Fleet comparison table
- One row per IDENTIFIABLE agent (agents present in /v1/agents).
- Sorted by estimated cost descending (most expensive first) by default. The sort
  order is itself the insight — an agent that is 2% of volume but 58% of spend must
  surface at the top.
- Columns (each metric shows its value AND a plain comparison to the typical):
  - Agent (name / id)
  - Estimated cost + comparison ("$30.00 - 6x typical")
  - Tokens (total) + comparison
  - Error rate + comparison ("58% - 7x typical")
  - Coverage (cost_coverage / conformance) so "we cannot fully see this one" is visible
- Visual weight should reflect magnitude — the most expensive agent should look
  the most expensive (e.g. a proportional bar on cost), not render identically to
  a cheap one. Do not make every row visually equal; that hides the finding.
- Agents with null cost (uncostable) appear in BOTH Band 2 and Band 3. In Band
  2, the cost cell shows the reason text directly ("no token data" or "model not
  in pricing") instead of a blank or a zero — they stay in their sort position so
  the reader sees them in fleet context. Band 3 then groups them as a standalone
  finding, making the count and pattern visible as a discrete accountability gap.

### Band 3 — What we cannot fully account for
Two distinct sections, each with a plain reason per item. Rendering these as a
dash or zero is a lie by omission — each null means something different and must
say so.

- NOT COSTED: agents present in /v1/agents but with null estimated cost. These
  agents also appear in Band 2; Band 3 groups them so the count and pattern are
  visible as a standalone finding rather than scattered across the table. State
  the reason distinctly per agent:
  - "No token data - instrumentation gap" (conformance_ratio 0)
  - "Model not in pricing - cannot estimate" (conformant but no price;
    conformance_ratio 1.0, cost null)
- DARK ACTIVITY (security finding): spans that could not be attributed to any
  agent (invalid or absent clawindex.agent.id) and therefore do not appear in
  /v1/agents at all. This is an unregistered/unknown source emitting telemetry —
  frame it as a security/governance finding: "unattributed telemetry - unknown
  source". NOTE: /v1/agents does NOT currently expose this. See "API gap" below.

## API gap (must resolve before Band 3 dark-activity is real)
The unattributable spans are filtered out of /v1/agents by agent_id IS NOT NULL,
so the dashboard cannot show them without a new surface. Options:
- (Preferred, small) Add a lightweight collector endpoint or field that reports
  unattributed activity in the window: count, distinct service.name values,
  models, and time range — enough to trace the source, per the security framing.
- (MVP fallback) If that endpoint is not built in time, ship Bands 1-2 and the
  NOT-COSTED part of Band 3, and mark DARK ACTIVITY as pending the endpoint.
Decide in the plan. Do NOT fabricate the dark-activity data client-side.

## Interpreting this dashboard

For the repo README and any integrator-facing docs — mirror this section into
the repo README so evaluators see it before adoption, not just end users of the
dashboard.

"'Typical' values are computed as the median across identifiable agents in the
current window. This is meaningful once a reasonable number of agents are
reporting — with very small fleets (fewer than MIN_FLEET_SIZE_FOR_TYPICAL,
default 10), the median can equal one agent's own value and comparisons will be
less informative. The dashboard displays a note in this case; it does not block
or alter the calculation.

This tool presents fleet-relative comparisons only — it does not apply
thresholds, verdicts, or diagnoses. All findings require a human with business
context to interpret before acting on them."

## Honesty footer
Quiet, always present: "Estimates - list pricing - priced as of <date>". Surface
pricing_stale if any agent's pricing is stale.

## Explicitly OUT of scope (MVP)
- Any drill-down / agent detail / task-or-operation breakdown. The fleet view is
  the whole MVP. (Operation-level "which task is the problem" is a filed
  follow-up and is likely the app-owner's surface, not this one.)
- Human escalation metric/column — the signal is not captured in telemetry yet.
  Do NOT include it, not even as a placeholder or "coming soon" — that is noise.
  It arrives when the escalation convention exists.
- Thresholds, flags, alerts, verdicts, exception logic. Present, do not judge.
- Filtering, search, date-range pickers, configuration, saved views.
- Charts / time series. There is no time dimension in the data (all spans emit
  near the same instant); any chart would be fabricated. Design as a snapshot.
- Login / auth / multi-tenant UI. Single-tenant, single deployment.

## Stack
- Vanilla HTML/CSS/JS, no build step, per the strategic decision record and the
  dashboard repo CLAUDE.md. Deploys to Cloudflare Pages. Lives in live/.
- One fetch of /v1/agents, client-side median math, render three bands. No
  framework, no bundler, no browser storage.
- Endpoint (collector base URL) configurable (a config value or a simple input),
  defaulting to a sensible local default.

## Aesthetic (avoid AI-slop)
- Instrument, not marketing page. Strong hierarchy: the finding and the outliers
  dominate; everything else is quiet.
- No gradient cards, no emoji, no equally-weighted metric-tile grid, no purple.
  The concept demo's restrained, data-forward, monospace-for-numbers direction is
  the reference — economics-shaped, not SRE-shaped.
- The honesty surfaces (coverage %, "not costed" reasons, estimate labels) are
  designed IN, not bolted on — they are what makes it read as a credible
  instrument rather than a generated dashboard.

## Verify against the real chaos fleet
Run chaos.py against a clean store, point the dashboard at the collector, and
confirm the design surfaces the real story: contract-analyst dominating spend
despite low volume, escalation-router's money-on-failures, the two distinct
not-costed reasons, and (if the endpoint exists) the dark-activity finding.

## Workflow
Branch off main, never commit to main, open a PR.
