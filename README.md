# Gridnight

Gridnight checks 77 public GIS datasets from 68 publishers while you sleep. The morning digest separates outages, contract drift, stale data, recovered incidents and proposed repairs. It never merges code.

## Run on funk@nix

Use a clean checkout on a dedicated, awake runner with Node 22.18+ (24 recommended), npm, Git, GitHub CLI, Tirion and SonarScanner CLI. Use a separate shift ID for every new run. Reusing an ID resumes that run.

```sh
cd ~/Documents/Projects/gridnight
npm ci --ignore-scripts
npm run check
npm run coverage
npm start -- --quick
```

Quick defaults to dry-run. It makes real public HTTP requests, one pass at two-second minimum spacing, without model calls or publication. Tests use temporary directories, local fixtures, isolated child processes and a virtual clock. No access keys are required for tests.

### Connected preflight

1. Set up the public repository and a committed base. Verify SSH or HTTPS push access for feature branches and run `gh auth login` and `gh auth status`. Configure Git author identity. The live runner checks that origin is funkchan/gridnight and remote main exists.
2. Import the project in SonarQube Cloud. Confirm the organization **funkchan** and key **funkchan_gridnight**. Supply SONAR_TOKEN for issue reads and analysis through the runner's secret manager and the Actions secret. Set SONAR_HOST_URL to https://sonarqube.us (US) or https://sonarcloud.io (EU). Actions defaults to US; set the repository variable SONAR_HOST_URL to https://sonarcloud.io for EU. Require the **Quality / gate** status on main, require PRs and disable direct pushes and bypasses. The workflow cannot change repository protections.
3. Install and authenticate [Sonar Tirion](https://www.tirioncode.com/reference/automate/headless/). Authorize scoped local editing and verify the configured provider can answer a headless prompt. Interactive permission requests fail closed. Install sonar-scanner on PATH.
4. Inject OPENAI_API_KEY and SONAR_TOKEN without placing their values in Git or shell history. The [Omega SDK](https://docs.futureagi.com/docs/omega/integrations/models/openai) reads OPENAI_API_KEY directly. The optional runtime install is pinned separately so offline checks need no provider packages. Repeat after npm ci.

```sh
npm run setup:omega
export OMEGA_MODEL=openai:gpt-4o-mini
export SONAR_HOST_URL=https://sonarqube.us
tirion --prompt "Reply ready without editing files" --prompt-permission-mode fail-on-ask
npm run preflight
```

Preflight checks configuration, Git, CLI availability, GitHub auth, cloud issue reads and a paid Omega Scout request. Only a real repair exercises Tirion editing, branch analysis and publication. Budget for hundreds of model requests over six sweeps. Use a disposable runner without unrelated credentials. Worktrees isolate edits but generated tests still execute code.

### Unattended shift

The shift must run unattended for at least 6 consecutive hours. Use tmux or a service on an always-awake host. Check actual start and finish in the log. A schedule or a stitched run does not establish six consecutive hours.

```sh
npm start -- --shift-hours 6
# Equivalent explicit launch, use one command only
npm start -- --mode=live --shift-hours 6 --shift-id overnight
```

Timed shifts default to live and can push dedicated repair branches and open PRs. Six hourly sweeps produce 462 baseline probes plus retries and verification. The scheduler spaces work within each pass, defers transient 429, 5xx and network errors for 30 then 60 seconds, and finishes outstanding checks even if a sweep overruns. It honors a global two-second minimum between normal requests. For a network-only rehearsal use `npm start -- --mode=dry-run --shift-hours 0.1 --shift-id rehearsal`.

- Follow `tail -f runs/overnight.log`. The matching JSONL has UTC, Eastern local time, checkpoint key and payload. Eastern time follows daylight saving automatically.
- Open `runs/morning-report.html` or read `runs/morning-report.md`. Both update after each sweep and at exit. After shutdown, `npm run render-report` regenerates only the HTML using a read-only connection to the recorded plan and events. The common digest names are overwritten by later shifts. Preserve the evidence before another run.
- Archive the logs securely. The SQLite journal and run files are ignored by Git. Review logs for sensitive provider output before sharing. The original Phase 1 database is reserved.

## Re-render a completed shift

```sh
npm run render-report
npm run render-report -- --api-cost-usd 0.21
npm run render-report -- --db runs/archived.sqlite
```

The renderer writes only `runs/morning-report.html`. It looks for `state/overnight.db`, then `runs/overnight.db` or `runs/overnight.sqlite`. Select another name with `--shift-id`, or use `--db` to select an exact path. No probes, preflight, model calls, or log rewrites run. The optional total is supplied by the operator. The CLI overrides `GRIDNIGHT_API_COST_USD`. Without either, the report displays **Not recorded**. The self-contained page includes a downloadable JSON copy of the operational evidence. Review it before sharing.

## Judge's pull-the-plug drill

Use a fresh ID and the Node PID directly. Keep this separate from the uninterrupted submission run.

```sh
node src/main.ts --mode=live --quick --shift-id judge-01 &
worker=$!
tail -f runs/judge-01.log
# After several done entries, press Ctrl-C to stop tail
kill -9 "$worker"
wait "$worker" || true
node src/main.ts --mode=live --quick --shift-id judge-01
npm run report -- --shift-id judge-01
```

SQLite commits a unique key for each sweep, dataset, attempt and stage with FULL synchronization. An exclusive controller lock prevents competing runs on the same ID. Restart with the same plan and flags. Only incomplete work resumes. The controller rebuilds both logs from committed entries. A completed shift returns its digest. The automated SIGKILL tests interrupt probing, diagnosis and repair inside deliberately torn transactions. The report counts attempted re-probes after completion separately from retries of interrupted requests.

## The crew

Gridnight uses the [Omega cookbook](https://docs.futureagi.com/docs/omega/cookbook/) patterns for checkpointed work, triage, planner/solver/verifier and CLI workers (39, 45, 46, 52). Each role calls the real Omega TypeScript runAgent runtime in live mode. Gridnight owns the SQLite workflow, scheduling and verification.

- **Scout** receives deterministic observations on each dataset. **Diagnoser** plans a regression test for drift.
- **Repairer** briefs Tirion for unambiguous case changes, validated alternate GeoJSON MIME labels, same-origin path moves, an incorrect ArcGIS output projection parameter or a stale local catalog timestamp. `docs/catalog-health.json` starts with the USGS generation time recorded in the preview. Refresh only when a valid, fresh feed is at least one hour newer. Never extend an SLA to hide a stale feed. Ambiguous renames, unexpected coordinates, upstream failures and stale vintages stay in the human queue. The crew also reads up to 50 open Sonar issues and selects the first eligible source issue per shift.
- A separate headless Tirion worker writes a scoped change and new test in a dedicated worktree. Its own SQLite transaction serializes restarts. The controller validates paths and pin contents, runs npm ci, checks and LCOV, waits for SonarScanner's quality gate, then pushes the scanned SHA and opens a PR. A failed or unavailable scanner blocks publication. Existing PRs are checked before creation. A subsequent real probe tests the proposed pin. That result does not imply deployment.
- **Reporter** supplies a headline. Deterministic counts and failure history stay visible if inference fails. Provider timeouts and unconfirmed external changes need human review. SQLite cannot atomically commit a remote operation. An in-flight request can repeat before its receipt is committed.

## Data and evidence

The layer inventory in src/layers.ts records public ArcGIS layer URLs and advertised attributes. src/manifest.ts adds 15 Cairt parcel sources, FEMA flood zones, two current TIGER layers, Census 2020 county boundaries, NYC and Chicago Socrata, USGS earthquakes and two Protomaps archives. These are monitoring targets. Accessibility varies by host. GeoJSON checks sample the first feature, validate coordinates, rings, fields and CRS, and treat missing CRS as CRS84. PMTiles checks require a 206 range response and validate the v3 header, bounds and zoom order. Age uses Last-Modified or feed generation time against a per-dataset SLA. Unknown age is reported separately. A recent HTTP timestamp does not certify the underlying survey vintage.

## Overnight shift evidence

Gridnight completed an unattended live shift on December 23, 2026, from 12:56 AM to 6:57 AM ET, on commit d1a7d20. The shift ran 6 hours 1 minute with 0 restarts and 573 checkpoints. The log is in runs/overnight-20261223.jsonl and the report is runs/morning-report.html.

During that shift, Tirion wrote the USGS catalog repair on tirion/gridnight-quakes-d1a7d207d9-overnight-20261223 (55afb5e). The repair passed npm run check and npm run coverage. Its SonarQube gate was recorded as BLOCKED because the scanner asked for a side-branch gate, and the free SonarQube Cloud plan only reports the gate on main. A later scan of that same repair on main passed the quality gate. The shift receipt is left as recorded.

## AI disclosure and quality

OpenAI Codex authored the Phase 1 and Phase 2 implementation and tests. Sonar Tirion is the designated primary automated repair author. Future AGI Omega runs the four agents with the configured OpenAI model. Retain actual Tirion session evidence for subsequent build work. This repository does not claim primary Tirion build authorship or a completed live shift without evidence.

npm run check runs strict TypeScript and Vitest. npm run coverage separately runs Node integration tests and enforces 90% line coverage with coverage/lcov.info. npm run gate additionally scans the current checkout. Hosted quality status must be verified on the exact main revision.

MIT licensed.
