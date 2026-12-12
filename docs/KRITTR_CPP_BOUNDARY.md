# Krittr C++ boundary

Measured 2026-12-12 on `r-Latitude-5310`. GCC 13.3.0. The pinned compiler in `cpp/README.md` is GCC 14.2.0 Debian package `14.2.0-19`. It is not installed. Ninja is not installed. This is not a gate build.

Source: `/home/r/Documents/Dexmond Technologies/Krittr-cpp`, commit `d3183e08`, branch `lab/cpp-port`. Java under that repo was not compiled and was not called. The nested `Krittr/` checkout inside teslacoil-optimizer was not used.

## evo_run

`cpp/evo/src/evo_run.cpp` still writes `plant` `pointmass-v1` and `score_rule` `goto-v1`. `evaluate.hpp` sets fitness from the pointmass plant. There is no caller-supplied fitness callback on that path.

The first build stopped at `loop.hpp` because a `const char*` from `save_limit_name` was added to a string literal. The champion-save error path now starts with `std::string(...)`. That edit does not change a numeric result. `evo_run` then linked.

| Item | Result |
|---|---|
| Build directory | `/tmp/krittr-evo-evidence` |
| `libkrittr_flight.a` | sha256 `8bdbe94f3675666c02831f971392ce0d985a5307c98b7287ace5f1d855744efe` |
| `evo_run` | `/tmp/krittr-evo-evidence/evo/evo_run`, sha256 `975697c11e0dedbab6974e4425c9d48d2bea29628fb84568a60ca66086457743` |
| Usage, no arguments | exit 2, and stderr says a tree with uncommitted changes cannot be a gate record |
| Pointmass generation | not run |

`CMAKE_CXX_COMPILER_LAUNCHER` was `ccache`, which is not installed. Configure succeeded after that variable was unset. The generator was Unix Makefiles. `KRITTR_EVO=ON`. `CMAKE_BUILD_TYPE` was empty.

## Coil driver

`native/coil_evo.cpp` does not include `loop.hpp` or `evaluate.hpp`. It calls `make_seed_genome`, `rank_population`, `elite_count`, `select_parents`, `crossover`, `mutate_child`, and `attempt_result`.

The non-PIC flight archive cannot be linked into a shared object (`R_X86_64_PC32` / recompile with `-fPIC`). `libcoil_evo.so` links `/tmp/krittr-flight-pic/libkrittr_flight.a`, sha256 `e58735fe5c136cc544671f8fd1938895eee3792ff372afe298d75a5a242b072d`. That archive is the same flight sources configured with `CMAKE_POSITION_INDEPENDENT_CODE=ON`, `KRITTR_EVO=OFF`, GCC 13.3.0, and the Krittr flags plus `-fPIC`.

Phenotype `dna-fold-v1` is TeslaCoil's fold of the genome bytes into the same coil bounds the Optuna search uses. It is not the frozen plant. Python scores those eight numbers with `TeslaForgeOptimizer.score_candidate`. The selection scalar is `-(tuning_error_hz + secondary_wire_length_m)`. `POST /api/krittr/evolve` then calls `local_tune_primary_turns` and labels that value as a SciPy adjustment, not a Krittr mutation.

`GET /api/krittr/status` hashes the binaries it finds and returns `fitness: null`. The evolve response carries the numbers from the run.

Optuna is unchanged. It searches coil dimensions. It is not neuroevolution.
