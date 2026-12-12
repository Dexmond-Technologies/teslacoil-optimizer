"""Krittr operator loop scored by TeslaForge.

The shared library runs Krittr's seed, rank, selection, crossover, and mutation.
This module scores the eight decoded coil parameters. It does not replace those
operators, and it does not call the pointmass plant.
"""

import ctypes
import json
import math
import os

from teslaforge.optimizer.engine import TeslaForgeOptimizer

_LIB = None
_OPTIMIZER = None

ScoreFn = ctypes.CFUNCTYPE(
    ctypes.c_int,
    ctypes.POINTER(ctypes.c_double),
    ctypes.c_int32,
    ctypes.POINTER(ctypes.c_double),
    ctypes.POINTER(ctypes.c_double),
    ctypes.POINTER(ctypes.c_double),
    ctypes.c_void_p,
)


class TcEvolveRequest(ctypes.Structure):
    _fields_ = [
        ("run_seed", ctypes.c_uint64),
        ("population", ctypes.c_int32),
        ("generations", ctypes.c_int32),
        ("genome_bytes", ctypes.c_int32),
        ("max_attempts", ctypes.c_int32),
    ]


def library_path() -> str:
    return os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "..", "native", "build", "libcoil_evo.so")
    )


def _load():
    global _LIB
    if _LIB is None:
        path = library_path()
        if not os.path.isfile(path):
            raise FileNotFoundError(path)
        lib = ctypes.CDLL(path)
        lib.tc_krittr_evolve.argtypes = [
            ctypes.POINTER(TcEvolveRequest),
            ScoreFn,
            ctypes.c_void_p,
            ctypes.c_char_p,
            ctypes.c_int32,
        ]
        lib.tc_krittr_evolve.restype = ctypes.c_int
        _LIB = lib
    return _LIB


@ScoreFn
def _score(params, n, tuning, wire, fitness, _user):
    optimizer = _OPTIMIZER
    if optimizer is None or n != 8:
        return 1
    try:
        tuning_hz, wire_m = optimizer.score_candidate(
            float(params[0]),
            int(params[1]),
            float(params[2]),
            float(params[3]),
            float(params[4]),
            float(params[5]),
            float(params[6]),
            float(params[7]),
        )
    except Exception:
        return 1
    if not math.isfinite(tuning_hz) or not math.isfinite(wire_m):
        return 1
    tuning[0] = float(tuning_hz)
    wire[0] = float(wire_m)
    fitness[0] = -(float(tuning_hz) + float(wire_m))
    return 0


def evolve_coil(
    capacitance_f: float,
    population: int = 8,
    generations: int = 3,
    genome_bytes: int = 128,
    max_attempts: int = 32,
    run_seed: int = 1,
) -> dict:
    if not (capacitance_f > 0):
        raise ValueError("capacitance_f must be positive")
    if population < 4 or population > 16:
        raise ValueError("population must be from 4 to 16")
    if generations < 1 or generations > 6:
        raise ValueError("generations must be from 1 to 6")
    if genome_bytes < 64 or genome_bytes > 1024:
        raise ValueError("genome_bytes must be from 64 to 1024")
    if max_attempts < 1 or max_attempts > 64:
        raise ValueError("max_attempts must be from 1 to 64")
    if run_seed < 0 or run_seed > 9007199254740991:
        raise ValueError("run_seed must be from 0 to 2^53-1")

    global _OPTIMIZER
    optimizer = TeslaForgeOptimizer(target_power_w=0.0, primary_cap_f=capacitance_f)
    lib = _load()
    request = TcEvolveRequest(
        run_seed=run_seed,
        population=population,
        generations=generations,
        genome_bytes=genome_bytes,
        max_attempts=max_attempts,
    )
    out = ctypes.create_string_buffer(65536)
    _OPTIMIZER = optimizer
    try:
        code = lib.tc_krittr_evolve(ctypes.byref(request), _score, None, out, 65536)
    finally:
        _OPTIMIZER = None
    payload = json.loads(out.value.decode("utf-8"))
    payload["return_code"] = int(code)
    if code != 0 or not payload.get("ok"):
        return payload

    best = payload["best"]["params"]
    named = {
        "sec_radius_mm": float(best[0]),
        "sec_turns": int(round(float(best[1]))),
        "sec_wire_dia": float(best[2]),
        "pri_clearance_mm": float(best[3]),
        "pri_turns": float(best[4]),
        "pri_spacing_mm": float(best[5]),
        "top_minor_mm": float(best[6]),
        "top_major_mm": float(best[7]),
    }
    tuned = optimizer.local_tune_primary_turns(named)
    tuned_error, tuned_wire = optimizer.score_candidate(
        named["sec_radius_mm"],
        named["sec_turns"],
        named["sec_wire_dia"],
        named["pri_clearance_mm"],
        tuned,
        named["pri_spacing_mm"],
        named["top_minor_mm"],
        named["top_major_mm"],
    )
    payload["local_tune_primary_turns"] = tuned
    payload["local_tune_note"] = (
        "SciPy adjustment of primary turns after the Krittr run. Not a Krittr mutation."
    )
    payload["after_local_tune"] = {
        "pri_turns": tuned,
        "tuning_error_hz": tuned_error,
        "secondary_wire_length_m": tuned_wire,
    }
    return payload
