// Reads the [VerifyJSON] lines of AGimpoFlightGameMode and decides whether the flight after the hangar is as good as before.
//   node scripts/verify_sortie_log.mjs --log <path> [--out <report.json>] [--max-drift-ms 0.35] [--allow-fallback]
// Exit code: 0 passed, 1 regression, 2 no log or no record.
//
// Three fields came on top of the first draft:
//   ground.checked  false in the air, where there is no height to compare
//   frame.checked   false unless the picture was 1280 x 720 without a limit of the frame rate; the baseline means nothing otherwise
//   hangar          packages of /Game/Hangar that are still in memory; must be 0
import fs from 'node:fs';
import readline from 'node:readline';

function parseArgs(argv) {
  const args = { logPath: '', jsonOut: '', maxBaselineDriftMs: 0.35, allowFallback: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--log' && argv[i + 1]) args.logPath = argv[++i];
    else if (arg === '--out' && argv[i + 1]) args.jsonOut = argv[++i];
    else if (arg === '--max-drift-ms' && argv[i + 1]) args.maxBaselineDriftMs = Number(argv[++i]);
    else if (arg === '--allow-fallback') args.allowFallback = true;
  }
  if (!args.logPath || !Number.isFinite(args.maxBaselineDriftMs)) {
    throw new Error('Usage: node scripts/verify_sortie_log.mjs --log <path> [--out <report.json>] [--max-drift-ms 0.35] [--allow-fallback]');
  }
  return args;
}

function extractVerifyJson(line) {
  const marker = '[VerifyJSON]';
  const at = line.indexOf(marker);
  if (at === -1) return null;
  const raw = line.slice(at + marker.length);
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1) return { broken: true };
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1));
    return parsed?.event === 'sortie_verify' ? parsed : null;
  } catch {
    return { broken: true };
  }
}

function evaluateRecord(rec, opts) {
  const reasons = [];
  if (rec.mode === 'CombatAO' && rec.delta_status !== 'loaded') reasons.push('combat_delta_missing');
  if (!opts.allowFallback && rec.fallback !== false) reasons.push('fallback_not_false');
  if (rec.frame?.checked !== true || rec.frame.baseline_ms !== 4.7 ||
      !Number.isFinite(rec.frame.ms) || rec.frame.ms > 5.5) reasons.push('invalid_720p_sample');
  if (rec.ground?.checked && (rec.ground.expected_m !== 12.8 ||
      !Number.isFinite(rec.ground.alt_m) || Math.abs(rec.ground.alt_m - 12.8) > 0.25))
    reasons.push('invalid_ground_sample');
  // Older sortie logs have no AO fields. New records fail closed on inconsistent state.
  if ('ao_violation_count' in rec) {
    const count = rec.ao_violation_count;
    if (!Number.isSafeInteger(count) || count !== 0) reasons.push(`ao_violation_count:${count}`);
    const capital = rec.zone === 'zone_capital' || rec.zone === 'zone_capital_gimpo';
    if (capital && ['loading', 'retiring'].includes(rec.delta_status)) reasons.push('capital_delta_pending');
    // The one zone at sea: exactly one disc, its own level, and no plants or roads.
    const dokdo = rec.zone === 'zone_dokdo';
    if (dokdo && count === 0 && (rec.delta_status !== 'loaded' || rec.foliage?.total !== 0 || rec.surface?.parts !== 0)) reasons.push('dokdo_layers');
    const validPolicy = (!dokdo && rec.exit_policy === 'Disengage') ||
      (dokdo && rec.exit_policy === 'soft_warn_turnback' && rec.ao_anchor_count === 1) ||
      (capital && rec.exit_policy === 'soft_warn_turnback' && rec.ao_anchor_count >= 6 && rec.ao_anchor_count <= 8);
    if (rec.mode === 'CombatAO' && (!validPolicy ||
        !Number.isSafeInteger(rec.ao_anchor_count) || rec.ao_anchor_count < (dokdo ? 1 : 2))) reasons.push('invalid_combat_ao');
    if (rec.mode === 'FreeFlight' && (rec.exit_policy !== 'Unrestricted' || rec.ao_anchor_count !== 0))
      reasons.push('restricted_free_flight');
  }
  const ground = rec.ground ?? {};
  const frame = rec.frame ?? {};
  const altM = Number(ground.alt_m ?? 0);
  const expectedM = Number(ground.expected_m ?? 12.8);
  const tolM = Number(ground.tol_m ?? 0.25);
  const deltaM = ground.delta_m !== undefined ? Number(ground.delta_m) : Math.abs(altM - expectedM);
  const frameMs = Number(frame.ms ?? 0);
  const baselineMs = Number(frame.baseline_ms ?? 4.7);
  const budgetMs = Number(frame.budget_ms ?? 5.5);
  const driftMs = frameMs - baselineMs;
  const fallback = Boolean(rec.fallback);
  const left = Number(rec.hangar?.packages_left ?? 0);

  if (ground.checked !== false && (ground.ok === false || !(deltaM <= tolM))) {
    reasons.push(`ground_drift:${deltaM.toFixed(3)}m>${tolM.toFixed(3)}m`);
  }
  if (frame.checked !== false) {
    if (frame.ok === false || !(frameMs > 0 && frameMs <= budgetMs)) reasons.push(`frame_budget:${frameMs.toFixed(3)}ms>${budgetMs.toFixed(3)}ms`);
    if (driftMs > opts.maxBaselineDriftMs) reasons.push(`baseline_drift:+${driftMs.toFixed(3)}ms>+${opts.maxBaselineDriftMs.toFixed(3)}ms`);
  }
  if (fallback && !opts.allowFallback) reasons.push(`delta_fallback:${rec.delta_status ?? 'unknown'}`);
  if (left > 0) reasons.push(`hangar_left:${left}`);

  return {
    passed: reasons.length === 0,
    reasons,
    aircraft: rec.aircraft ?? 'unknown',
    mode: rec.mode ?? 'unknown',
    zone: rec.zone ?? 'none',
    preset: rec.preset ?? 'unknown',
    delta_sublevel: rec.delta_sublevel ?? 'none',
    delta_status: rec.delta_status ?? 'none',
    fallback,
    ground: { checked: ground.checked === true, alt_m: altM, expected_m: expectedM, delta_m: deltaM, tol_m: tolM },
    frame: { checked: frame.checked !== false, ms: frameMs, baseline_ms: baselineMs, budget_ms: budgetMs, drift_ms: driftMs },
    hangar_packages_left: left,
    ao_violation_count: rec.ao_violation_count ?? null,
    exit_policy: rec.exit_policy ?? null,
    ao_anchor_count: rec.ao_anchor_count ?? null,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(opts.logPath)) throw new Error(`Log file not found: ${opts.logPath}`);
  const lines = readline.createInterface({ input: fs.createReadStream(opts.logPath, { encoding: 'utf8' }), crlfDelay: Infinity });
  const records = [];
  for await (const line of lines) {
    const rec = extractVerifyJson(line);
    if (rec?.broken) throw new Error('A [VerifyJSON] line cannot be read');
    if (rec) records.push(evaluateRecord(rec, opts));
  }
  if (!records.some(r => r.ground.checked)) throw Error('Missing ground sample');
  if (records.length === 0) throw new Error('No sortie_verify records found in log.');

  const failed = records.filter((r) => !r.passed);
  const summary = { total: records.length, passed_count: records.length - failed.length, failed_count: failed.length, overall_passed: failed.length === 0, records };
  if (opts.jsonOut) fs.writeFileSync(opts.jsonOut, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    event: 'sortie_verify_gate',
    total: summary.total,
    passed: summary.passed_count,
    failed: summary.failed_count,
    overall_passed: summary.overall_passed,
    failures: failed.map((f) => ({ mode: f.mode, zone: f.zone, reasons: f.reasons })),
  }));
  process.exitCode = summary.overall_passed ? 0 : 1;
}

main().catch((err) => {
  console.error(`[VerifyGate] Error: ${err.message}`);
  process.exitCode = 2;
});
