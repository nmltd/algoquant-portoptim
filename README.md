# Portfolio Optimizer

NM FinTech's web application runs basic Markowitz mean–variance optimization using the published AlgoQuant 3.3.2 Java distribution. It downloads historical prices or generates deterministic demo prices, fits the allocation on the initial part of the return history, and compares it with an equal-weight benchmark on the remainder. Reports include weights, equity, drawdown, performance statistics and CSV export.

## Run locally

Use a JDK 21, GitHub CLI with read access to the AlgoQuant release, curl and a valid NM runtime license. Place `nm.lic` in the ignored `license/` directory or set `NM_LICENSE_DIR` to its directory.

```sh
./scripts/dependencies.sh
./scripts/build.sh
./scripts/start.sh
```

The dependency script also fetches the Coinbase cache sources from a pinned AlgoQuant commit. They are compiled alongside the app until a published AlgoQuant distribution includes it.

Open http://localhost:3000 and select **Run optimization** to try the prefilled demo. Set `PORT` to change the listening port. Local JSON reports are saved under `runs/` by default. Set `RUN_DIR` to use a different directory.

## Documentation

The wiki source is in [docs](docs/index.html). It includes a [walkthrough](docs/demo.html), [algorithm and statistics reference](docs/markowitz.html), [market data and saved runs](docs/usage.html), and [Google Cloud setup](docs/deployment.html). The intended public wiki URL is https://nmltd.github.io/algoquant-portoptim-docs/.

## Report storage

Cloud Run uses a private Cloud Storage bucket when `RUN_BUCKET` is set. The service obtains its credentials from the Cloud Run runtime identity. Each report is written as a new object with a generation-match precondition. There is no public list endpoint. Anyone with a report's random ID can read that report. The browser keeps only a list of recent report IDs and labels in local storage.

Coinbase caches complete date ranges in the existing private Cloud Storage bucket when `RUN_BUCKET` is configured, so the same range can be reused across Cloud Run instances. The AlgoQuant disk cache also reuses covered ranges within an instance. Set `COINBASE_CACHE_DIR` to override its local directory (by default `data` locally and `/tmp/portoptim-cache` on Cloud Run).
