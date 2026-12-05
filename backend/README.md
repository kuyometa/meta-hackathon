# safetwin-backend

SafeTwin AI backend (owner: backend-worker, see `CLAUDE.md`): FastAPI API v1, model
adapters with labelled fallback, the Glimmer agent runtime, the module loader and the
in-memory session store. Contract: `contracts/openapi.yaml`.

## Setup

Python ≥ 3.10. Dependencies are pinned in `requirements.lock`.

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate    macOS/Linux: source .venv/bin/activate
pip install -r requirements.lock
```

## Run

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

`--host 0.0.0.0` lets a phone on the same Wi-Fi or hotspot reach the backend at
`http://<computer-LAN-IP>:8000/api/v1` (find the IP with `ipconfig` / `ip addr`; allow
port 8000 through the OS firewall if needed). Check it with:

```bash
curl http://localhost:8000/api/v1/health   # {"status":"ok","apiVersion":"v1"}
```

Interactive docs: `http://localhost:8000/api/v1/docs`.

For the demo on Computer 1, run **one** API process without `--reload`, with
`SAFETWIN_ENGINE=physics_mujoco` in `backend/.env`: "Use the demo room" then serves demo-v2's
pre-computed Strong runs as `cached_run` (#127).

### Muse Glimmer (local llama-server, Computer 1, #13 / #28)

```powershell
C:\tools\llama.cpp\b12973\llama-server.exe -m C:\models\glimmer\Muse-Glimmer-30B-UD-Q4_K_XL.gguf `
  --jinja -c 8192 -ngl 18 -t 8 --host 127.0.0.1 --port 8001 --alias muse-glimmer `
  --temp 1.0 --top-p 0.95 --top-k 64 --reasoning-budget 0 --reasoning-format none
```

- **One copy only** (~15–20 GB RAM). Check `Get-Process llama-server` before starting one, and
  don't restart a server someone stopped on purpose; ask on #28 first.
- **`--reasoning-format none` is required.** Without it, the server parses Glimmer's reasoning
  and does not enforce the JSON schema; Glimmer then invents keys until `max_tokens`, and the
  reply fails with HTTP 500 ("does not match the expected peg-native format"). With it,
  `content` is a short reasoning followed by the schema-valid JSON, which the adapter extracts.
- The adapter sends `chat_template_kwargs: {"reasoning_strength": "minimal"}`; the template
  defaults to `high`, and `--reasoning-budget 0` alone does not turn reasoning off. The schema
  it sends has `$ref`s inlined, no `pattern`s (they break the server's grammar) and the run's
  ids, actions and sources as enums; replies are still validated against the full schema.
- About 4 tok/s: one analysis takes 5–8 min, so live analyses stay `rule_fallback`. Record
  them offline and the API serves them as `muse_glimmer` / `cached` for a matching run:

```bash
GLIMMER_BASE_URL=http://127.0.0.1:8001/v1 GLIMMER_MODEL=muse-glimmer \
  python -m app.agent.record analysis --twin <room-session.json> --run <run.json> --max-tokens 2000
GLIMMER_BASE_URL=http://127.0.0.1:8001/v1 GLIMMER_MODEL=muse-glimmer \
  python -m app.agent.record attributes --objects <room-analysis.json>
```

Recordings go to `DATA_DIR/glimmer/` (git-ignored). The demo-v2 analyses are recorded there
on Computer 1 (#28).

## Configuration

All settings come from environment variables (or an uncommitted `backend/.env`). Every
model setting is optional: when it is missing, that model runs in fallback mode (demo
fixture or rule-based), and the app still starts.

| Variable | Used for | Missing → |
|---|---|---|
| `GLIMMER_BASE_URL` | Local Muse Glimmer server on Computer 1 (ADR-0002), e.g. `http://<ip>:8080/v1` | rule-based agent fallback |
| `GLIMMER_MODEL` | Model name served there | rule-based agent fallback |
| `MODEL_API_KEY` | Meta Model API key (SAM 3.1) | demo room fixture |
| `SAM3D_API_KEY` | SAM 3D | cached / demo assets |
| `MODEL_PROVIDER` | Provider selector | default provider |
| `FAL_KEY` | fal.ai key (SAM 3 + SAM 3D), **Computer 1 only** | no live 3D |
| `LIVE_3D` | `true` to allow live fal calls (cost guard, default `false`) | cache, else demo room |
| `FAL_TIMEOUT_S` | wall-clock limit per fal call (default 300) | |
| `RECONSTRUCT_PROMPTS` | JSON list of SAM 3 prompts | built-in furniture list |
| `DATA_DIR` | local GLB store + reconstruction cache (default `backend/.data/`, git-ignored) | |
| `SAFETWIN_ENGINE` | `physics_mujoco` or `physics_shake`; the demo uses `physics_mujoco` (its cached runs are MuJoCo) | the module default (`physics_shake`) |
| `SAM_DETECTOR` | `sam31` (default) or `sam3` | `sam31` |
| `COACD_BUDGET_S` | CoACD seconds per mesh for `physics_mujoco` | the library default (20 s) |
| `CORS_ORIGINS` | JSON list of allowed web origins | Expo dev ports on localhost; private LAN addresses are allowed by regex |

Never commit `.env` files or keys.

## Endpoints (fixture mode, #15)

| Endpoint | Today |
|---|---|
| `GET /modules` | `contracts/fixtures/modules.json` |
| `POST /rooms/analyze` | multipart (`image` JPEG/PNG ≤ 10 MB, optional `sessionId`, `useDemo`). Returns the demo room analysis (`source: demo`). The photo is **held in memory for that session's reconstruction only**, never written to disk or logs |
| `PUT` / `GET /rooms/{sessionId}` | saves / reads the confirmed twin in memory |
| `POST /modules/{moduleId}/run` | `safetwin_sim.run_module()` on the session's twin (deterministic). Without the simulation library: the demo baseline fixture |
| `POST /rooms/{sessionId}/reconstruct` | `202` + a reconstruction job (one at a time; 429 when busy; 422 with no photo in memory). Returns the session's existing job if there is one |
| `GET /jobs/{jobId}` | job state; `result` is the twin with SAM 3D meshes when `done` |
| `GET /assets/{assetId}` | normalized per-object GLB (`model/gltf-binary`) |
| `POST /agent/analyze` | rule-based `SafetyAnalysis` from the run's events (`source: rule_fallback`); the demo fixture for the demo run |

Fixtures are read from `contracts/fixtures/` at the repo root (never copied). The session
`sess_demo_01` is pre-loaded with the demo room. Sessions live in memory only (bounded,
lost on restart). `safetwin_sim` is imported from the installed package or, if absent,
from the repo's `simulation/` folder.

### Whole-room 3D (ADR-0003, #34)

`/reconstruct` runs in a background thread: SAM 3 (`fal-ai/sam-3/image`, one call per
prompt) → SAM 3D (`fal-ai/sam-3/3d-objects`, one `mask_url` per object) → the simulation
pipeline (frame mapping, layout fix, GLB normalization). Every outcome is labelled:

| `source` | When |
|---|---|
| `cached` | same photo + prompts done before (no fal call; cache in `DATA_DIR`) |
| `live` | `LIVE_3D=true` and `FAL_KEY` set: fal calls made, result cached |
| `demo` | live 3D off: the demo room from `contracts/fixtures/reconstruction-job.done.json` |
| `fallback` | fal failed or found nothing: the current twin (boxes) is kept |

The photo is dropped when the job ends; the cache keeps only its hash and the GLBs.
Tests replay a recorded fal run and never call fal.

## Errors

Every error uses the spec §7 envelope and never includes stack traces or internals:

```json
{ "error": { "code": "NOT_FOUND", "message": "...", "retryable": false, "fallbackAvailable": false, "requestId": "req_..." } }
```

The same `requestId` is returned in the `X-Request-ID` header.

## Checks

```bash
pytest -q
ruff check . && ruff format --check .
```
