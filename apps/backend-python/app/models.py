from typing import List, Optional

from pydantic import BaseModel, Field


class PrimaryInput(BaseModel):
    turns: float = Field(..., gt=0, le=50)
    inner_diameter_mm: float = Field(..., gt=0, le=2000)
    wire_diameter_mm: float = Field(..., gt=0, le=30)
    turn_spacing_mm: float = Field(..., ge=0, le=50)


class SecondaryInput(BaseModel):
    turns: int = Field(..., gt=0, le=20000)
    diameter_mm: float = Field(..., gt=0, le=2000)
    wire_diameter_mm: float = Field(..., gt=0, le=5)
    insulation_thickness_mm: float = Field(0.0, ge=0, le=1)
    turn_spacing_mm: float = Field(0.0, ge=0, le=5)


class ToroidInput(BaseModel):
    major_diameter_mm: float = Field(..., gt=0, le=3000)
    minor_diameter_mm: float = Field(..., gt=0, le=1500)


class CapacitorInput(BaseModel):
    capacitance_nf: float = Field(..., gt=0, le=100000)
    voltage_rating_kv: float = Field(..., gt=0, le=200)


class EvaluationInput(BaseModel):
    primary_coil: PrimaryInput
    secondary_coil: SecondaryInput
    top_load: ToroidInput
    primary_capacitor: CapacitorInput
    supply_voltage_v: float = Field(
        ...,
        gt=0,
        le=100000,
        description="Used only for the capacitor voltage-rating check. It does not enter L, C, f, k, or R.",
    )


class SafetyFlags(BaseModel):
    level: str
    warnings: List[str]


class EvaluationResult(BaseModel):
    primary_inductance_uh: float
    secondary_inductance_uh: float
    secondary_self_capacitance_pf: float
    top_load_capacitance_pf: float
    secondary_capacitance_pf: float
    primary_resonant_frequency_khz: float
    secondary_resonant_frequency_khz: float
    tuning_delta_khz: float
    coupling_k: Optional[float] = None
    secondary_dc_resistance_ohm: float
    secondary_ac_resistance_ohm: float
    secondary_winding_height_mm: float
    secondary_wire_length_m: float
    primary_outer_diameter_mm: float
    estimate_note: str
    safety_profile: SafetyFlags
