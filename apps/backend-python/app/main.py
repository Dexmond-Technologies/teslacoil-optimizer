import asyncio
import os
import sys

sys.path.append(
    os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../core/TeslaForge"))
)

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from teslaforge.optimizer.engine import TeslaForgeOptimizer

from app.coil_evolve import evolve_coil
from app.evaluate import evaluate_coil
from app.engine_status import krittr_status
from app.models import EvaluationInput

app = FastAPI(title="Tesla Coil Optimizer")

_default_origins = [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:4173",
    "http://localhost:4173",
]
_env_origins = [
    o.strip()
    for o in os.getenv("TESLAFORGE_ALLOWED_ORIGINS", "").split(",")
    if o.strip() and o.strip() != "*"
]
ALLOWED_ORIGINS = _env_origins if _env_origins else _default_origins

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

SEARCH_TRIALS = 60


@app.post("/api/evaluate")
def evaluate(data: EvaluationInput):
    return evaluate_coil(data)


@app.get("/health")
def health_check():
    return {"status": "ok"}


class CoilEvolveInput(BaseModel):
    capacitance_nf: float
    population: int = 8
    generations: int = 3
    genome_bytes: int = 128
    max_attempts: int = 32
    run_seed: int = 1


@app.get("/api/krittr/status")
def krittr_engine_status():
    return krittr_status()


@app.post("/api/krittr/evolve")
def krittr_evolve(body: CoilEvolveInput):
    try:
        result = evolve_coil(
            capacitance_f=body.capacitance_nf * 1e-9,
            population=body.population,
            generations=body.generations,
            genome_bytes=body.genome_bytes,
            max_attempts=body.max_attempts,
            run_seed=body.run_seed,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=500, detail=f"coil driver is not built: {exc}") from exc
    if result.get("return_code") != 0 or not result.get("ok"):
        raise HTTPException(status_code=422, detail=result)
    return result


@app.websocket("/api/ws/optimize")
async def websocket_optimize(websocket: WebSocket):
    await websocket.accept()
    task = None
    try:
        data = await websocket.receive_json()
        capacitance_nf = float(data.get("capacitance_nf", 0))
        if not (capacitance_nf > 0):
            await websocket.send_json(
                {"status": "error", "message": "capacitance_nf must be a positive number."}
            )
            await websocket.close()
            return

        optimizer = TeslaForgeOptimizer(
            target_power_w=0.0,
            primary_cap_f=capacitance_nf * 1e-9,
        )
        queue: asyncio.Queue = asyncio.Queue()
        loop = asyncio.get_running_loop()

        def optuna_callback(study, trial):
            if trial.values:
                payload = {
                    "trial": trial.number,
                    "tuning_error_khz": trial.values[0] / 1000.0,
                }
                asyncio.run_coroutine_threadsafe(queue.put(payload), loop)

        async def run_optimizer():
            study = await asyncio.to_thread(
                optimizer.optimize,
                n_trials=SEARCH_TRIALS,
                callbacks=[optuna_callback],
            )
            design = optimizer.design_from_study(study)
            design["n_trials"] = SEARCH_TRIALS
            await queue.put({"status": "complete", "design": design})

        task = asyncio.create_task(run_optimizer())
        while True:
            msg = await queue.get()
            await websocket.send_json(msg)
            if msg.get("status") == "complete":
                break
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        try:
            await websocket.send_json({"status": "error", "message": str(exc)})
        except Exception:
            pass
    finally:
        if task is not None and not task.done():
            task.cancel()
