const CG_KEY = process.env.COINGECKO_API_KEY || '';
const SOL_RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const SOL_RPC_FALLBACK = 'https://solana-rpc.publicnode.com';

export async function cgFetch(path) {
  const base = CG_KEY ? 'https://pro-api.coingecko.com/api/v3/onchain' : 'https://api.geckoterminal.com/api/v2';
  const headers = CG_KEY ? { 'x-cg-pro-api-key': CG_KEY } : {};
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch(`${base}${path}`, { headers });
    if (r.ok) return r.json();
    if (r.status === 429 && attempt === 0) await new Promise(res => setTimeout(res, 1500));
    else throw new Error(`CoinGecko API ${r.status} for ${path}`);
  }
}

export async function solRpc(method, params) {
  for (const url of [SOL_RPC, SOL_RPC_FALLBACK]) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      if (r.ok) return await r.json();
    } catch {}
  }
  return null;
}

export async function getTrendingSolanaPools(limit = 10) {
  const j = await cgFetch('/networks/solana/trending_pools?include=base_token&page=1');
  return (j?.data || []).slice(0, limit).map(p => {
    const a = p.attributes || {};
    const mint = (p.relationships?.base_token?.data?.id || '').replace('solana_', '');
    return {
      pool: a.address,
      name: a.name,
      mint,
      priceUsd: Number(a.base_token_price_usd || 0),
      liquidityUsd: Number(a.reserve_in_usd || 0),
      volume24hUsd: Number(a.volume_usd?.h24 || 0),
      change24hPct: Number(a.price_change_percentage?.h24 || 0),
    };
  });
}

export async function scanTokenSafety(mint) {
  const [gt, dx, rpc, rc] = await Promise.all([
    cgFetch(`/networks/solana/tokens/${mint}`).catch(() => null),
    fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`).then(r => r.ok ? r.json() : null).catch(() => null),
    solRpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }]),
    fetch(`https://api.rugcheck.xyz/v1/tokens/${mint}/report`).then(r => r.ok ? r.json() : null).catch(() => null),
  ]);
  const attr = gt?.data?.attributes || {};
  const pairs = (dx?.pairs || []).filter(p => p.chainId === 'solana').sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
  const top = pairs[0] || {};
  const info = rpc?.result?.value?.data?.parsed?.info || null;
  const mintAuthority = info ? info.mintAuthority : (rc?.token?.mintAuthority ?? null);
  const freezeAuthority = info ? info.freezeAuthority : (rc?.token?.freezeAuthority ?? null);
  const topHolders = rc?.topHolders || [];
  const top10Pct = topHolders.length ? Number(topHolders.slice(0, 10).reduce((s, h) => s + Number(h.pct || 0), 0).toFixed(1)) : null;
  const liqUsd = Number(top.liquidity?.usd || attr.total_reserve_in_usd || 0);

  let score = 100;
  const flags = [];
  if (mintAuthority) { score -= 35; flags.push('Mint authority active'); }
  if (freezeAuthority) { score -= 25; flags.push('Freeze authority active'); }
  if (liqUsd < 10000) { score -= 25; flags.push('Low liquidity (<$10k)'); }
  if (top10Pct !== null && top10Pct > 50) { score -= 15; flags.push(`High top-10 concentration (${top10Pct}%)`); }

  return {
    mint,
    symbol: top.baseToken?.symbol || attr.symbol || mint.slice(0, 6),
    name: top.baseToken?.name || attr.name || top.baseToken?.symbol || mint.slice(0, 6),
    priceUsd: Number(top.priceUsd || attr.price_usd || 0),
    liquidityUsd: liqUsd,
    volume24hUsd: Number(top.volume?.h24 || attr.volume_usd?.h24 || 0),
    fdvUsd: Number(top.fdv || attr.fdv_usd || 0),
    mintAuthorityActive: Boolean(mintAuthority),
    freezeAuthorityActive: Boolean(freezeAuthority),
    top10HoldersPct: top10Pct,
    safetyScore: Math.max(0, score),
    flags,
  };
}

export async function findBestLpPools(mint, feeTier = 0.0025) {
  try {
    const j = await cgFetch(`/networks/solana/tokens/${mint}/pools?page=1`);
    return (j?.data || []).slice(0, 8).map(p => {
      const a = p.attributes || {};
      const tvl = Number(a.reserve_in_usd || 0);
      const vol = Number(a.volume_usd?.h24 || 0);
      const estAprPct = tvl > 0 ? Number((((vol * feeTier * 365) / tvl) * 100).toFixed(2)) : 0;
      return { pool: a.address, name: a.name, dex: p.relationships?.dex?.data?.id || 'unknown', tvlUsd: tvl, volume24hUsd: vol, estFeeAprPct: estAprPct };
    });
  } catch {
    const dx = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`).then(r => r.json());
    return (dx?.pairs || []).filter(p => p.chainId === 'solana').slice(0, 8).map(p => {
      const tvl = Number(p.liquidity?.usd || 0);
      const vol = Number(p.volume?.h24 || 0);
      const estAprPct = tvl > 0 ? Number((((vol * feeTier * 365) / tvl) * 100).toFixed(2)) : 0;
      return { pool: p.pairAddress, name: `${p.baseToken?.symbol}/${p.quoteToken?.symbol}`, dex: p.dexId, tvlUsd: tvl, volume24hUsd: vol, estFeeAprPct: estAprPct };
    });
  }
}

export async function auditSolanaWallet(address) {
  const [bal, toks] = await Promise.all([
    solRpc('getBalance', [address]),
    solRpc('getTokenAccountsByOwner', [address, { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' }, { encoding: 'jsonParsed' }]),
  ]);
  const solBalance = Number(((bal?.result?.value || 0) / 1e9).toFixed(4));
  const holdings = (toks?.result?.value || [])
    .map(x => x.account?.data?.parsed?.info)
    .filter(i => i && Number(i.tokenAmount?.uiAmount || 0) > 0)
    .slice(0, 8)
    .map(i => ({ mint: i.mint, uiAmount: Number(i.tokenAmount.uiAmount) }));
  return { address, solBalance, nonZeroTokenCount: holdings.length, holdings };
}
