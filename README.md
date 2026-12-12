# Tesla Coil Optimizer

Prototype. Closed-form estimates for a single-layer secondary, a flat primary, and an isolated toroid topload. Not a measurement of a built coil, and not a safety approval.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

## What it calculates

The Python API `POST /api/evaluate` returns:

- Wheeler inductance for the secondary solenoid and the flat primary
- Medhurst self-capacitance of the secondary
- Isolated-toroid topload capacitance
- Resonant frequencies from those L and C values
- Neumann coupling, with the flat primary in the plane of the secondary low end
- Secondary DC resistance and AC resistance at the secondary resonant frequency

The supply voltage is used only to compare the capacitor voltage rating with the sine-wave peak. It does not enter L, C, frequency, coupling, or resistance.

If coupling cannot be computed, the API returns null. It does not substitute a number.

`Search for a coil` opens a websocket at `/api/ws/optimize`. Optuna searches secondary size, wire, turns, topload, and primary clearance to reduce frequency mismatch and secondary wire length, then adjusts primary turns toward the secondary frequency. The search does not model power, spark length, or loss. Primary wire diameter is fixed at 6 mm. The screen then evaluates that coil with the same formulas.

## What it does not do

- It does not predict spark length, current, breakdown, or efficiency.
- It does not model a helical primary, a disc topload, or a coil measured on the bench.
- Milestones 2 through 6 in `core/TeslaForge/README.md` are still open.
- A comparison with two published JavaTC outputs is in `core/TeslaForge/FORMULA_CHECK.md`. That file is produced by `tests/test_published_javatc.py`. Disagreements are recorded there. They are not a claim that the formulas match a built coil.

## Krittr

Krittr is not part of this tool. The optimizer does not call it. A directory named `Krittr/` on a development machine is a separate git checkout. It is gitignored here and was left on disk because that checkout has its own history.

## Run locally

Python API:

```bash
cd apps/backend-python
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
pip install -e ../../core/TeslaForge
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

React screen:

```bash
cd apps/frontend
npm install
npm run dev
```

The screen is at `http://localhost:5173`. It calls `http://localhost:8000` unless `VITE_API_URL` is set.

Docker Compose runs the same two services:

```bash
cd apps
docker compose up --build
```

## Tests

```bash
cd core/TeslaForge
pytest tests/
cd ../../apps/backend-python
pytest tests/
```

## Layout

- `core/TeslaForge/`: formulas and the Optuna search
- `apps/backend-python/`: FastAPI wrapper
- `apps/frontend/`: React screen
- `apps/consensus_engine/`: separate script, not used by the coil API

> **Caution.** A built coil can kill. These numbers are idealized estimates. Have a qualified person check any hardware before it is powered.

Developed at [Dexmond Technologies](https://dexmond.com).
