#!/usr/bin/env node
import { getTrendingSolanaPools, scanTokenSafety, findBestLpPools, auditSolanaWallet } from './tools.mjs';

export async function runAutonomousMission(goal) {
  const trace = [];
  const lower = goal.toLowerCase();
  const mintMatch = goal.match(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/);

  if (lower.includes('wallet') && mintMatch) {
    trace.push({ step: 1, tool: 'audit_solana_wallet', input: mintMatch[0] });
    const w = await auditSolanaWallet(mintMatch[0]);
    const scans = [];
    for (const h of w.holdings.slice(0, 3)) {
      trace.push({ step: trace.length + 1, tool: 'scan_token_safety', input: h.mint });
      scans.push(await scanTokenSafety(h.mint));
    }
    return { goal, trace, summary: `Wallet holds ${w.solBalance} SOL and ${w.nonZeroTokenCount} SPL tokens.`, data: { wallet: w, tokenAudits: scans } };
  }

  if ((lower.includes('lp') || lower.includes('yield') || lower.includes('apr')) && mintMatch) {
    trace.push({ step: 1, tool: 'scan_token_safety', input: mintMatch[0] });
    const safety = await scanTokenSafety(mintMatch[0]);
    trace.push({ step: 2, tool: 'find_best_lp_pools', input: mintMatch[0] });
    const pools = await findBestLpPools(mintMatch[0]);
    pools.sort((a, b) => b.estFeeAprPct - a.estFeeAprPct);
    return { goal, trace, summary: `${safety.name} ($${safety.symbol}) safety=${safety.safetyScore}/100; top pool ${pools[0]?.name} (${pools[0]?.estFeeAprPct}% est APR).`, data: { safety, pools } };
  }

  if (mintMatch) {
    trace.push({ step: 1, tool: 'scan_token_safety', input: mintMatch[0] });
    const safety = await scanTokenSafety(mintMatch[0]);
    trace.push({ step: 2, tool: 'find_best_lp_pools', input: mintMatch[0] });
    const pools = await findBestLpPools(mintMatch[0]);
    return { goal, trace, summary: `${safety.name} ($${safety.symbol}): Safety ${safety.safetyScore}/100, Liquidity $${safety.liquidityUsd.toLocaleString()}.`, data: { safety, pools } };
  }

  // Default autonomous discovery mission: scan trending pools -> verify safety on-chain -> rank safe alpha
  trace.push({ step: 1, tool: 'get_trending_solana_pools', input: { limit: 8 } });
  const trending = await getTrendingSolanaPools(8);
  const liquid = trending.filter(p => p.liquidityUsd >= 25000).slice(0, 4);
  const audited = [];
  for (const p of liquid) {
    if (!p.mint) continue;
    trace.push({ step: trace.length + 1, tool: 'scan_token_safety', input: p.mint });
    audited.push(await scanTokenSafety(p.mint));
  }
  audited.sort((a, b) => b.safetyScore - a.safetyScore);
  return {
    goal,
    trace,
    summary: `Scanned ${trending.length} trending CoinGecko pools; audited ${audited.length} liquid tokens via Solana RPC. Top safe token: ${audited[0]?.symbol || 'N/A'} (${audited[0]?.safetyScore || 0}/100).`,
    data: { trendingCount: trending.length, topSafeTokens: audited },
  };
}

if (process.argv[1]?.endsWith('agent_cli.mjs')) {
  const goal = process.argv.slice(2).join(' ') || 'Find trending Solana pools with >=$25k liquidity and verify safety on-chain';
  runAutonomousMission(goal).then(r => console.log(JSON.stringify(r, null, 2))).catch(e => { console.error(e); process.exit(1); });
}
