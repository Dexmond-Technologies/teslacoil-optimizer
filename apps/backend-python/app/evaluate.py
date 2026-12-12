"""Evaluate one coil with TeslaForge. No stand-in numbers."""

import math

import numpy as np
from teslaforge.core.geometry import PrimaryCoil, SecondaryCoil, Topload, Wire
from teslaforge.core.physics import (
    calc_coupling_coefficient,
    calc_flat_spiral_inductance_wheeler,
    calc_helical_inductance_wheeler,
    calc_medhurst_capacitance,
    calc_mutual_inductance_neumann,
    calc_resonant_frequency,
    calc_toroid_capacitance,
)

from app.models import EvaluationInput, EvaluationResult, SafetyFlags

ESTIMATE_NOTE = (
    "Closed-form estimate for a copper winding at 20 C. "
    "Inductance is Wheeler, secondary self-capacitance is Medhurst, "
    "topload capacitance is an isolated torus, coupling is a Neumann sum "
    "with the flat primary in the plane of the secondary low end, "
    "and secondary resistance includes skin effect and a one-layer proximity term. "
    "These figures are not measurements of a built coil."
)


def coupling_or_none(k: float) -> float | None:
    """Return k only when the Neumann result is a physical coupling. Never substitute a stand-in."""
    if not math.isfinite(k) or k <= 0.0 or k >= 1.0:
        return None
    return float(k)


def evaluate_coil(data: EvaluationInput) -> EvaluationResult:
    secondary = SecondaryCoil(
        radius_mm=data.secondary_coil.diameter_mm / 2.0,
        turns=data.secondary_coil.turns,
        wire=Wire(
            diameter_mm=data.secondary_coil.wire_diameter_mm,
            insulation_thickness_mm=data.secondary_coil.insulation_thickness_mm,
        ),
        turn_spacing_mm=data.secondary_coil.turn_spacing_mm,
    )
    primary = PrimaryCoil(
        inner_radius_mm=data.primary_coil.inner_diameter_mm / 2.0,
        turns=data.primary_coil.turns,
        wire=Wire(
            diameter_mm=data.primary_coil.wire_diameter_mm,
            insulation_thickness_mm=0.0,
        ),
        turn_spacing_mm=data.primary_coil.turn_spacing_mm,
    )
    topload = Topload(
        major_diameter_mm=data.top_load.major_diameter_mm,
        minor_diameter_mm=data.top_load.minor_diameter_mm,
    )

    l_s_h = calc_helical_inductance_wheeler(
        secondary.radius_mm / 1000.0,
        secondary.height_mm / 1000.0,
        secondary.turns,
    )
    l_p_h = calc_flat_spiral_inductance_wheeler(
        primary.inner_radius_mm / 1000.0,
        primary.outer_radius_mm / 1000.0,
        primary.turns,
    )
    c_self_f = calc_medhurst_capacitance(
        secondary.radius_mm / 1000.0, secondary.height_mm / 1000.0
    )
    c_top_f = calc_toroid_capacitance(
        topload.major_diameter_mm / 1000.0, topload.minor_diameter_mm / 1000.0
    )
    c_s_f = c_self_f + c_top_f
    c_p_f = data.primary_capacitor.capacitance_nf * 1e-9
    f_s_hz = calc_resonant_frequency(l_s_h, c_s_f)
    f_p_hz = calc_resonant_frequency(l_p_h, c_p_f)

    warnings: list[str] = []
    level = "Green"
    coupling: float | None = None
    try:
        n_pri = max(1, int(math.ceil(primary.turns)))
        n_sec = max(1, int(secondary.turns))
        r_pri = np.linspace(
            primary.inner_radius_mm / 1000.0,
            primary.outer_radius_mm / 1000.0,
            n_pri,
        )
        z_pri = np.zeros(n_pri)
        r_sec = np.full(n_sec, secondary.radius_mm / 1000.0)
        z_sec = np.linspace(0.0, secondary.height_mm / 1000.0, n_sec)
        mutual_h = calc_mutual_inductance_neumann(r_pri, z_pri, r_sec, z_sec)
        coupling = coupling_or_none(calc_coupling_coefficient(mutual_h, l_p_h, l_s_h))
    except Exception:
        coupling = None
    if coupling is None:
        level = "Yellow"
        warnings.append("Coupling was not computed. No stand-in value was used.")

    sec_outer_mm = secondary.radius_mm + secondary.wire.outer_diameter_mm
    if primary.inner_radius_mm <= sec_outer_mm:
        level = "Yellow"
        warnings.append(
            "Primary inner diameter is not larger than the secondary outer diameter, so this flat primary intersects the secondary."
        )

    higher_hz = max(f_p_hz, f_s_hz, 1.0)
    if abs(f_p_hz - f_s_hz) / higher_hz > 0.05:
        if level != "Red":
            level = "Yellow"
        warnings.append(
            "Primary and secondary resonant frequencies differ by more than 5 percent."
        )

    sine_peak_v = data.supply_voltage_v * math.sqrt(2.0)
    rating_v = data.primary_capacitor.voltage_rating_kv * 1000.0
    if rating_v < sine_peak_v:
        level = "Red"
        warnings.append(
            "Capacitor voltage rating is below the sine-wave peak of the supply "
            f"({sine_peak_v / 1000.0:.2f} kV). This check is not a DRSSTC model."
        )

    r_dc = secondary.dc_resistance_ohms
    r_ac = secondary.ac_resistance_ohms(f_s_hz) if f_s_hz > 0 else r_dc

    return EvaluationResult(
        primary_inductance_uh=l_p_h * 1e6,
        secondary_inductance_uh=l_s_h * 1e6,
        secondary_self_capacitance_pf=c_self_f * 1e12,
        top_load_capacitance_pf=c_top_f * 1e12,
        secondary_capacitance_pf=c_s_f * 1e12,
        primary_resonant_frequency_khz=f_p_hz / 1000.0,
        secondary_resonant_frequency_khz=f_s_hz / 1000.0,
        tuning_delta_khz=abs(f_p_hz - f_s_hz) / 1000.0,
        coupling_k=coupling,
        secondary_dc_resistance_ohm=r_dc,
        secondary_ac_resistance_ohm=r_ac,
        secondary_winding_height_mm=secondary.height_mm,
        secondary_wire_length_m=secondary.wire_length_m,
        primary_outer_diameter_mm=primary.outer_radius_mm * 2.0,
        estimate_note=ESTIMATE_NOTE,
        safety_profile=SafetyFlags(level=level, warnings=warnings),
    )
