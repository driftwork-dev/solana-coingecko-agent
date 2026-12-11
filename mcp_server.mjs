#!/usr/bin/env node
import readline from 'node:readline';
import { getTrendingSolanaPools, scanTokenSafety, findBestLpPools, auditSolanaWallet } from './tools.mjs';

const TOOLS = [
  {
    name: 'get_trending_solana_pools',
    description: 'Fetch top trending Solana DEX pools via CoinGecko Onchain API with TVL, 24h volume, and price change.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number', default: 10 } } },
  },
  {
    name: 'scan_token_safety',
    description: 'Audit a Solana SPL token mint using CoinGecko Onchain metrics, Solana Mainnet RPC (Mint/Freeze authority), and RugCheck.',
    inputSchema: { type: 'object', properties: { mint: { type: 'string' } }, required: ['mint'] },
  },
  {
    name: 'find_best_lp_pools',
    description: 'Find highest-APR Raydium/Orca/Meteora LP pools for a Solana token using CoinGecko Onchain pool data.',
    inputSchema: { type: 'object', properties: { mint: { type: 'string' }, feeTier: { type: 'number', default: 0.0025 } }, required: ['mint'] },
  },
  {
    name: 'audit_solana_wallet',
    description: 'Inspect a Solana wallet SOL balance and held SPL token mints via Solana Mainnet RPC.',
    inputSchema: { type: 'object', properties: { address: { type: 'string' } }, required: ['address'] },
  },
];

async function handleRpc(req) {
  const { id, method, params } = req;
  if (method === 'initialize') {
    return { jsonrpc: '2.0', id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'solana-coingecko-agent', version: '1.0.0' } } };
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }
  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments || {};
    let data;
    if (name === 'get_trending_solana_pools') data = await getTrendingSolanaPools(args.limit || 10);
    else if (name === 'scan_token_safety') data = await scanTokenSafety(args.mint);
    else if (name === 'find_best_lp_pools') data = await findBestLpPools(args.mint, args.feeTier || 0.0025);
    else if (name === 'audit_solana_wallet') data = await auditSolanaWallet(args.address);
    else return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${name}` } };
    return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] } };
  }
  return { jsonrpc: '2.0', id, result: {} };
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  try {
    const req = JSON.parse(line);
    if (req.id === undefined) return;
    const resp = await handleRpc(req);
    process.stdout.write(JSON.stringify(resp) + '\n');
  } catch (e) {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: e.message } }) + '\n');
  }
});
