"""Measured Krittr C++ boundary. This module does not run evolution and does not invent fitness."""

import hashlib
import os

from app.coil_evolve import library_path

_FLIGHT = "/tmp/krittr-evo-evidence/libkrittr_flight.a"
_EVO_RUN = "/tmp/krittr-evo-evidence/evo/evo_run"
_FLIGHT_PIC = "/tmp/krittr-flight-pic/libkrittr_flight.a"


def _sha256(path: str):
    if not os.path.isfile(path):
        return None
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def krittr_status() -> dict:
    flight_sha = _sha256(_FLIGHT)
    evo_sha = _sha256(_EVO_RUN)
    pic_sha = _sha256(_FLIGHT_PIC)
    driver = library_path()
    driver_sha = _sha256(driver)
    driver_built = driver_sha is not None
    return {
        "integration": "operators" if driver_built else "incomplete",
        "coil_neuroevolution": driver_built,
        "java_used": False,
        "language": "C++",
        "source_repo": "/home/r/Documents/Dexmond Technologies/Krittr-cpp",
        "source_commit": "d3183e08",
        "plant": "pointmass-v1",
        "score_rule": "goto-v1",
        "caller_supplied_fitness": False,
        "host": "r-Latitude-5310",
        "compiler": "g++ (Ubuntu 13.3.0-6ubuntu2~24.04.1) 13.3.0",
        "pinned_compiler": "GCC 14.2.0-19",
        "pinned_compiler_installed": False,
        "ninja_installed": False,
        "configure": {
            "result": "succeeded",
            "generator": "Unix Makefiles",
            "build_directory": "/tmp/krittr-evo-evidence",
            "KRITTR_EVO": True,
            "CMAKE_BUILD_TYPE": "",
            "note": (
                "CMAKE_CXX_COMPILER_LAUNCHER was ccache, and ccache is not installed. "
                "Configure succeeded after that variable was unset. "
                "The preset generator is Ninja, which is not installed. "
                "This is not a gate build."
            ),
        },
        "flight_library": {
            "built": flight_sha is not None,
            "path": _FLIGHT,
            "sha256": flight_sha,
            "note": "Static flight library linked into evo_run. Not position-independent, and not a pinned-compiler artifact.",
        },
        "evo_run": {
            "built": evo_sha is not None,
            "path": _EVO_RUN,
            "sha256": evo_sha,
            "error": None,
            "note": (
                "Built with GCC 13.3.0 after the champion-save message in loop.hpp was given a std::string left operand. "
                "That change is on the error path. Usage with no arguments exited 2 on 2026-12-12 and printed that "
                "uncommitted changes cannot be a gate record. No pointmass generation was run. Not the Debian GCC 14.2.0 gate."
            ),
        },
        "coil_driver": {
            "built": driver_built,
            "path": driver,
            "sha256": driver_sha,
            "flight_pic_path": _FLIGHT_PIC,
            "flight_pic_sha256": pic_sha,
            "phenotype": "dna-fold-v1",
            "operators": [
                "make_seed_genome",
                "rank_population",
                "elite_count",
                "select_parents",
                "crossover",
                "mutate_child",
                "attempt_result",
            ],
            "selection_fitness": "-(tuning_error_hz + secondary_wire_length_m)",
            "physics": "TeslaForge",
            "through_basic_evo_run": False,
            "note": (
                "libcoil_evo.so calls those Krittr operators and asks Python to score the decoded coil with TeslaForge. "
                "The non-PIC flight archive cannot be linked into a shared object, so this library links a PIC rebuild "
                "of the same flight sources (CMAKE_POSITION_INDEPENDENT_CODE=ON) with the same compiler and Krittr flags plus -fPIC. "
                "It does not call BasicEvoRun. evo_run itself still records plant pointmass-v1 and score rule goto-v1."
            ),
        },
        "reason": (
            "evo_run scores genomes on pointmass-v1 with goto-v1 and has no caller-supplied coil fitness. "
            "The coil path is a separate driver: Krittr seed, crossover, and mutation, with TeslaForge tuning error "
            "and secondary wire length as the selection scalar. Status returns no fitness number. "
            "POST /api/krittr/evolve runs the driver."
        ),
        "optuna_search": "coil dimension search, not neuroevolution",
        "fitness": None,
    }
