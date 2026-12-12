import math
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
sys.path.insert(
    0,
    os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../core/TeslaForge")),
)

from app.coil_evolve import evolve_coil
from teslaforge.optimizer.engine import TeslaForgeOptimizer

WIRES = (0.2, 0.3, 0.4, 0.5)


def _bounds(params):
    radius, turns, wire, clearance, pri_turns, spacing, minor, major = params
    assert 50.0 <= radius <= 200.0
    assert 800 <= int(round(turns)) <= 2500
    assert any(math.isclose(wire, item, rel_tol=0.0, abs_tol=1e-12) for item in WIRES)
    assert 20.0 <= clearance <= 100.0
    assert 3.0 <= pri_turns <= 15.0
    assert 2.0 <= spacing <= 10.0
    assert 50.0 <= minor <= 150.0
    assert minor * 2.0 + 50.0 <= major <= 1000.0


def test_score_candidate_returns_finite_tuning_and_wire():
    optimizer = TeslaForgeOptimizer(target_power_w=0.0, primary_cap_f=22e-9)
    tuning, wire = optimizer.score_candidate(40.0, 1000, 0.25, 40.0, 6.0, 5.0, 60.0, 250.0)
    assert math.isfinite(tuning)
    assert math.isfinite(wire)
    assert tuning >= 0.0
    assert wire > 0.0


def test_krittr_coil_evolution_matches_teslaforge_and_repeats():
    first = evolve_coil(
        22e-9,
        population=4,
        generations=2,
        genome_bytes=128,
        max_attempts=32,
        run_seed=1,
    )
    second = evolve_coil(
        22e-9,
        population=4,
        generations=2,
        genome_bytes=128,
        max_attempts=32,
        run_seed=1,
    )
    assert first["return_code"] == 0
    assert first["ok"] is True
    assert first["through_basic_evo_run"] is False
    assert first["phenotype"] == "dna-fold-v1"
    assert first["evo_run_plant"] == "pointmass-v1"
    assert first["generations"] == 2
    assert len(first["by_generation"]) == 2
    assert first["evaluations"] == 8
    assert "make_seed_genome" in first["operators"]
    assert "crossover" in first["operators"]
    assert "mutate_child" in first["operators"]

    optimizer = TeslaForgeOptimizer(target_power_w=0.0, primary_cap_f=22e-9)
    for row in first["by_generation"] + [first["best"]]:
        params = row["params"]
        _bounds(params)
        tuning, wire = optimizer.score_candidate(
            params[0],
            int(round(params[1])),
            params[2],
            params[3],
            params[4],
            params[5],
            params[6],
            params[7],
        )
        assert math.isclose(tuning, row["tuning_hz"], rel_tol=0.0, abs_tol=1e-6)
        assert math.isclose(wire, row["wire_m"], rel_tol=0.0, abs_tol=1e-9)
        assert math.isclose(-(tuning + wire), row["fitness"], rel_tol=0.0, abs_tol=1e-6)

    assert first["by_generation"] == second["by_generation"]
    assert first["best"] == second["best"]
    assert first["local_tune_primary_turns"] == second["local_tune_primary_turns"]
    assert "Not a Krittr mutation" in first["local_tune_note"]
