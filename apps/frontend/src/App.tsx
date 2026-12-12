import { useState, useEffect, useRef } from 'react';
import { Zap, AlertTriangle, Crosshair, ChevronRight, RefreshCw, Activity } from 'lucide-react';
import CoilViewer3D from './components/CoilViewer3D';
import { Chart as ChartJS, CategoryScale, LinearScale, LogarithmicScale, PointElement, LineElement, Title, Tooltip, Legend } from 'chart.js';
import { Line } from 'react-chartjs-2';

ChartJS.register(CategoryScale, LinearScale, LogarithmicScale, PointElement, LineElement, Title, Tooltip, Legend);

interface EvaluationResult {
  primary_inductance_uh: number;
  secondary_inductance_uh: number;
  secondary_self_capacitance_pf: number;
  top_load_capacitance_pf: number;
  secondary_capacitance_pf: number;
  primary_resonant_frequency_khz: number;
  secondary_resonant_frequency_khz: number;
  tuning_delta_khz: number;
  coupling_k: number | null;
  secondary_dc_resistance_ohm: number;
  secondary_ac_resistance_ohm: number;
  secondary_winding_height_mm: number;
  secondary_wire_length_m: number;
  primary_outer_diameter_mm: number;
  estimate_note: string;
  safety_profile: { level: string; warnings: string[] };
}

interface CoilDesign {
  sec_diameter_mm: number;
  sec_turns: number;
  sec_wire_diameter_mm: number;
  sec_insulation_mm: number;
  sec_spacing_mm: number;
  pri_inner_diameter_mm: number;
  pri_turns: number;
  pri_spacing_mm: number;
  pri_wire_diameter_mm: number;
  top_major_mm: number;
  top_minor_mm: number;
  tuning_error_hz: number;
  secondary_wire_length_m: number;
  n_trials: number;
  note: string;
}

type Params = {
  priTurns: number;
  priInnerDiameterMm: number;
  priWireDiameterMm: number;
  priSpacingMm: number;
  secTurns: number;
  secDiameterMm: number;
  secWireDiameterMm: number;
  secInsulationMm: number;
  secSpacingMm: number;
  topMajorMm: number;
  topMinorMm: number;
  capacitanceNf: number;
  capVoltageKv: number;
  supplyVoltageKv: number;
};

const INITIAL: Params = {
  priTurns: 6,
  priInnerDiameterMm: 160,
  priWireDiameterMm: 6,
  priSpacingMm: 5,
  secTurns: 1000,
  secDiameterMm: 80,
  secWireDiameterMm: 0.25,
  secInsulationMm: 0.02,
  secSpacingMm: 0,
  topMajorMm: 250,
  topMinorMm: 60,
  capacitanceNf: 22,
  capVoltageKv: 20,
  supplyVoltageKv: 12,
};

function App() {
  const [params, setParams] = useState<Params>(INITIAL);
  const [activeParam, setActiveParam] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [results, setResults] = useState<EvaluationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<{ trial: number; tuning_error_khz: number }[]>([]);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [design, setDesign] = useState<CoilDesign | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000';
  const WS_BASE = API_BASE.replace(/^http/, 'ws');

  const secHeightMm =
    params.secTurns * (params.secWireDiameterMm + 2 * params.secInsulationMm + params.secSpacingMm);
  const priOuterRadiusMm =
    params.priInnerDiameterMm / 2 +
    params.priTurns * (params.priWireDiameterMm + params.priSpacingMm);

  const runLiveOptimization = () => {
    if (isOptimizing) return;
    setIsOptimizing(true);
    setTelemetry([]);
    setDesign(null);

    const ws = new WebSocket(`${WS_BASE}/api/ws/optimize`);
    wsRef.current = ws;
    let finished = false;
    ws.onopen = () => {
      ws.send(JSON.stringify({ capacitance_nf: params.capacitanceNf }));
    };
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.status === 'error') {
        finished = true;
        setError(data.message || 'Search failed');
        setIsOptimizing(false);
        ws.close();
        return;
      }
      if (data.status === 'complete' && data.design) {
        finished = true;
        const next = data.design as CoilDesign;
        setDesign(next);
        setParams((prev) => ({
          ...prev,
          secDiameterMm: next.sec_diameter_mm,
          secTurns: next.sec_turns,
          secWireDiameterMm: next.sec_wire_diameter_mm,
          secInsulationMm: next.sec_insulation_mm,
          secSpacingMm: next.sec_spacing_mm,
          priInnerDiameterMm: next.pri_inner_diameter_mm,
          priTurns: next.pri_turns,
          priSpacingMm: next.pri_spacing_mm,
          priWireDiameterMm: next.pri_wire_diameter_mm,
          topMajorMm: next.top_major_mm,
          topMinorMm: next.top_minor_mm,
        }));
        setIsOptimizing(false);
        ws.close();
      } else if (data.trial !== undefined) {
        setTelemetry((prev) => [...prev, { trial: data.trial, tuning_error_khz: data.tuning_error_khz }]);
      }
    };
    ws.onerror = () => {
      if (!finished) setError('The search connection failed before a coil was returned.');
      setIsOptimizing(false);
    };
    ws.onclose = () => {
      if (!finished) setError('The search connection closed before a coil was returned.');
      setIsOptimizing(false);
    };
  };

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const fetchEvaluation = async () => {
      setLoading(true);
      try {
        const response = await fetch(`${API_BASE}/api/evaluate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            primary_coil: {
              turns: params.priTurns,
              inner_diameter_mm: params.priInnerDiameterMm,
              wire_diameter_mm: params.priWireDiameterMm,
              turn_spacing_mm: params.priSpacingMm,
            },
            secondary_coil: {
              turns: Math.round(params.secTurns),
              diameter_mm: params.secDiameterMm,
              wire_diameter_mm: params.secWireDiameterMm,
              insulation_thickness_mm: params.secInsulationMm,
              turn_spacing_mm: params.secSpacingMm,
            },
            top_load: {
              major_diameter_mm: params.topMajorMm,
              minor_diameter_mm: params.topMinorMm,
            },
            primary_capacitor: {
              capacitance_nf: params.capacitanceNf,
              voltage_rating_kv: params.capVoltageKv,
            },
            supply_voltage_v: params.supplyVoltageKv * 1000,
          }),
        });
        if (!response.ok) throw new Error('Physics engine returned an error');
        const data = await response.json();
        setResults(data);
        setError(null);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Physics engine offline');
      } finally {
        setLoading(false);
      }
    };
    const delayDebounce = setTimeout(fetchEvaluation, 250);
    return () => clearTimeout(delayDebounce);
  }, [params, API_BASE]);

  const handleSlider = (key: keyof Params, val: number) => {
    setParams((prev) => ({ ...prev, [key]: val }));
    setActiveParam(key);
    setTimeout(() => setActiveParam(null), 200);
  };

  const getReadoutClass = (key: string) =>
    `font-tech text-right transition-colors duration-150 ${activeParam === key ? 'text-neon-cyan shadow-neon-blue drop-shadow-md' : 'text-metallic-silver'}`;

  const getSafetyLevelColor = (level?: string) => {
    switch (level?.toLowerCase()) {
      case 'green':
        return 'text-emerald-400 drop-shadow-[0_0_5px_#10b981]';
      case 'yellow':
        return 'text-neon-amber drop-shadow-[0_0_5px_#FF8C00]';
      case 'red':
        return 'text-neon-red drop-shadow-[0_0_5px_#FF003C]';
      default:
        return 'text-metallic-silver';
    }
  };

  const sliders: { label: string; key: keyof Params; min: number; max: number; step: number; unit: string; digits: number }[] = [
    { label: 'Primary turns', key: 'priTurns', min: 1, max: 20, step: 0.1, unit: '', digits: 1 },
    { label: 'Primary inner diameter', key: 'priInnerDiameterMm', min: 40, max: 600, step: 1, unit: ' mm', digits: 0 },
    { label: 'Primary wire diameter', key: 'priWireDiameterMm', min: 1, max: 15, step: 0.1, unit: ' mm', digits: 1 },
    { label: 'Primary turn spacing', key: 'priSpacingMm', min: 0, max: 20, step: 0.5, unit: ' mm', digits: 1 },
    { label: 'Secondary turns', key: 'secTurns', min: 50, max: 2500, step: 1, unit: '', digits: 0 },
    { label: 'Secondary diameter', key: 'secDiameterMm', min: 20, max: 400, step: 1, unit: ' mm', digits: 0 },
    { label: 'Secondary wire diameter', key: 'secWireDiameterMm', min: 0.1, max: 1.5, step: 0.01, unit: ' mm', digits: 2 },
    { label: 'Secondary insulation', key: 'secInsulationMm', min: 0, max: 0.2, step: 0.01, unit: ' mm', digits: 2 },
    { label: 'Secondary turn spacing', key: 'secSpacingMm', min: 0, max: 1, step: 0.01, unit: ' mm', digits: 2 },
    { label: 'Topload major diameter', key: 'topMajorMm', min: 40, max: 800, step: 1, unit: ' mm', digits: 0 },
    { label: 'Topload minor diameter', key: 'topMinorMm', min: 10, max: 200, step: 1, unit: ' mm', digits: 0 },
    { label: 'Primary capacitance', key: 'capacitanceNf', min: 1, max: 200, step: 0.5, unit: ' nF', digits: 1 },
    { label: 'Capacitor rating', key: 'capVoltageKv', min: 1, max: 50, step: 0.5, unit: ' kV', digits: 1 },
    { label: 'Supply voltage', key: 'supplyVoltageKv', min: 1, max: 30, step: 0.5, unit: ' kV', digits: 1 },
  ];

  const figure = (label: string, value: string) => (
    <div className="bg-[rgba(0,0,0,0.4)] p-3 border border-metallic-steel/20 rounded-sm">
      <p className="text-[10px] text-metallic-steel mb-1 uppercase">{label}</p>
      <p className="text-lg text-white">{value}</p>
    </div>
  );

  return (
    <div className="min-h-screen scanlines relative p-6 flex flex-col items-center">
      <div className="scanline-anim"></div>
      <header className={`w-full max-w-[1400px] mb-4 flex justify-between items-center opacity-0 ${mounted ? 'animate-fade-in' : ''}`}>
        <div className="flex items-center gap-4">
          <Crosshair className="text-neon-blue w-8 h-8 animate-spin-slow" />
          <div>
            <h1 className="font-orbitron text-2xl tracking-widest text-white uppercase shadow-neon-blue">
              Tesla Coil Optimizer <span className="text-neon-blue">// PROTOTYPE</span>
            </h1>
            <p className="text-xs text-metallic-steel tracking-widest uppercase mt-1">Closed-form estimate. Not a measured coil.</p>
          </div>
        </div>
        <div className="text-right flex items-center gap-4">
          {loading && <RefreshCw className="text-neon-cyan w-4 h-4 animate-spin" />}
          <p className="text-xs text-metallic-silver">
            SYS.STATE: <span className={error ? 'text-neon-red' : 'text-neon-cyan'}>{error ? 'OFFLINE' : 'ONLINE'}</span>
          </p>
        </div>
      </header>

      <main className="w-full max-w-[1400px] grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className={`lg:col-span-3 glass-panel p-6 flex flex-col max-h-[85vh] overflow-y-auto opacity-0 ${mounted ? 'animate-fade-in' : ''}`}>
          <h2 className="text-neon-blue font-orbitron tracking-widest text-sm mb-6 border-b border-[rgba(0,191,255,0.3)] pb-2 flex items-center gap-2">
            <ChevronRight className="w-4 h-4" /> [ COIL GEOMETRY ]
          </h2>
          <div className="flex flex-col gap-6">
            {sliders.map((slider) => (
              <div key={slider.key} className="relative group">
                <div className="flex justify-between mb-2">
                  <span className="text-xs text-metallic-steel uppercase tracking-wider group-hover:text-white transition-colors">{slider.label}</span>
                  <span className={getReadoutClass(slider.key)}>
                    {params[slider.key].toFixed(slider.digits)}
                    {slider.unit}
                  </span>
                </div>
                <input
                  type="range"
                  min={slider.min}
                  max={slider.max}
                  step={slider.step}
                  value={params[slider.key]}
                  onChange={(event) => handleSlider(slider.key, parseFloat(event.target.value))}
                />
              </div>
            ))}
          </div>
          <p className="text-[10px] text-metallic-steel mt-4 uppercase tracking-wider">
            Winding height from wire: {secHeightMm.toFixed(1)} mm
          </p>
        </section>

        <section className={`lg:col-span-6 flex flex-col gap-6 opacity-0 ${mounted ? 'animate-fade-in' : ''}`}>
          <div className="glass-panel h-64 flex flex-col items-center justify-center relative p-4">
            <h3 className="absolute top-4 left-4 text-xs font-orbitron text-metallic-steel tracking-widest">SECONDARY RESONANCE</h3>
            <div className="relative w-64 h-32 overflow-hidden mt-8">
              <div className="w-64 h-64 border-b-0 border-4 border-dashed border-metallic-steel rounded-full relative flex items-center justify-center">
                <div className="absolute top-0 left-0 w-full h-full border-4 border-neon-blue rounded-full border-b-transparent border-l-transparent transform rotate-45 opacity-50 shadow-neon-blue mix-blend-screen"></div>
                <div
                  className="absolute w-1 h-32 bg-neon-cyan shadow-neon-blue origin-bottom transition-transform duration-500 ease-out"
                  style={{
                    transform: `rotate(${results ? (results.secondary_resonant_frequency_khz - 250) * 0.3 : 0}deg)`,
                    bottom: '50%',
                  }}
                ></div>
              </div>
            </div>
            <div className="mt-4 text-3xl font-tech text-white drop-shadow-[0_0_8px_#00BFFF]">
              {results ? results.secondary_resonant_frequency_khz.toFixed(2) : '0.00'} <span className="text-sm text-neon-blue">kHz estimate</span>
            </div>
          </div>

          <div className="glass-panel h-80 p-0 relative overflow-hidden">
            <CoilViewer3D
              priTurns={params.priTurns}
              secTurns={params.secTurns}
              secRadiusMm={params.secDiameterMm / 2}
              secHeightMm={secHeightMm}
              priInnerRadiusMm={params.priInnerDiameterMm / 2}
              priOuterRadiusMm={priOuterRadiusMm}
              topMajorMm={params.topMajorMm}
              topMinorMm={params.topMinorMm}
            />
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="glass-panel p-3 text-center">
              <p className="text-[10px] text-metallic-steel mb-1">TUNING DELTA</p>
              <p className="text-sm text-neon-cyan">{results ? `${results.tuning_delta_khz.toFixed(2)} kHz` : '—'}</p>
            </div>
            <div className="glass-panel p-3 text-center">
              <p className="text-[10px] text-metallic-steel mb-1">COUPLING k</p>
              <p className="text-sm text-white">{results?.coupling_k == null ? 'not computed' : results.coupling_k.toFixed(3)}</p>
            </div>
            <div className="glass-panel p-3 text-center">
              <p className="text-[10px] text-metallic-steel mb-1">CHECKS</p>
              <p className={`text-sm uppercase ${getSafetyLevelColor(results?.safety_profile.level)}`}>
                {results ? results.safety_profile.level : 'UNKNOWN'}
              </p>
            </div>
          </div>
        </section>

        <section className={`lg:col-span-3 flex flex-col gap-6 opacity-0 ${mounted ? 'animate-fade-in' : ''}`}>
          <div className="glass-panel p-6 max-h-[55vh] overflow-y-auto">
            <h2 className="text-neon-blue font-orbitron tracking-widest text-sm mb-6 border-b border-[rgba(0,191,255,0.3)] pb-2 flex items-center gap-2">
              <ChevronRight className="w-4 h-4" /> [ ESTIMATES ]
            </h2>
            <div className="space-y-3">
              {figure('Primary inductance', results ? `${results.primary_inductance_uh.toFixed(2)} µH` : '—')}
              {figure('Secondary inductance', results ? `${results.secondary_inductance_uh.toFixed(2)} µH` : '—')}
              {figure('Secondary capacitance', results ? `${results.secondary_capacitance_pf.toFixed(2)} pF` : '—')}
              {figure('Self / topload capacitance', results ? `${results.secondary_self_capacitance_pf.toFixed(2)} / ${results.top_load_capacitance_pf.toFixed(2)} pF` : '—')}
              {figure('Primary frequency', results ? `${results.primary_resonant_frequency_khz.toFixed(2)} kHz` : '—')}
              {figure('Secondary Rdc', results ? `${results.secondary_dc_resistance_ohm.toFixed(2)} Ω` : '—')}
              {figure('Secondary Rac at Fres', results ? `${results.secondary_ac_resistance_ohm.toFixed(2)} Ω` : '—')}
              {figure('Primary outer diameter', results ? `${results.primary_outer_diameter_mm.toFixed(1)} mm` : '—')}
            </div>
            <p className="text-[10px] text-metallic-steel mt-4 leading-relaxed">{results?.estimate_note}</p>
          </div>

          <div className="glass-panel p-6 border-neon-red/30 shadow-[inset_0_0_10px_rgba(255,0,60,0.1)] overflow-y-auto max-h-[220px]">
            <h2 className="text-neon-red font-orbitron tracking-widest text-sm mb-4 pb-2 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> [ CHECKS ]
            </h2>
            <ul className="space-y-3">
              {results && results.safety_profile.warnings.length > 0 ? (
                results.safety_profile.warnings.map((warning) => (
                  <li key={warning} className="flex items-start gap-2 text-xs text-neon-amber">
                    <span className="mt-0.5">■</span>
                    <span>{warning}</span>
                  </li>
                ))
              ) : (
                <li className="flex items-start gap-2 text-xs text-metallic-silver">
                  <span className="mt-0.5">■</span>
                  <span>No capacitor-rating or geometry check failed. This is not a safety approval.</span>
                </li>
              )}
              {error && (
                <li className="flex items-start gap-2 text-xs text-neon-red">
                  <span className="mt-0.5">■</span>
                  <span>{error}. Start the Python API on port 8000.</span>
                </li>
              )}
            </ul>
          </div>

          <button
            onClick={runLiveOptimization}
            disabled={isOptimizing}
            className={`w-full border-2 font-orbitron tracking-[0.2em] py-4 rounded-sm transition-all duration-300 uppercase flex justify-center items-center gap-2 ${isOptimizing ? 'bg-neon-blue text-black shadow-neon-blue border-neon-blue' : 'bg-black border-neon-blue text-neon-blue hover:bg-neon-blue hover:text-black hover:shadow-neon-blue'}`}
          >
            {isOptimizing ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Zap className="w-5 h-5" />}
            {isOptimizing ? 'Searching...' : 'Search for a coil'}
          </button>
          {design && (
            <p className="text-[10px] text-metallic-steel leading-relaxed">
              Search result after {design.n_trials} trials. Tuning difference {design.tuning_error_hz.toFixed(1)} Hz.
              Secondary wire {design.secondary_wire_length_m.toFixed(1)} m. {design.note}
            </p>
          )}
        </section>
      </main>

      <section className={`w-full max-w-[1400px] mt-6 glass-panel p-6 opacity-0 ${mounted ? 'animate-fade-in' : ''}`}>
        <h2 className="text-neon-cyan font-orbitron tracking-widest text-sm mb-4 border-b border-[rgba(0,255,255,0.3)] pb-2 flex items-center gap-2">
          <Activity className="w-4 h-4" /> [ SEARCH: FREQUENCY MISMATCH ]
        </h2>
        <div className="w-full h-64 bg-[rgba(0,0,0,0.5)] rounded-sm border border-[rgba(0,191,255,0.1)] p-2">
          {telemetry.length > 0 ? (
            <Line
              data={{
                labels: telemetry.map((point) => point.trial),
                datasets: [
                  {
                    label: 'Tuning mismatch (kHz)',
                    data: telemetry.map((point) => Math.max(1e-6, point.tuning_error_khz)),
                    borderColor: '#0ff',
                    backgroundColor: 'rgba(0, 255, 255, 0.2)',
                    borderWidth: 2,
                    pointRadius: 1,
                    tension: 0.1,
                  },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: 0 },
                plugins: { legend: { display: false } },
                scales: {
                  x: { display: false },
                  y: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#A8B2C0' }, type: 'logarithmic' },
                },
              }}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-metallic-steel text-xs uppercase tracking-widest">
              The search has not been run. The figures above are the coil in the sliders.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default App;
