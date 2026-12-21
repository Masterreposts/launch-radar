import {
  createWalletClient,
  createPublicClient,
  http,
  parseUnits,
  formatUnits,
  encodeFunctionData,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';

const RPC = process.env.BASE_RPC_URL || 'https://mainnet.base.org';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const WETH = '0x4200000000000000000000000000000000000006';
const SWAP_ROUTER = '0x2626664c2603336E57B271c5C0b26F421741e481';
const QUOTER = '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a';
const FACTORY = '0x33128a8fC17869897dcE68Ed026d694621f6FDfD';

function addrToWord(a) { return BigInt(a).toString(16).padStart(64, '0'); }
function uintToWord(v) { return BigInt(v).toString(16).padStart(64, '0'); }

async function findPoolFee(publicClient, tokenA, tokenB) {
  const a = String(tokenA).toLowerCase();
  const b = String(tokenB).toLowerCase();
  const [t0, t1] = a < b ? [tokenA, tokenB] : [tokenB, tokenA];
  const feeTiers = [10000, 3000, 500, 100];
  let bestFee = null;
  let bestLiq = 0n;
  for (const fee of feeTiers) {
    try {
      const data = '0x1698ee82' + addrToWord(t0) + addrToWord(t1) + uintToWord(fee);
      const res = await publicClient.call({ to: FACTORY, data });
      if (!res || !res.data || res.data === '0x') continue;
      const pool = '0x' + res.data.slice(26, 66);
      if (!pool || pool === '0x0000000000000000000000000000000000000000') continue;
      const slot0 = await publicClient.call({ to: pool, data: '0x3850c7bd' });
      if (!slot0 || !slot0.data || slot0.data === '0x') continue;
      const sqrtPrice = BigInt('0x' + slot0.data.slice(2, 66));
      if (sqrtPrice === 0n) continue;
      const liqRes = await publicClient.call({ to: pool, data: '0x1a686502' });
      if (!liqRes || !liqRes.data || liqRes.data === '0x') continue;
      const liq = BigInt(liqRes.data);
      if (liq <= 0n) continue;
      if (liq > bestLiq) { bestLiq = liq; bestFee = fee; }
    } catch {}
  }
  return bestFee;
}

async function quote(publicClient, tokenOut, amountIn) {
  const fee = await findPoolFee(publicClient, USDC, tokenOut);
  if (fee === null) return null;
  // QuoterV2 quoteExactInputSingle struct order: tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96
  const data = '0xc6a5026a' + addrToWord(USDC) + addrToWord(tokenOut) + uintToWord(amountIn) + uintToWord(fee) + uintToWord(0);
  const res = await publicClient.call({ to: QUOTER, data });
  if (!res || !res.data || res.data === '0x') return null;
  const amountOut = BigInt('0x' + res.data.slice(2, 66));
  if (amountOut <= 0n) return null;
  return { amountOut, fee };
}

async function main() {
  const pk = process.env.TEST_PRIVATE_KEY;
  if (!pk) { console.error('TEST_PRIVATE_KEY not set'); process.exit(1); }
  const tokenOut = process.env.TEST_TOKEN;
  if (!tokenOut) { console.error('TEST_TOKEN not set'); process.exit(1); }
  const amountUsdc = process.env.TEST_AMOUNT_USDC || '0.5';

  const account = privateKeyToAccount(pk);
  console.log('Account:', account.address);
  const publicClient = createPublicClient({ chain: base, transport: http(RPC) });
  const walletClient = createWalletClient({ account, chain: base, transport: http(RPC) });

  const amountIn = parseUnits(amountUsdc, 6);
  console.log('Buying', amountUsdc, 'USDC of', tokenOut);

  // Approve
  const allowanceData = encodeFunctionData({
    abi: [{ name: 'allowance', type: 'function', stateMutability: 'view', inputs: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }], outputs: [{ type: 'uint256' }] }],
    functionName: 'allowance',
    args: [account.address, SWAP_ROUTER],
  });
  const allowanceRes = await publicClient.call({ to: USDC, data: allowanceData });
  const allowance = BigInt(allowanceRes.data);
  console.log('Allowance:', formatUnits(allowance, 6));
  if (allowance < amountIn) {
    console.log('Approving USDC...');
    const approveHash = await walletClient.writeContract({
      address: USDC,
      abi: [{ name: 'approve', type: 'function', stateMutability: 'nonpayable', inputs: [{ name: 'spender', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ type: 'bool' }] }],
      functionName: 'approve',
      args: [SWAP_ROUTER, amountIn],
    });
    console.log('Approve tx:', approveHash);
    await publicClient.waitForTransactionReceipt({ hash: approveHash });
    console.log('Approved.');
  }

  const q = await quote(publicClient, tokenOut, amountIn);
  if (!q) { console.error('Quote failed'); process.exit(1); }
  console.log('Quote amountOut:', q.amountOut.toString(), 'fee tier:', q.fee);

  const slippageBps = 500n;
  const amountOutMin = (q.amountOut * (10000n - slippageBps)) / 10000n;

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 300);
  const swapData = encodeFunctionData({
    abi: [{
      name: 'exactInputSingle', type: 'function', stateMutability: 'payable',
      inputs: [{
        name: 'params', type: 'tuple',
        components: [
          { name: 'tokenIn', type: 'address' },
          { name: 'tokenOut', type: 'address' },
          { name: 'fee', type: 'uint24' },
          { name: 'recipient', type: 'address' },
          { name: 'deadline', type: 'uint256' },
          { name: 'amountIn', type: 'uint256' },
          { name: 'amountOutMinimum', type: 'uint256' },
          { name: 'sqrtPriceLimitX96', type: 'uint160' },
        ],
      }],
      outputs: [{ type: 'uint256' }],
    }],
    functionName: 'exactInputSingle',
    args: [{
      tokenIn: USDC,
      tokenOut,
      fee: q.fee,
      recipient: account.address,
      deadline,
      amountIn,
      amountOutMinimum: amountOutMin,
      sqrtPriceLimitX96: 0n,
    }],
  });

  console.log('Sending swap...');
  const swapHash = await walletClient.sendTransaction({
    to: SWAP_ROUTER,
    data: swapData,
    value: 0n,
  });
  console.log('Swap tx:', swapHash);
  const receipt = await publicClient.waitForTransactionReceipt({ hash: swapHash });
  console.log('Status:', receipt.status, 'block:', receipt.blockNumber.toString());
  if (receipt.status !== 'success') process.exit(1);
  console.log('SUCCESS');
}

main().catch((e) => { console.error(e); process.exit(1); });
