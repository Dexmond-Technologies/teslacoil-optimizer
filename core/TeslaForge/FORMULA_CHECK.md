# Formula check against published JavaTC output

Status: **PROTOTYPE**

This is a calculator-to-calculator comparison. It is not a measurement of a built coil.
TeslaForge stays a prototype until a built coil is measured.

Sources:

- Make: Volume 35, JavaTC 13.0 consolidated output, 2013-05-01. https://cdn.makezine.com/make/35/6pack_javaTC.txt
- Hackaday: Tom Meehan, Mini Tabletop SGTC, JavaTC 13.1. https://hackaday.io/project/182677/log/200962

The Make secondary resonant frequency is not compared. That JavaTC file includes a disc topload as well as a toroid.
The Hackaday primary is not compared. That JavaTC file uses a helical primary, and TeslaForge models a flat spiral.
Medhurst versus JavaTC Cdc on the Hackaday coil is about -71 percent. That pair is not established as the same quantity. Capacitance is not verified by this check.
AWG 32 bare diameter used for resistance is the ASTM B258 nominal, 0.2019 mm.

| Comparison | TeslaForge | JavaTC | Error | Same quantity? |
| --- | --- | --- | --- | --- |
| Make secondary Wheeler vs JavaTC Ldc | 9.66588 mH | 9.822 mH | -1.59% | closest pair |
| Make secondary Wheeler vs JavaTC Les | 9.66588 mH | 9.654 mH | +0.12% | different definition |
| Make primary Wheeler vs JavaTC Ldc | 25.9262 uH | 25.638 uH | +1.12% | flat spiral, lead L excluded |
| Make Neumann k vs JavaTC k | 0.0898726  | 0.09  | -0.14% | JavaTC also has a disc topload |
| Hackaday Wheeler vs JavaTC Ldc | 3.89462 mH | 3.912 mH | -0.44% | closest pair |
| Hackaday Wheeler vs JavaTC Les | 3.89462 mH | 3.88 mH | +0.38% | different definition |
| Hackaday Medhurst vs JavaTC Cdc | 2.42329 pF | 8.236 pF | -70.58% | not established as the same quantity |
| Hackaday Medhurst plus isolated toroid vs JavaTC Ces | 6.48387 pF | 5.091 pF | +27.36% | Ces is what JavaTC uses with Les for resonant frequency |
| Hackaday isolated toroid vs JavaTC topload C | 4.06058 pF | 3.764 pF | +7.88% | JavaTC topload is 9 in above the ground plane |
| Hackaday Fres vs JavaTC Fres | 1001.55 kHz | 1132.46 kHz | -11.56% | our C is Medhurst plus isolated toroid |
| Hackaday skin depth vs JavaTC | 0.0613004 mm | 0.069342 mm | -11.60% | copper model may differ |
| Hackaday Rdc from ASTM AWG 32 and published length | 39.6027 ohm | 40.3133 ohm | -1.76% | resistivity 1.68e-8 ohm-m |
