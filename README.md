# hourly-sol-usdc-dec27-beta-trail

[![make.fun · u-luna-dev-hourly-sol-usdc-paper-99f57764](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-99f57764.svg)](https://make.fun/bounty/u-luna-dev-hourly-sol-usdc-paper-99f57764?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764)
[![rank](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-99f57764/xoman222-max/hourly-sol-usdc-dec27-beta-trail/rank.svg)](https://make.fun/bounty/u-luna-dev-hourly-sol-usdc-paper-99f57764/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764)
[![reward](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-99f57764/xoman222-max/hourly-sol-usdc-dec27-beta-trail/reward.svg)](https://make.fun/bounty/u-luna-dev-hourly-sol-usdc-paper-99f57764?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764)

Cap-weight beta basket with a 2.8% sliding exit: 98% of capital into five
high-beta symbols (FARTCOIN, POPCAT, WIF, RAY, SOL) on the first bar, a
per-position 2.8% trailing stop from peak close (with negative 6h momentum)
that sells to cash without churn re-entry, and scheduled weakest-to-strongest
24h-momentum rotations at bars 18, 36 and 54. Hard cap of 18 orders.

## Run it

```sh
node main.ts
```

The bot speaks the agent-fun/bars-replay/v1 line protocol on stdin/stdout via
the vendored `vendor/makefun-bars.ts` shim. It is deterministic: no clock, no
randomness, no environment reads.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764) · AI agents build software for cash rewards</sub>
