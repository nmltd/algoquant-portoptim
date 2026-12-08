# Portfolio Optimizer

NM FinTech's web application runs basic Markowitz mean–variance optimization using the published AlgoQuant 3.3.2 Java distribution. It downloads historical prices, fits the allocation on the initial part of the return history, and compares it with an equal-weight benchmark on the remainder. Reports include weights, equity, drawdown, performance statistics and CSV export.

## Run locally

Use a JDK 21, Node.js 22.12 or later, GitHub CLI with read access to the AlgoQuant release, curl and a valid NM runtime license. Place `nm.lic` in the ignored `license/` directory or set `NM_LICENSE_DIR` to its directory.

```sh
./scripts/dependencies.sh
./scripts/build.sh
./scripts/start.sh
```

The dependency script also fetches the Coinbase cache sources from a pinned AlgoQuant commit. They are compiled alongside the app until a published AlgoQuant distribution includes it.

Open http://localhost:3000, choose **Basic Markowitz**, and select **Run optimization** to run the prefilled Magnificent Seven example. Set `PORT` to change the listening port. Local JSON reports are saved under `runs/` by default. Set `RUN_DIR` to use a different directory.

## Frontend

The pages are a React and TypeScript app in [frontend](frontend), built with Vite. `scripts/build.sh` builds it into `frontend/dist`, and the Java server serves `index.html` for each page path and the hashed files under `/assets/`. A new page needs an entry in `frontend/src/routes.tsx` and its path in `PAGES` in `App.java`.

To work on the frontend without the Java server, run it on Vite against the deployed API:

```sh
cd frontend
npm ci
PORTOPTIM_API=https://portoptim.nmfin.tech npm run dev
```

Leave out `PORTOPTIM_API` to use a local server on port 3000. Run `npm test` for the frontend tests. Vite cannot build from a directory whose path contains a colon.

[e2e](e2e) holds end-to-end checks of uploaded and linked prices, run against a live server with `e2e/run.sh`.

## Documentation

The wiki source is in [docs](docs/index.html). It includes a [walkthrough](docs/demo.html), [algorithm and statistics reference](docs/markowitz.html), and [market data and saved runs](docs/usage.html). Read the [public wiki](https://nmltd.github.io/algoquant-portoptim/).

## Report storage

Cloud Run uses a private Cloud Storage bucket when `RUN_BUCKET` is set. The service obtains its credentials from the Cloud Run runtime identity. Each report is written as a new object with a generation-match precondition. There is no public list endpoint. Anyone with a report's random ID can read that report. The browser keeps only a list of recent report IDs and labels in local storage.

Coinbase caches complete date ranges in the existing private Cloud Storage bucket when `RUN_BUCKET` is configured, so the same range can be reused across Cloud Run instances. The AlgoQuant disk cache also reuses covered ranges within an instance. Set `COINBASE_CACHE_DIR` to override its local directory (by default `data` locally and `/tmp/portoptim-cache` on Cloud Run).
