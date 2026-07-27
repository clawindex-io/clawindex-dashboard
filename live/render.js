import { fetchFleetData } from './data.js';

const el = id => document.getElementById(id);

async function main() {
  const status = el('status');
  status.textContent = 'Loading…';

  let data;
  try {
    data = await fetchFleetData();
  } catch (err) {
    status.className = 'error-state';
    status.textContent = `Could not reach collector: ${err.message}`;
    return;
  }

  status.textContent = '';

  if (!data) {
    el('fleet-content').textContent = 'Could not parse collector response.';
    return;
  }

  renderBand1(data);
  renderBand2(data);
  renderBand3(data);
  renderFooter(data);
}

function renderBand1({ totals, typicals, showSmallFleetBanner, smallFleetThreshold, agentCount, unattributed }) {
  if (agentCount === 0) {
    const fullyEmpty = unattributed?.count === 0;
    const msg = fullyEmpty
      ? 'No telemetry of any kind — identified or unattributed — was detected in this window. ' +
        'This may indicate no telemetry is reaching the collector. Check that your agents are ' +
        'running and telemetry is correctly configured before sharing this dashboard.'
      : 'No identifiable agent activity in this window.';
    el('fleet-content').innerHTML = `<div class="honesty-text">${msg}</div>`;
    return;
  }

  const parts = [];

  parts.push(
    `<div class="spend-line">` +
    `<span class="spend-total num">${fmtCost(totals.spend)}</span> estimated` +
    ` <span class="muted">— covers ${fmtPct(totals.fleetCoverage)} of activity</span>` +
    `</div>`
  );

  parts.push(
    `<div class="failure-line">` +
    `${fmtCost(totals.spend)} estimated total spend, of which ` +
    `<span class="num">${fmtCost(totals.errorSpend)}</span> was spent on failed traces` +
    `</div>`
  );

  if (showSmallFleetBanner) {
    parts.push(
      `<div class="small-fleet-note honesty-text">` +
      `Fleet has fewer than ${smallFleetThreshold} identifiable agents — ` +
      `'typical' values below may closely track one or two agents ` +
      `rather than reflecting a broader baseline.` +
      `</div>`
    );
  }

  parts.push(
    `<div class="typicals-strip">` +
    `<span class="typicals-label">typical</span>` +
    `<span class="typical-item">cost&nbsp;<span class="num">${typicals.cost != null ? fmtCost(typicals.cost) : '—'}</span></span>` +
    `<span class="typical-item">tokens&nbsp;<span class="num">${typicals.tokens != null ? fmtTokens(typicals.tokens) : '—'}</span></span>` +
    `<span class="typical-item">error rate&nbsp;<span class="num">${typicals.errorRate != null ? fmtPct(typicals.errorRate) : '—'}</span></span>` +
    `<span class="typical-item">coverage&nbsp;<span class="num">${typicals.coverage != null ? fmtPct(typicals.coverage) : '—'}</span></span>` +
    `</div>`
  );

  el('fleet-content').innerHTML = parts.join('\n');
}

function renderBand2({ agents }) {
  if (agents.length === 0) {
    el('agents-content').innerHTML = `<div class="honesty-text">No identifiable agents in this window.</div>`;
    return;
  }

  const rows = agents.map(a => {
    const bar = a.costRatio != null
      ? `<div class="cost-bar" style="--cost-ratio:${a.costRatio.toFixed(4)}"></div>`
      : '';

    const costContent = a.estimated_cost_usd != null
      ? `<span class="num">${fmtCost(Number(a.estimated_cost_usd))}</span>${a.costComparison ? ` <span class="compare">${esc(a.costComparison)}</span>` : ''}`
      : `<span class="null-reason">${esc(a.nullCostReason)}</span>`;

    const tokenContent = `<span class="num">${fmtTokens(a.totalTokens)}</span>${a.tokenComparison ? ` <span class="compare">${esc(a.tokenComparison)}</span>` : ''}`;

    return (
      `<tr>` +
      `<td class="col-agent">${esc(a.agent_id)}</td>` +
      `<td class="col-cost">${bar}${costContent}</td>` +
      `<td class="col-tokens">${tokenContent}</td>` +
      `<td class="col-errorrate"><span class="num">${fmtPct(a.error_rate)}</span>${a.errorRateComparison ? ` <span class="compare">${esc(a.errorRateComparison)}</span>` : ''}</td>` +
      `<td class="col-coverage"><span class="num">${fmtPct(a.cost_coverage)}</span></td>` +
      `</tr>`
    );
  }).join('\n');

  el('agents-content').innerHTML =
    `<table class="fleet-table">` +
    `<thead><tr>` +
    `<th>Agent</th><th>Cost</th><th>Tokens</th><th>Error rate</th><th>Coverage</th>` +
    `</tr></thead>` +
    `<tbody>${rows}</tbody>` +
    `</table>`;
}

function renderBand3({ nullCostAgents, unattributed, agentCount }) {
  const parts = [];

  if (nullCostAgents.length > 0) {
    const byReason = {};
    for (const a of nullCostAgents) {
      (byReason[a.nullCostReason] ||= []).push(a.agent_id);
    }

    const groups = Object.entries(byReason).map(([reason, ids]) =>
      `<div class="gap-group">` +
      `<div class="gap-reason">${esc(reason)}</div>` +
      `<ul class="gap-ids">${ids.map(id => `<li class="num">${esc(id)}</li>`).join('')}</ul>` +
      `</div>`
    ).join('');

    parts.push(
      `<div class="gap-block">` +
      `<div class="gap-block-label">Not costed — ${nullCostAgents.length} agent${nullCostAgents.length !== 1 ? 's' : ''}</div>` +
      groups +
      `</div>`
    );
  }

  // Case A: old collector — unattributed field absent entirely
  if (unattributed === undefined) {
    parts.push(
      `<div class="gap-block">` +
      `<div class="gap-block-label">Unattributed telemetry — unknown source</div>` +
      `<div class="honesty-text">This dashboard expected the collector to report unattributed ` +
      `telemetry but did not receive that data. This likely means your collector needs to be ` +
      `updated to a version that supports this field. Share this message — and your collector ` +
      `version number, if known — with your SRE or app team.</div>` +
      `</div>`
    );
  } else if (unattributed.count > 0) {
    // Case B: dark activity detected
    const serviceList = unattributed.service_names.map(s => `<li class="num">${esc(s)}</li>`).join('');
    const modelList   = unattributed.models.map(m => `<li class="num">${esc(m)}</li>`).join('');
    const timeRange   = unattributed.earliest_seen && unattributed.latest_seen
      ? `${new Date(unattributed.earliest_seen).toLocaleString()} – ${new Date(unattributed.latest_seen).toLocaleString()}`
      : '—';
    parts.push(
      `<div class="gap-block">` +
      `<div class="gap-block-label">Unattributed telemetry — unknown source</div>` +
      `<div class="honesty-text">` +
      `<span class="num">${unattributed.count}</span> span${unattributed.count !== 1 ? 's' : ''} not attributable to any registered agent` +
      `</div>` +
      (unattributed.service_names.length > 0
        ? `<div class="gap-group"><div class="gap-reason">Services</div><ul class="gap-ids">${serviceList}</ul></div>`
        : '') +
      (unattributed.models.length > 0
        ? `<div class="gap-group"><div class="gap-reason">Models</div><ul class="gap-ids">${modelList}</ul></div>`
        : '') +
      `<div class="honesty-text muted">Window: ${esc(timeRange)}</div>` +
      `</div>`
    );
  } else {
    // Case C and D: zero unattributed (with or without named agents — check-your-setup framing lives in Band 1)
    parts.push(
      `<div class="gap-block">` +
      `<div class="gap-block-label">Unattributed telemetry — unknown source</div>` +
      `<div class="honesty-text">No unattributed activity detected in this window.</div>` +
      `</div>`
    );
  }

  el('gaps-content').innerHTML = parts.join('\n');
}

function renderFooter({ pricedAsOf, pricingStale }) {
  let text = 'Estimates — list pricing';
  if (pricedAsOf) text += ` — priced as of ${pricedAsOf}`;
  if (pricingStale) text += ' (pricing data may be out of date)';
  el('footer').textContent = text;
}

// --- formatters ---

function fmtCost(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtTokens(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  return Math.round(v).toLocaleString('en-US');
}

function fmtPct(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  return Math.round(v * 100) + '%';
}

function esc(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

main();
