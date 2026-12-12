# Solana CoinGecko Alpha & Risk Intelligence Agent + MCP Server
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-driftwork-dev-solana-coingecko-agent-c2550424/badge.svg)](https://www.tensorblock.co/mcp/servers/github-driftwork-dev-solana-coingecko-agent-c2550424)


**Live Autonomous Agent Console:** https://driftwork-dev.github.io/solana-coingecko-agent/  
**Companion Telegram Bot:** [@DriftGuardRadarBot](https://t.me/DriftGuardRadarBot)

An autonomous Solana DeFi research agent and **Model Context Protocol (MCP)** server that chains live **CoinGecko Onchain / GeckoTerminal** market & pool APIs with **Solana Mainnet JSON-RPC** and **RugCheck** verification to discover safe yield, audit SPL tokens, and inspect wallet portfolios without API-key lock-in.

## Architecture
- **MCP Server (`mcp_server.mjs`)**: Zero-dependency JSON-RPC stdio server (`initialize`, `tools/list`, `tools/call`) ready for Claude Desktop, Cursor, or any MCP-compatible AI runtime.
  - `get_trending_solana_pools` — Live trending Solana pools from CoinGecko Onchain API
  - `scan_token_safety` — On-chain Mint/Freeze authority check + Top-10 holder % + liquidity depth
  - `find_best_lp_pools` — Raydium, Orca & Meteora fee APR comparison
  - `audit_solana_wallet` — Solana RPC SOL balance + SPL token holdings scan
- **Autonomous Multi-Step Agent (`agent_cli.mjs` + Web Console `docs/`)**: Plans and executes multi-tool pipelines with step-by-step execution traces (`trending_pools` -> filter liquid pools -> Solana RPC `getAccountInfo` -> risk scoring -> ranked recommendations).

## How CoinGecko API & Solana Are Used
- **CoinGecko Onchain API**: Powers live trending pool discovery (`/networks/solana/trending_pools`), token pricing/FDV/liquidity (`/networks/solana/tokens/{mint}`), and pool TVL/volume rankings (`/networks/solana/tokens/{mint}/pools`), supporting `COINGECKO_API_KEY` (`x-cg-pro-api-key`) with automatic public fallback.
- **Solana Mainnet JSON-RPC**: Queries `getAccountInfo` (`jsonParsed`) for live Mint/Freeze authorities, `getBalance`, and `getTokenAccountsByOwner` for SPL portfolio audits.

## Run Locally
```bash
npm test
node agent_cli.mjs "Find safe trending Solana pools"
node mcp_server.mjs
```

## Screenshots
![Autonomous Alpha Discovery](docs/screenshot-trending.png)
![LP Yield Analysis](docs/screenshot-jup-lp.png)
