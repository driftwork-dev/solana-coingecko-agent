import assert from 'node:assert/strict';
import { runAutonomousMission } from './agent_cli.mjs';

const r1 = await runAutonomousMission('Find safe trending Solana pools');
assert.ok(r1.trace.length >= 2);
assert.ok(r1.data.trendingCount > 0);
console.log('Test 1 OK:', r1.summary);

const r2 = await runAutonomousMission('Check LP yield and safety for DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263');
assert.equal(r2.data.safety.symbol.toLowerCase(), 'bonk');
assert.ok(r2.data.pools.length > 0);
console.log('Test 2 OK:', r2.summary);
