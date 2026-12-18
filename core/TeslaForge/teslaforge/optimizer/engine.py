"""
Multi-objective optimization engine powered by Optuna and SciPy.
Combines global Bayesian/Genetic optimization (NSGA-II) with fine-grained local gradient tuning.
"""

import math

import numpy as np
import optuna
from optuna.trial import Trial
from scipy.optimize import minimize

from ..core.geometry import PrimaryCoil, SecondaryCoil, Topload, Wire
from ..core.physics import (
    calc_flat_spiral_inductance_wheeler,
    calc_helical_inductance_wheeler,
    calc_medhurst_capacitance,
    calc_resonant_frequency,
    calc_toroid_capacitance,
)

# Disable default Optuna logs for clean CLI output
optuna.logging.set_verbosity(optuna.logging.WARNING)


class TeslaForgeOptimizer:
    def __init__(
        self,
        target_power_w: float,
        primary_cap_f: float,
        target_fres_hz: float | None = None,
    ):
        """
        :param target_power_w: Stored for callers. This search does not use power, spark length, or loss.
        :param primary_cap_f: Primary capacitor size in farads.
        :param target_fres_hz: Optional secondary frequency target in hertz.
        """
        self.target_power_w = target_power_w
        self.primary_cap_f = primary_cap_f
        self.target_fres_hz = target_fres_hz

    def _generate_turn_coords(
        self,
        primary: PrimaryCoil,
        secondary: SecondaryCoil,
        pri_z_offset_m: float = 0.0,
    ):
        """
        Generates 2D coordinates (r, z) for every turn of the primary and secondary.
        Used for Neumann mutual inductance calculations.
        """
        # Secondary turns (helical: constant radius, linearly increasing height)
        sec_turns_int = math.ceil(secondary.turns)
        sec_r = np.full(sec_turns_int, secondary.radius_mm / 1000.0)
        sec_z = np.linspace(0.0, secondary.height_mm / 1000.0, sec_turns_int)

        # Primary turns (flat spiral: increasing radius, constant height offset)
        pri_turns_int = math.ceil(primary.turns)
        pri_r = np.linspace(
            primary.inner_radius_mm / 1000.0,
            primary.outer_radius_mm / 1000.0,
            pri_turns_int,
        )
        pri_z = np.full(pri_turns_int, pri_z_offset_m)

        return pri_r, pri_z, sec_r, sec_z

    def score_candidate(
        self,
        sec_radius_mm: float,
        sec_turns: int,
        sec_wire_dia: float,
        pri_clearance_mm: float,
        pri_turns: float,
        pri_spacing_mm: float,
        top_minor_mm: float,
        top_major_mm: float,
    ):
        """
        Frequency mismatch in hertz, then secondary wire length in metres.
        The same quantities the Optuna search minimizes.
        """
        pri_inner_radius_mm = sec_radius_mm + pri_clearance_mm
        pri_wire_dia = 6.0
        sec_wire = Wire(diameter_mm=sec_wire_dia, insulation_thickness_mm=0.02)
        secondary = SecondaryCoil(
            radius_mm=sec_radius_mm, turns=sec_turns, wire=sec_wire, turn_spacing_mm=0.0
        )

        pri_wire = Wire(diameter_mm=pri_wire_dia, insulation_thickness_mm=0.0)
        primary = PrimaryCoil(
            inner_radius_mm=pri_inner_radius_mm,
            turns=pri_turns,
            wire=pri_wire,
            turn_spacing_mm=pri_spacing_mm,
        )

        topload = Topload(
            major_diameter_mm=top_major_mm, minor_diameter_mm=top_minor_mm
        )

        # Physics calculations
        L_sec = calc_helical_inductance_wheeler(
            secondary.radius_mm / 1000.0, secondary.height_mm / 1000.0, secondary.turns
        )
        C_sec_self = calc_medhurst_capacitance(
            secondary.radius_mm / 1000.0, secondary.height_mm / 1000.0
        )
        C_top = calc_toroid_capacitance(
            topload.major_diameter_mm / 1000.0, topload.minor_diameter_mm / 1000.0
        )
        C_sec_total = C_sec_self + C_top

        F_sec = calc_resonant_frequency(L_sec, C_sec_total)

        L_pri = calc_flat_spiral_inductance_wheeler(
            primary.inner_radius_mm / 1000.0,
            primary.outer_radius_mm / 1000.0,
            primary.turns,
        )
        F_pri = calc_resonant_frequency(L_pri, self.primary_cap_f)

        # 1. Tuning penalty
        tuning_error = abs(F_pri - F_sec)

        # 2. Minimize secondary wire length (cost/resistance)
        wire_length = secondary.wire_length_m

        # 3. Penalty if resonant freq is too far from target (if set)
        freq_penalty = 0
        if self.target_fres_hz:
            freq_penalty = abs(F_sec - self.target_fres_hz)

        objective_1 = tuning_error + freq_penalty
        objective_2 = wire_length

        return objective_1, objective_2

    def objective(self, trial: Trial):
        sec_radius_mm = trial.suggest_float("sec_radius_mm", 50.0, 200.0)
        sec_turns = trial.suggest_int("sec_turns", 800, 2500)
        sec_wire_dia = trial.suggest_categorical("sec_wire_dia", [0.2, 0.3, 0.4, 0.5])
        pri_clearance_mm = trial.suggest_float("pri_clearance_mm", 20.0, 100.0)
        pri_turns = trial.suggest_float("pri_turns", 3.0, 15.0)
        pri_spacing_mm = trial.suggest_float("pri_spacing_mm", 2.0, 10.0)
        top_minor_mm = trial.suggest_float("top_minor_mm", 50.0, 150.0)
        top_major_mm = trial.suggest_float(
            "top_major_mm", top_minor_mm * 2 + 50.0, 1000.0
        )
        return self.score_candidate(
            sec_radius_mm,
            sec_turns,
            sec_wire_dia,
            pri_clearance_mm,
            pri_turns,
            pri_spacing_mm,
            top_minor_mm,
            top_major_mm,
        )

    def local_tune_primary_turns(self, best_params: dict) -> float:
        """
        Uses SciPy local minimization (Nelder-Mead) to hyper-tune primary turns
        to hit an exact frequency match (0.0 Hz tuning error).
        """

        sec_wire = Wire(
            diameter_mm=best_params["sec_wire_dia"], insulation_thickness_mm=0.02
        )
        secondary = SecondaryCoil(
            radius_mm=best_params["sec_radius_mm"],
            turns=best_params["sec_turns"],
            wire=sec_wire,
            turn_spacing_mm=0.0,
        )

        topload = Topload(
            major_diameter_mm=best_params["top_major_mm"],
            minor_diameter_mm=best_params["top_minor_mm"],
        )

        # Get target secondary frequency
        L_sec = calc_helical_inductance_wheeler(
            secondary.radius_mm / 1000.0, secondary.height_mm / 1000.0, secondary.turns
        )
        C_sec_self = calc_medhurst_capacitance(
            secondary.radius_mm / 1000.0, secondary.height_mm / 1000.0
        )
        C_top = calc_toroid_capacitance(
            topload.major_diameter_mm / 1000.0, topload.minor_diameter_mm / 1000.0
        )
        C_sec_total = C_sec_self + C_top
        F_sec = calc_resonant_frequency(L_sec, C_sec_total)

        # Local optimization function for primary turns
        def tune_fn(turns):
            t = turns[0]
            pri_wire = Wire(diameter_mm=6.0, insulation_thickness_mm=0.0)
            primary = PrimaryCoil(
                inner_radius_mm=best_params["sec_radius_mm"]
                + best_params["pri_clearance_mm"],
                turns=t,
                wire=pri_wire,
                turn_spacing_mm=best_params["pri_spacing_mm"],
            )
            L_pri = calc_flat_spiral_inductance_wheeler(
                primary.inner_radius_mm / 1000.0,
                primary.outer_radius_mm / 1000.0,
                primary.turns,
            )
            F_pri = calc_resonant_frequency(L_pri, self.primary_cap_f)
            return abs(F_pri - F_sec) / F_sec

        initial_guess = [best_params["pri_turns"]]
        bounds = [(1.0, 30.0)]
        res = minimize(tune_fn, initial_guess, method="SLSQP", bounds=bounds)
        return float(res.x[0])

    def optimize(self, n_trials=500, callbacks=None):
        # 1. Global Multi-Objective Optimization
        study = optuna.create_study(directions=["minimize", "minimize"])
        study.optimize(self.objective, n_trials=n_trials, callbacks=callbacks)
        return study

    def design_from_study(self, study) -> dict:
        """
        Pick the completed trial with the smallest frequency mismatch,
        then the shortest secondary wire, and retune primary turns to that secondary.
        Primary wire diameter is fixed at 6 mm inside the search.
        """
        complete = [
            trial for trial in study.trials if trial.values and len(trial.values) >= 2
        ]
        if not complete:
            raise RuntimeError("The search produced no completed trial.")

        best = min(complete, key=lambda trial: (trial.values[0], trial.values[1]))
        params = dict(best.params)
        tuned_turns = self.local_tune_primary_turns(params)
        params["pri_turns"] = tuned_turns

        sec_wire = Wire(
            diameter_mm=params["sec_wire_dia"], insulation_thickness_mm=0.02
        )
        secondary = SecondaryCoil(
            radius_mm=params["sec_radius_mm"],
            turns=int(params["sec_turns"]),
            wire=sec_wire,
            turn_spacing_mm=0.0,
        )
        topload = Topload(
            major_diameter_mm=params["top_major_mm"],
            minor_diameter_mm=params["top_minor_mm"],
        )
        primary = PrimaryCoil(
            inner_radius_mm=params["sec_radius_mm"] + params["pri_clearance_mm"],
            turns=tuned_turns,
            wire=Wire(diameter_mm=6.0, insulation_thickness_mm=0.0),
            turn_spacing_mm=params["pri_spacing_mm"],
        )

        l_sec = calc_helical_inductance_wheeler(
            secondary.radius_mm / 1000.0, secondary.height_mm / 1000.0, secondary.turns
        )
        c_sec = calc_medhurst_capacitance(
            secondary.radius_mm / 1000.0, secondary.height_mm / 1000.0
        ) + calc_toroid_capacitance(
            topload.major_diameter_mm / 1000.0, topload.minor_diameter_mm / 1000.0
        )
        l_pri = calc_flat_spiral_inductance_wheeler(
            primary.inner_radius_mm / 1000.0,
            primary.outer_radius_mm / 1000.0,
            primary.turns,
        )
        f_sec = calc_resonant_frequency(l_sec, c_sec)
        f_pri = calc_resonant_frequency(l_pri, self.primary_cap_f)

        return {
            "sec_diameter_mm": params["sec_radius_mm"] * 2.0,
            "sec_turns": int(params["sec_turns"]),
            "sec_wire_diameter_mm": float(params["sec_wire_dia"]),
            "sec_insulation_mm": 0.02,
            "sec_spacing_mm": 0.0,
            "pri_inner_diameter_mm": primary.inner_radius_mm * 2.0,
            "pri_turns": float(tuned_turns),
            "pri_spacing_mm": float(params["pri_spacing_mm"]),
            "pri_wire_diameter_mm": 6.0,
            "top_major_mm": float(params["top_major_mm"]),
            "top_minor_mm": float(params["top_minor_mm"]),
            "tuning_error_hz": abs(f_pri - f_sec),
            "secondary_wire_length_m": secondary.wire_length_m,
            "note": (
                "The search minimizes frequency mismatch and secondary wire length, "
                "then adjusts primary turns toward the secondary frequency. "
                "It does not model power, spark length, or loss. "
                "Primary wire diameter is fixed at 6 mm. "
                "Secondary insulation thickness is fixed at 0.02 mm and the secondary is close-wound."
            ),
        }
