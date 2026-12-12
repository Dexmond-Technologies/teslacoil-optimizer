import asyncio
import os
import sys

sys.path.append(
    os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../core/TeslaForge"))
)

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from teslaforge.optimizer.engine import TeslaForgeOptimizer

from app.evaluate import evaluate_coil
from app.models import EvaluationInput

app = FastAPI(title="Tesla Coil Optimizer")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

SEARCH_TRIALS = 60


@app.post("/api/evaluate")
def evaluate(data: EvaluationInput):
    return evaluate_coil(data)


@app.get("/health")
def health_check():
    return {"status": "ok"}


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
