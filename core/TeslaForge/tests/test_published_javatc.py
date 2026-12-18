"""Compare TeslaForge with two published JavaTC outputs.

The numbers under "published" are copied from those files. The numbers under
"teslaforge" are computed here. A large percent error is a recorded disagreement,
not a failed formula to be forced into agreement.

Sources:
- Make: Volume 35 JavaTC 13.0, 2013-05-01
  https://cdn.makezine.com/make/35/6pack_javaTC.txt
- Hackaday: Tom Meehan, Mini Tabletop SGTC, JavaTC 13.1
  https://hackaday.io/project/182677/log/200962
"""

import math
from pathlib import Path

import numpy as np
from teslaforge.core.physics import (
    calc_coupling_coefficient,
    calc_flat_spiral_inductance_wheeler,
    calc_helical_inductance_wheeler,
    calc_medhurst_capacitance,
    calc_mutual_inductance_neumann,
    calc_resonant_frequency,
    calc_skin_depth,
    calc_toroid_capacitance,
)

INCH = 0.0254
FOOT = 0.3048
REPORT = Path(__file__).resolve().parents[1] / "FORMULA_CHECK.md"

# ASTM B258 nominal bare diameter, inches: 0.005 * 92 ** ((36 - n) / 39)
AWG32_M = 0.005 * (92 ** ((36 - 32) / 39.0)) * INCH
RHO_CU = 1.68e-8


def _pct(ours: float, published: float) -> float:
    return (ours - published) / published * 100.0


def _r_dc(length_m: float, diameter_m: float) -> float:
    area = math.pi * (diameter_m / 2.0) ** 2
    return RHO_CU * length_m / area


def _row(name: str, ours: float, published: float, unit: str, same_model: str) -> str:
    return (
        f"| {name} | {ours:.6g} {unit} | {published:.6g} {unit} | "
        f"{_pct(ours, published):+.2f}% | {same_model} |"
    )


def test_published_javatc_comparison_is_recorded():
    # Make secondary: radius 0.9375 in, winding 12.25 in, 1200 turns. Ldc 9.822 mH.
    make_l_h = calc_helical_inductance_wheeler(0.9375 * INCH, 12.25 * INCH, 1200)
    # Make primary is a flat spiral: inner radius 2 in, outer 6.062 in, 11.0791 turns.
    # JavaTC lists Ldc 25.638 uH and a separate 1 uH lead inductance.
    make_lp_h = calc_flat_spiral_inductance_wheeler(2 * INCH, 6.062 * INCH, 11.0791)

    # Hackaday mini SGTC. Primary in that file is a helix, so it is not compared.
    hack_l_h = calc_helical_inductance_wheeler(0.83 * INCH, 5 * INCH, 570)
    hack_c_self = calc_medhurst_capacitance(0.83 * INCH, 5 * INCH)
    hack_c_top = calc_toroid_capacitance(4 * INCH, 1 * INCH)
    hack_f_hz = calc_resonant_frequency(hack_l_h, hack_c_self + hack_c_top)
    hack_skin_m = calc_skin_depth(1132.46e3)
    hack_r_dc = _r_dc(247.7 * FOOT, AWG32_M)

    n_pri = 11
    r_pri = np.linspace(2 * INCH, 6.062 * INCH, n_pri)
    z_pri = np.zeros(n_pri)
    r_sec = np.full(1200, 0.9375 * INCH)
    z_sec = np.linspace(0.0, 12.25 * INCH, 1200)
    make_m = calc_mutual_inductance_neumann(r_pri, z_pri, r_sec, z_sec)
    make_k = calc_coupling_coefficient(make_m, make_lp_h, make_l_h)

    rows = [
        _row(
            "Make secondary Wheeler vs JavaTC Ldc",
            make_l_h * 1e3,
            9.822,
            "mH",
            "closest pair",
        ),
        _row(
            "Make secondary Wheeler vs JavaTC Les",
            make_l_h * 1e3,
            9.654,
            "mH",
            "different definition",
        ),
        _row(
            "Make primary Wheeler vs JavaTC Ldc",
            make_lp_h * 1e6,
            25.638,
            "uH",
            "flat spiral, lead L excluded",
        ),
        _row(
            "Make Neumann k vs JavaTC k",
            make_k,
            0.09,
            "",
            "JavaTC also has a disc topload",
        ),
        _row(
            "Hackaday Wheeler vs JavaTC Ldc",
            hack_l_h * 1e3,
            3.912,
            "mH",
            "closest pair",
        ),
        _row(
            "Hackaday Wheeler vs JavaTC Les",
            hack_l_h * 1e3,
            3.88,
            "mH",
            "different definition",
        ),
        _row(
            "Hackaday Medhurst vs JavaTC Cdc",
            hack_c_self * 1e12,
            8.236,
            "pF",
            "not established as the same quantity",
        ),
        _row(
            "Hackaday Medhurst plus isolated toroid vs JavaTC Ces",
            (hack_c_self + hack_c_top) * 1e12,
            5.091,
            "pF",
            "Ces is what JavaTC uses with Les for resonant frequency",
        ),
        _row(
            "Hackaday isolated toroid vs JavaTC topload C",
            hack_c_top * 1e12,
            3.764,
            "pF",
            "JavaTC topload is 9 in above the ground plane",
        ),
        _row(
            "Hackaday Fres vs JavaTC Fres",
            hack_f_hz / 1000.0,
            1132.46,
            "kHz",
            "our C is Medhurst plus isolated toroid",
        ),
        _row(
            "Hackaday skin depth vs JavaTC",
            hack_skin_m * 1e3,
            2.73 * 0.0254,
            "mm",
            "copper model may differ",
        ),
        _row(
            "Hackaday Rdc from ASTM AWG 32 and published length",
            hack_r_dc,
            40.3133,
            "ohm",
            "resistivity 1.68e-8 ohm-m",
        ),
    ]

    lines = [
        "# Formula check against published JavaTC output",
        "",
        "Status: **PROTOTYPE**",
        "",
        "This is a calculator-to-calculator comparison. It is not a measurement of a built coil.",
        "TeslaForge stays a prototype until a built coil is measured.",
        "",
        "Sources:",
        "",
        "- Make: Volume 35, JavaTC 13.0 consolidated output, 2013-05-01. https://cdn.makezine.com/make/35/6pack_javaTC.txt",
        "- Hackaday: Tom Meehan, Mini Tabletop SGTC, JavaTC 13.1. https://hackaday.io/project/182677/log/200962",
        "",
        "The Make secondary resonant frequency is not compared. That JavaTC file includes a disc topload as well as a toroid.",
        "The Hackaday primary is not compared. That JavaTC file uses a helical primary, and TeslaForge models a flat spiral.",
        "Medhurst versus JavaTC Cdc on the Hackaday coil is about -71 percent. That pair is not established as the same quantity. Capacitance is not verified by this check.",
        (
            "AWG 32 bare diameter used for resistance is the ASTM B258 nominal, "
            f"{AWG32_M * 1e3:.4f} mm."
        ),
        "",
        "| Comparison | TeslaForge | JavaTC | Error | Same quantity? |",
        "| --- | --- | --- | --- | --- |",
        *rows,
        "",
    ]
    REPORT.write_text("\n".join(lines), encoding="utf-8")
    text = REPORT.read_text(encoding="utf-8")
    assert "PROTOTYPE" in text
    assert "https://cdn.makezine.com/make/35/6pack_javaTC.txt" in text
    assert "https://hackaday.io/project/182677/log/200962" in text

    make_ldc_pct = abs(_pct(make_l_h * 1e3, 9.822))
    hack_ldc_pct = abs(_pct(hack_l_h * 1e3, 3.912))
    # Measured Wheeler-vs-Ldc errors on 2026-12-12 were -1.59% (Make) and -0.44% (Hackaday).
    # The 5% tripwire fails a later edit that moves those two. It is not an accuracy claim.
    assert make_ldc_pct < 5.0
    assert hack_ldc_pct < 5.0
    assert math.isfinite(make_k) and 0.0 < make_k < 1.0
