import { COLLECTOR_BASE_URL, MIN_FLEET_SIZE_FOR_TYPICAL, DEMO_MODE } from './config.js';

export async function fetchFleetData() {
  const url = DEMO_MODE ? './demo-data.json' : `${COLLECTOR_BASE_URL}/v1/agents`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${DEMO_MODE ? 'demo-data.json' : '/v1/agents'} returned ${res.status}`);
  const { agents, unattributed } = await res.json();

  if (!Array.isArray(agents)) return null;

  const costedAgents  = agents.filter(a => a.estimated_cost_usd != null);
  const nullCostAgents = agents
    .filter(a => a.estimated_cost_usd == null)
    .map(a => ({
      ...a,
      nullCostReason: a.conformance_ratio === 0
        ? 'No token data — instrumentation gap'
        : 'Model not in pricing — cannot estimate',
    }));

  const typicalCost      = median(costedAgents.map(a => Number(a.estimated_cost_usd)));
  // Exclude agents with conformance_ratio === 0 from the token median: those agents have no token
  // instrumentation, so their stored 0 means "no data" rather than "zero consumption".
  const typicalTokens    = median(
    agents
      .filter(a => a.conformance_ratio !== 0)
      .map(a => (a.total_input_tokens || 0) + (a.total_output_tokens || 0))
  );
  const typicalErrorRate = median(agents.map(a => a.error_rate));
  const typicalCoverage  = median(agents.map(a => a.cost_coverage));

  const totalSpend       = sum(agents.map(a => a.estimated_cost_usd != null ? Number(a.estimated_cost_usd) : 0));
  const errorSpend       = sum(agents.map(a => a.estimated_error_trace_cost_usd != null ? Number(a.estimated_error_trace_cost_usd) : 0));
  const totalCostedSpans = sum(agents.map(a => a.costed_span_count || 0));
  const totalSpans       = sum(agents.map(a => a.span_count || 0));
  const fleetCoverage    = totalSpans > 0 ? totalCostedSpans / totalSpans : 0;

  const maxCost = costedAgents.length > 0
    ? Math.max(...costedAgents.map(a => Number(a.estimated_cost_usd)))
    : 0;

  const enrichedCosted = costedAgents
    .map(a => {
      const cost        = Number(a.estimated_cost_usd);
      const totalTokens = (a.total_input_tokens || 0) + (a.total_output_tokens || 0);
      return {
        ...a,
        totalTokens,
        costComparison:      compareCost(cost, typicalCost),
        tokenComparison:     compareRatio(totalTokens, typicalTokens),
        errorRateComparison: typicalErrorRate === 0 && a.error_rate > 0
          ? 'vs 0% typical'
          : compareRatio(a.error_rate, typicalErrorRate),
        costRatio:           maxCost > 0 ? cost / maxCost : 0,
      };
    })
    .sort((a, b) => Number(b.estimated_cost_usd) - Number(a.estimated_cost_usd));

  const enrichedNull = nullCostAgents
    .map(a => {
      // conformance_ratio === 0 means no token instrumentation at all; stored 0 is "no data",
      // not zero consumption. Treat as null so the tokens cell renders "—" rather than "0".
      const totalTokens = a.conformance_ratio === 0
        ? null
        : (a.total_input_tokens || 0) + (a.total_output_tokens || 0);
      return {
        ...a,
        totalTokens,
        tokenComparison:     compareRatio(totalTokens, typicalTokens),
        errorRateComparison: typicalErrorRate === 0 && a.error_rate > 0
          ? 'vs 0% typical'
          : compareRatio(a.error_rate, typicalErrorRate),
        costRatio:           null,
      };
    })
    .sort((a, b) => b.span_count - a.span_count);

  const pricedAsOfValues = agents.map(a => a.priced_as_of).filter(Boolean);
  const pricedAsOf       = pricedAsOfValues.length > 0 ? pricedAsOfValues.sort()[0] : null;
  const pricingStale     = agents.some(a => a.pricing_stale);

  return {
    agents:              [...enrichedCosted, ...enrichedNull],
    typicals:            { cost: typicalCost, tokens: typicalTokens, errorRate: typicalErrorRate, coverage: typicalCoverage },
    totals:              { spend: totalSpend, errorSpend, fleetCoverage },
    nullCostAgents:      enrichedNull,
    agentCount:          agents.length,
    showSmallFleetBanner: agents.length < MIN_FLEET_SIZE_FOR_TYPICAL,
    smallFleetThreshold: MIN_FLEET_SIZE_FOR_TYPICAL,
    pricedAsOf,
    pricingStale,
    unattributed,
  };
}

function median(values) {
  const valid = values.filter(v => v != null && Number.isFinite(v));
  if (valid.length === 0) return null;
  const sorted = [...valid].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function sum(values) {
  return values.reduce((acc, v) => acc + v, 0);
}

function compareCost(value, typical) {
  if (typical == null || typical === 0) return '';
  const ratio = value / typical;
  if (ratio >= 2) return `${fmtRatio(ratio)}x typical`;
  if (ratio < 0.5 && ratio > 0) return `${fmtRatio(1 / ratio)}x below typical`;
  const diff = value - typical;
  return diff >= 0
    ? `$${diff.toFixed(2)} above typical`
    : `$${Math.abs(diff).toFixed(2)} below typical`;
}

function compareRatio(value, typical) {
  if (value == null || typical == null || typical === 0) return '';
  const ratio = value / typical;
  if (Math.abs(ratio - 1) < 0.1) return 'typical';
  return `${fmtRatio(ratio)}x typical`;
}

function fmtRatio(r) {
  const rounded = Math.round(r * 10) / 10;
  return rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toString();
}
