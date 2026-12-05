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
| `CORS_ORIGINS` | JSON list of allowed web origins | Expo dev ports on localhost; private LAN addresses are allowed by regex |

Never commit `.env` files or keys.

## Endpoints (fixture mode, #15)

| Endpoint | Today |
|---|---|
| `GET /modules` | `contracts/fixtures/modules.json` |
| `POST /rooms/analyze` | multipart, ≤ 10 MB; the photo is read and discarded, never stored. Returns the demo room in a **new session** (`source: demo`, `modelRun.status: mock`) |
| `PUT` / `GET /rooms/{sessionId}` | saves / reads the confirmed twin in memory |
| `POST /modules/{moduleId}/run` | `safetwin_sim.run_module()` on the session's twin (deterministic). Without the simulation library: the demo baseline fixture |
| `POST /agent/analyze` | rule-based `SafetyAnalysis` from the run's events (`source: rule_fallback`); the demo fixture for the demo run |

Fixtures are read from `contracts/fixtures/` at the repo root (never copied). The session
`sess_demo_01` is pre-loaded with the demo room. Sessions live in memory only (bounded,
lost on restart). `safetwin_sim` is imported from the installed package or, if absent,
from the repo's `simulation/` folder.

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
