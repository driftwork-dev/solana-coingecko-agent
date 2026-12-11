const fmtUsd = (v) => {
  const n = Number(v || 0);
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(4)}`;
};

async function solRpc(method, params) {
  for (const url of ['https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com']) {
    try {
      const r = await fetch(url, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
      });
      if (r.ok) return await r.json();
    } catch {}
  }
  return null;
}

async function scanTokenSafety(mint) {
  const [dx, rpc, rc] = await Promise.all([
    fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`).then(r => r.ok ? r.json() : null).catch(() => null),
    solRpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }]),
    fetch(`https://api.rugcheck.xyz/v1/tokens/${mint}/report`).then(r => r.ok ? r.json() : null).catch(() => null)
  ]);
  const pairs = (dx?.pairs || []).filter(p => p.chainId === 'solana').sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
  const top = pairs[0] || {};
  const info = rpc?.result?.value?.data?.parsed?.info || null;
  const mintAuth = info ? info.mintAuthority : (rc?.token?.mintAuthority ?? null);
  const freezeAuth = info ? info.freezeAuthority : (rc?.token?.freezeAuthority ?? null);
  const top10 = (rc?.topHolders || []).slice(0, 10).reduce((s, h) => s + Number(h.pct || 0), 0);
  const liq = Number(top.liquidity?.usd || 0);
  let score = 100;
  if (mintAuth) score -= 35;
  if (freezeAuth) score -= 25;
  if (liq < 10000) score -= 25;
  if (top10 > 50) score -= 15;
  return {
    mint, symbol: top.baseToken?.symbol || mint.slice(0, 6), name: top.baseToken?.name || mint.slice(0, 6),
    price: Number(top.priceUsd || 0), liq, vol: Number(top.volume?.h24 || 0),
    mintAuth: Boolean(mintAuth), freezeAuth: Boolean(freezeAuth), top10: top10.toFixed(1),
    score: Math.max(0, score)
  };
}

function addTrace(step, tool, arg, status = 'running') {
  const box = document.getElementById('traceBox');
  const div = document.createElement('div');
  div.className = `step ${status === 'done' ? 'done' : ''}`;
  div.innerHTML = `<b>Step ${step}:</b> <span class="mono">${tool}</span><br><span class="muted" style="font-size:12px">${arg}</span>`;
  box.appendChild(div);
  return div;
}

async function runMission(goal) {
  const traceBox = document.getElementById('traceBox');
  const summaryBox = document.getElementById('summaryBox');
  const resultBox = document.getElementById('resultBox');
  traceBox.innerHTML = '';
  resultBox.innerHTML = '';
  summaryBox.textContent = `Planning tool execution for: "${goal}"...`;

  const lower = goal.toLowerCase();
  const mintMatch = goal.match(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/);

  try {
    if (lower.includes('wallet') && mintMatch) {
      const addr = mintMatch[0];
      const s1 = addTrace(1, 'audit_solana_wallet', addr);
      const [bal, toks] = await Promise.all([
        solRpc('getBalance', [addr]),
        solRpc('getTokenAccountsByOwner', [addr, { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' }, { encoding: 'jsonParsed' }])
      ]);
      s1.classList.add('done');
      const sol = ((bal?.result?.value || 0) / 1e9).toFixed(4);
      const holdings = (toks?.result?.value || []).map(x => x.account?.data?.parsed?.info).filter(i => i && Number(i.tokenAmount?.uiAmount || 0) > 0).slice(0, 4);
      summaryBox.innerHTML = `<b>Wallet Brief:</b> Balance is <b>${sol} SOL</b> with <b>${holdings.length}</b> non-zero SPL token accounts.`;
      if (holdings.length) {
        const audits = [];
        for (let i = 0; i < holdings.length; i++) {
          const st = addTrace(i + 2, 'scan_token_safety', holdings[i].mint);
          audits.push(await scanTokenSafety(holdings[i].mint));
          st.classList.add('done');
        }
        resultBox.innerHTML = `<table><thead><tr><th>Token</th><th>Score</th><th>Mint Auth</th><th>Liq</th></tr></thead><tbody>${audits.map(a => `<tr><td><b>$${a.symbol}</b></td><td><span class="badge ${a.score >= 70 ? 'safe' : 'risk'}">${a.score}/100</span></td><td>${a.mintAuth ? '🚨 Active' : '✅ Disabled'}</td><td>${fmtUsd(a.liq)}</td></tr>`).join('')}</tbody></table>`;
      }
      return;
    }

    if ((lower.includes('lp') || lower.includes('apr') || lower.includes('yield')) && mintMatch) {
      const mint = mintMatch[0];
      const s1 = addTrace(1, 'scan_token_safety', mint);
      const safety = await scanTokenSafety(mint);
      s1.classList.add('done');
      const s2 = addTrace(2, 'find_best_lp_pools', `CoinGecko Onchain /tokens/${mint}/pools`);
      const poolsRes = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}/pools?page=1`).then(r => r.json());
      s2.classList.add('done');
      const pools = (poolsRes?.data || []).slice(0, 6).map(p => {
        const a = p.attributes || {};
        const tvl = Number(a.reserve_in_usd || 0);
        const vol = Number(a.volume_usd?.h24 || 0);
        const apr = tvl > 0 ? ((vol * 0.0025 * 365) / tvl) * 100 : 0;
        return { name: a.name, dex: p.relationships?.dex?.data?.id || '', tvl, vol, apr };
      }).sort((a, b) => b.apr - a.apr);
      summaryBox.innerHTML = `<b>LP Yield Brief:</b> <b>${safety.name} ($${safety.symbol})</b> Safety <b>${safety.score}/100</b>. Top pool: <b>${pools[0]?.name || 'N/A'}</b> (${pools[0]?.apr.toFixed(1)}% est. Fee APR).`;
      resultBox.innerHTML = `<table><thead><tr><th>Pool</th><th>DEX</th><th>TVL</th><th>Est APR</th></tr></thead><tbody>${pools.map(p => `<tr><td><b>${p.name}</b></td><td>${p.dex}</td><td>${fmtUsd(p.tvl)}</td><td style="color:#22c55e;font-weight:700">${p.apr.toFixed(1)}%</td></tr>`).join('')}</tbody></table>`;
      return;
    }

    if (mintMatch) {
      const mint = mintMatch[0];
      const s1 = addTrace(1, 'scan_token_safety', mint);
      const a = await scanTokenSafety(mint);
      s1.classList.add('done');
      summaryBox.innerHTML = `<b>Token Audit:</b> <b>${a.name} ($${a.symbol})</b> scored <b>${a.score}/100</b> • Price ${fmtUsd(a.price)} • Liq ${fmtUsd(a.liq)}.`;
      resultBox.innerHTML = `<table><tbody>
        <tr><th>Mint Authority</th><td>${a.mintAuth ? '🚨 Active' : '✅ Renounced'}</td></tr>
        <tr><th>Freeze Authority</th><td>${a.freezeAuth ? '🚨 Active' : '✅ Renounced'}</td></tr>
        <tr><th>Top-10 Holders</th><td>${a.top10}%</td></tr>
        <tr><th>24h Volume</th><td>${fmtUsd(a.vol)}</td></tr>
      </tbody></table>`;
      return;
    }

    // Default autonomous trending discovery + safety audit
    const s1 = addTrace(1, 'get_trending_solana_pools', 'CoinGecko Onchain /networks/solana/trending_pools');
    const tr = await fetch('https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?include=base_token&page=1').then(r => r.json());
    s1.classList.add('done');
    const candidates = (tr?.data || []).filter(p => Number(p.attributes?.reserve_in_usd || 0) >= 25000).slice(0, 5);
    const audited = [];
    for (let i = 0; i < candidates.length; i++) {
      const mint = (candidates[i].relationships?.base_token?.data?.id || '').replace('solana_', '');
      if (!mint) continue;
      const st = addTrace(i + 2, 'scan_token_safety', `${candidates[i].attributes?.name} (${mint.slice(0,6)}...)`);
      audited.push(await scanTokenSafety(mint));
      st.classList.add('done');
    }
    audited.sort((a, b) => b.score - a.score);
    summaryBox.innerHTML = `<b>Autonomous Alpha Brief:</b> Audited ${audited.length} liquid trending CoinGecko pools via Solana RPC. Top safe token: <b>${audited[0]?.name} ($${audited[0]?.symbol})</b> (${audited[0]?.score}/100).`;
    resultBox.innerHTML = `<table><thead><tr><th>Token</th><th>Score</th><th>Price</th><th>Liquidity</th><th>Mint/Freeze</th></tr></thead><tbody>${audited.map(a => `<tr><td><b>$${a.symbol}</b></td><td><span class="badge ${a.score >= 70 ? 'safe' : 'risk'}">${a.score}/100</span></td><td>${fmtUsd(a.price)}</td><td>${fmtUsd(a.liq)}</td><td>${a.mintAuth || a.freezeAuth ? '🚨 Active' : '✅ Safe'}</td></tr>`).join('')}</tbody></table>`;
  } catch (e) {
    summaryBox.textContent = 'Agent execution failed: ' + e.message;
  }
}

document.getElementById('runBtn').addEventListener('click', () => runMission(document.getElementById('goalInp').value.trim()));
document.querySelectorAll('.pill').forEach(p => p.addEventListener('click', () => {
  const g = p.getAttribute('data-goal');
  document.getElementById('goalInp').value = g;
  runMission(g);
}));
runMission(document.getElementById('goalInp').value.trim());
