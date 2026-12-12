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
from app.engine_status import krittr_status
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


def test_krittr_status_is_the_measured_boundary():
    status = krittr_status()
    assert status["java_used"] is False
    assert status["coil_neuroevolution"] is True
    assert status["integration"] == "operators"
    assert status["caller_supplied_fitness"] is False
    assert status["plant"] == "pointmass-v1"
    assert status["score_rule"] == "goto-v1"
    assert status["evo_run"]["built"] is True
    assert status["evo_run"]["sha256"] == "975697c11e0dedbab6974e4425c9d48d2bea29628fb84568a60ca66086457743"
    assert status["evo_run"]["error"] is None
    assert status["flight_library"]["built"] is True
    assert status["flight_library"]["sha256"] == "8bdbe94f3675666c02831f971392ce0d985a5307c98b7287ace5f1d855744efe"
    assert status["coil_driver"]["built"] is True
    assert status["coil_driver"]["through_basic_evo_run"] is False
    assert status["coil_driver"]["flight_pic_sha256"] == "e58735fe5c136cc544671f8fd1938895eee3792ff372afe298d75a5a242b072d"
    assert status["fitness"] is None
    assert status["pinned_compiler_installed"] is False
