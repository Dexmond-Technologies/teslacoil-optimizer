import os
import sys

sys.path.insert(
    0,
    os.path.abspath(os.path.join(os.path.dirname(__file__), "..")),
)
sys.path.insert(
    0,
    os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../core/TeslaForge")),
)

from app.evaluate import coupling_or_none, evaluate_coil
from app.models import EvaluationInput, EvaluationResult


def test_coupling_has_no_stand_in():
    assert coupling_or_none(0.0) is None
    assert coupling_or_none(-0.2) is None
    assert coupling_or_none(1.0) is None
    assert coupling_or_none(float("nan")) is None
    assert coupling_or_none(0.12) == 0.12


def test_result_has_no_fake_product_fields():
    fields = set(EvaluationResult.model_fields)
    assert "efficiency_estimate_pct" not in fields
    assert "city_power_delivery_kw" not in fields
    assert "estimated_spark_length_m" not in fields
    assert "estimated_spark_length_cm" not in fields


def test_evaluate_uses_geometry_and_labels_the_estimate():
    result = evaluate_coil(
        EvaluationInput(
            primary_coil={
                "turns": 6,
                "inner_diameter_mm": 160,
                "wire_diameter_mm": 6,
                "turn_spacing_mm": 5,
            },
            secondary_coil={
                "turns": 200,
                "diameter_mm": 80,
                "wire_diameter_mm": 0.25,
                "insulation_thickness_mm": 0.02,
                "turn_spacing_mm": 0,
            },
            top_load={"major_diameter_mm": 200, "minor_diameter_mm": 50},
            primary_capacitor={"capacitance_nf": 22, "voltage_rating_kv": 10},
            supply_voltage_v=12000,
        )
    )
    assert result.primary_inductance_uh > 0
    assert result.secondary_inductance_uh > 0
    assert result.secondary_self_capacitance_pf > 0
    assert result.top_load_capacitance_pf > 0
    assert result.secondary_dc_resistance_ohm > 0
    assert result.secondary_ac_resistance_ohm >= result.secondary_dc_resistance_ohm
    assert result.secondary_winding_height_mm == 200 * (0.25 + 0.04)
    assert result.coupling_k is None or 0 < result.coupling_k < 1
    assert "not measurements" in result.estimate_note
    assert result.safety_profile.level == "Red"
