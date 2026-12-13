import { useState, useEffect, useRef } from 'react';
import CoilViewer3D from './components/CoilViewer3D';
import CoilSection from './components/CoilSection';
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

interface KrittrStatus {
  integration: string;
  coil_neuroevolution: boolean;
  java_used: boolean;
  plant: string;
  score_rule: string;
  caller_supplied_fitness: boolean;
  host: string;
  compiler: string;
  pinned_compiler: string;
  pinned_compiler_installed: boolean;
  evo_run: { built: boolean; error: string | null; note?: string; sha256?: string | null };
  flight_library: { built: boolean; sha256: string; note: string };
  coil_driver?: {
    built: boolean;
    phenotype: string;
    through_basic_evo_run: boolean;
    selection_fitness: string;
    sha256?: string | null;
  };
  reason: string;
}

interface EvolveRow {
  generation: number;
  index: number;
  fitness: number;
  tuning_hz: number;
  wire_m: number;
  params: number[];
}

interface EvolveResult {
  best: EvolveRow;
  by_generation: EvolveRow[];
  evaluations: number;
  local_tune_primary_turns: number;
  local_tune_note: string;
  phenotype: string;
  selection_fitness: string;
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

type Slider = {
  label: string;
  key: keyof Params;
  min: number;
  max: number;
  step: number;
  unit: string;
  digits: number;
};

type View = 'workspace' | 'search' | 'engine';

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

const PRODUCT_VERSION = '0.0.0';

const SLIDERS: Slider[] = [
  { label: 'Primary turns', key: 'priTurns', min: 1, max: 20, step: 0.1, unit: 'turns', digits: 1 },
  { label: 'Primary inner diameter', key: 'priInnerDiameterMm', min: 40, max: 600, step: 1, unit: 'mm', digits: 0 },
  { label: 'Primary wire diameter', key: 'priWireDiameterMm', min: 1, max: 15, step: 0.1, unit: 'mm', digits: 1 },
  { label: 'Primary turn spacing', key: 'priSpacingMm', min: 0, max: 20, step: 0.5, unit: 'mm', digits: 1 },
  { label: 'Secondary turns', key: 'secTurns', min: 50, max: 2500, step: 1, unit: 'turns', digits: 0 },
  { label: 'Secondary diameter', key: 'secDiameterMm', min: 20, max: 400, step: 1, unit: 'mm', digits: 0 },
  { label: 'Secondary wire diameter', key: 'secWireDiameterMm', min: 0.1, max: 1.5, step: 0.01, unit: 'mm', digits: 2 },
  { label: 'Secondary insulation', key: 'secInsulationMm', min: 0, max: 0.2, step: 0.01, unit: 'mm', digits: 2 },
  { label: 'Secondary turn spacing', key: 'secSpacingMm', min: 0, max: 1, step: 0.01, unit: 'mm', digits: 2 },
  { label: 'Topload major diameter', key: 'topMajorMm', min: 40, max: 800, step: 1, unit: 'mm', digits: 0 },
  { label: 'Topload minor diameter', key: 'topMinorMm', min: 10, max: 200, step: 1, unit: 'mm', digits: 0 },
  { label: 'Primary capacitance', key: 'capacitanceNf', min: 1, max: 200, step: 0.5, unit: 'nF', digits: 1 },
  { label: 'Capacitor rating', key: 'capVoltageKv', min: 1, max: 50, step: 0.5, unit: 'kV', digits: 1 },
  { label: 'Supply voltage', key: 'supplyVoltageKv', min: 1, max: 30, step: 0.5, unit: 'kV', digits: 1 },
];

const GROUPS: { title: string; keys: (keyof Params)[] }[] = [
  { title: 'Primary', keys: ['priTurns', 'priInnerDiameterMm', 'priWireDiameterMm', 'priSpacingMm'] },
  { title: 'Secondary', keys: ['secTurns', 'secDiameterMm', 'secWireDiameterMm', 'secInsulationMm', 'secSpacingMm'] },
  { title: 'Topload', keys: ['topMajorMm', 'topMinorMm'] },
  { title: 'Capacitor and supply', keys: ['capacitanceNf', 'capVoltageKv', 'supplyVoltageKv'] },
];

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function fill(value: number, min: number, max: number) {
  if (max === min) return '0%';
  return `${((value - min) / (max - min)) * 100}%`;
}

function figure(value: number | null | undefined, digits: number, unit: string) {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)} ${unit}`;
}

function Field({
  slider,
  value,
  live,
  onChange,
}: {
  slider: Slider;
  value: number;
  live: boolean;
  onChange: (value: number) => void;
}) {
  const id = `param-${slider.key}`;
  return (
    <div className={live ? 'field is-live' : 'field'}>
      <div className="field-label">
        <label htmlFor={id}>{slider.label}</label>
        <span className="field-unit">{slider.unit}</span>
      </div>
      <div className="field-control">
        <input
          id={id}
          type="range"
          min={slider.min}
          max={slider.max}
          step={slider.step}
          value={value}
          style={{ ['--fill' as string]: fill(value, slider.min, slider.max) }}
          onChange={(event) => onChange(parseFloat(event.target.value))}
        />
        <input
          className="num"
          aria-label={`${slider.label} value`}
          type="number"
          min={slider.min}
          max={slider.max}
          step={slider.step}
          value={Number(value.toFixed(slider.digits))}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (Number.isFinite(next)) onChange(clamp(next, slider.min, slider.max));
          }}
        />
      </div>
    </div>
  );
}

function App() {
  const [params, setParams] = useState<Params>(INITIAL);
  const [activeParam, setActiveParam] = useState<string | null>(null);
  const [view, setView] = useState<View>('workspace');
  const [viz, setViz] = useState<'model' | 'section'>('model');
  const [results, setResults] = useState<EvaluationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<{ trial: number; tuning_error_khz: number }[]>([]);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [design, setDesign] = useState<CoilDesign | null>(null);
  const [krittr, setKrittr] = useState<KrittrStatus | null>(null);
  const [krittrNote, setKrittrNote] = useState<string | null>(null);
  const [evolving, setEvolving] = useState(false);
  const [evolveError, setEvolveError] = useState<string | null>(null);
  const [evolveResult, setEvolveResult] = useState<EvolveResult | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000';
  const WS_BASE = API_BASE.replace(/^http/, 'ws');

  const secHeightMm =
    params.secTurns * (params.secWireDiameterMm + 2 * params.secInsulationMm + params.secSpacingMm);
  const priOuterRadiusMm =
    params.priInnerDiameterMm / 2 +
    params.priTurns * (params.priWireDiameterMm + params.priSpacingMm);
  const apiOffline = Boolean(error && /offline|Physics engine|port 8000/i.test(error));

  const runLiveOptimization = () => {
    if (isOptimizing) return;
    setIsOptimizing(true);
    setTelemetry([]);
    setDesign(null);
    setView('search');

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

  const runKrittrEvolution = async () => {
    if (evolving) return;
    setEvolving(true);
    setEvolveError(null);
    setView('engine');
    try {
      const response = await fetch(`${API_BASE}/api/krittr/evolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          capacitance_nf: params.capacitanceNf,
          population: 8,
          generations: 3,
          genome_bytes: 128,
          max_attempts: 32,
          run_seed: 1,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        const detail = data?.detail;
        const message =
          typeof detail === 'string'
            ? detail
            : detail?.detail || 'Krittr coil evolution failed.';
        setEvolveError(typeof message === 'string' ? message : JSON.stringify(message));
        setEvolving(false);
        return;
      }
      const next = data as EvolveResult;
      setEvolveResult(next);
      const coil = next.best.params;
      const tuned = next.local_tune_primary_turns;
      if (Number.isFinite(tuned)) {
        setParams((prev) => ({
          ...prev,
          secDiameterMm: coil[0] * 2,
          secTurns: Math.round(coil[1]),
          secWireDiameterMm: coil[2],
          secInsulationMm: 0.02,
          secSpacingMm: 0,
          priInnerDiameterMm: (coil[0] + coil[3]) * 2,
          priTurns: tuned,
          priSpacingMm: coil[5],
          priWireDiameterMm: 6,
          topMinorMm: coil[6],
          topMajorMm: coil[7],
        }));
      }
    } catch {
      setEvolveError('Krittr coil evolution did not return a result.');
    }
    setEvolving(false);
  };

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE}/api/krittr/status`)
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json();
      })
      .then((data: KrittrStatus) => {
        if (!cancelled) setKrittr(data);
      })
      .catch(() => {
        if (!cancelled) setKrittrNote('Krittr status was not loaded from the API.');
      });
    return () => {
      cancelled = true;
    };
  }, [API_BASE]);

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

  const sliderByKey = Object.fromEntries(SLIDERS.map((slider) => [slider.key, slider])) as Record<keyof Params, Slider>;

  const estimateRows: [string, string][] = [
    ['Secondary capacitance', figure(results?.secondary_capacitance_pf, 2, 'pF')],
    ['Self-capacitance', figure(results?.secondary_self_capacitance_pf, 2, 'pF')],
    ['Topload capacitance', figure(results?.top_load_capacitance_pf, 2, 'pF')],
    ['Primary frequency', figure(results?.primary_resonant_frequency_khz, 2, 'kHz')],
    ['Secondary Rdc', figure(results?.secondary_dc_resistance_ohm, 2, 'Ω')],
    ['Tuning delta', figure(results?.tuning_delta_khz, 2, 'kHz')],
    ['Coupling coefficient', results?.coupling_k == null ? 'not computed' : results.coupling_k.toFixed(3)],
    ['Primary inductance', figure(results?.primary_inductance_uh, 2, 'µH')],
    ['Secondary inductance', figure(results?.secondary_inductance_uh, 2, 'µH')],
    ['Secondary Rac at resonance', figure(results?.secondary_ac_resistance_ohm, 2, 'Ω')],
    ['Secondary wire length', figure(results?.secondary_wire_length_m, 1, 'm')],
    ['Secondary winding height', figure(results?.secondary_winding_height_mm, 1, 'mm')],
    ['Primary outer diameter', figure(results?.primary_outer_diameter_mm, 1, 'mm')],
  ];

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="mark" aria-hidden="true">D</span>
          <span className="brand-name">Dexmond</span>
          <span className="brand-rule" aria-hidden="true" />
          <span className="product">Tesla Coil Optimizer</span>
        </div>
        <nav className="nav" aria-label="Application">
          <button type="button" aria-pressed={view === 'workspace'} onClick={() => setView('workspace')}>Workspace</button>
          <button type="button" aria-pressed={view === 'search'} onClick={() => setView('search')}>
            Search
            {isOptimizing ? <span className="nav-dot" /> : null}
          </button>
          <button type="button" aria-pressed={view === 'engine'} onClick={() => setView('engine')}>
            Engine
            {evolving ? <span className="nav-dot" /> : null}
          </button>
        </nav>
        <div className="status">
          <span className="status-live">
            <span className={apiOffline ? 'dot is-off' : 'dot is-on'} />
            {apiOffline ? 'API offline' : loading ? 'Updating estimate' : 'API connected'}
          </span>
          <span className="credit">Built by Grok</span>
          <span>Version {PRODUCT_VERSION} · Prototype</span>
        </div>
      </header>

      {view === 'workspace' && (
        <main className="workspace">
          <section className="pane">
            <div className="pane-head">
              <span className="pane-title">Parameters</span>
              <span className="chip" tabIndex={0} data-tip="Values you enter. They are inputs to the estimate, not results.">Input</span>
            </div>
            <div className="pane-body">
              {GROUPS.map((group) => (
                <div className="group" key={group.title}>
                  <h3>{group.title}</h3>
                  {group.keys.map((key) => (
                    <Field
                      key={key}
                      slider={sliderByKey[key]}
                      value={params[key]}
                      live={activeParam === key}
                      onChange={(value) => handleSlider(key, value)}
                    />
                  ))}
                </div>
              ))}
              <div className="group">
                <h3>Winding</h3>
                <p className="group-note">Derived on this page from the parameters above. The engine figures are in Estimates.</p>
                <div className="metric">
                  <span>Secondary winding height</span>
                  <b>{secHeightMm.toFixed(1)} mm</b>
                </div>
                <div className="metric">
                  <span>Primary outer diameter</span>
                  <b>{(priOuterRadiusMm * 2).toFixed(1)} mm</b>
                </div>
              </div>
            </div>
            <div className="pane-foot">
              <button type="button" className="btn btn-block" onClick={runLiveOptimization} disabled={isOptimizing}>
                {isOptimizing ? 'Searching coil dimensions…' : 'Search coil dimensions'}
              </button>
              {design ? (
                <p className="fine">
                  Last search, {design.n_trials} trials. Tuning difference {design.tuning_error_hz.toFixed(1)} Hz. Those parameters are now loaded here.
                </p>
              ) : null}
            </div>
          </section>

          <section className="pane pane-viz">
            <div className="pane-head">
              <span className="pane-title">Coil</span>
              <div className="seg" role="group" aria-label="Visualisation">
                <button type="button" aria-pressed={viz === 'model'} onClick={() => setViz('model')}>Model</button>
                <button type="button" aria-pressed={viz === 'section'} onClick={() => setViz('section')}>Section</button>
              </div>
            </div>
            <div className="viewer-frame">
              {viz === 'model' ? (
                <CoilViewer3D
                  priTurns={params.priTurns}
                  secTurns={params.secTurns}
                  secRadiusMm={params.secDiameterMm / 2}
                  secHeightMm={secHeightMm}
                  secWireDiameterMm={params.secWireDiameterMm}
                  priInnerRadiusMm={params.priInnerDiameterMm / 2}
                  priOuterRadiusMm={priOuterRadiusMm}
                  priWireDiameterMm={params.priWireDiameterMm}
                  topMajorMm={params.topMajorMm}
                  topMinorMm={params.topMinorMm}
                />
              ) : (
                <CoilSection
                  secDiameterMm={params.secDiameterMm}
                  secHeightMm={secHeightMm}
                  priInnerDiameterMm={params.priInnerDiameterMm}
                  priOuterDiameterMm={priOuterRadiusMm * 2}
                  topMajorMm={params.topMajorMm}
                  topMinorMm={params.topMinorMm}
                />
              )}
            </div>
            <div className="dim-strip">
              <span>Height <b>{secHeightMm.toFixed(1)} mm</b></span>
              <span>Secondary <b>{params.secDiameterMm.toFixed(0)} mm</b></span>
              <span>Topload <b>{params.topMajorMm.toFixed(0)} × {params.topMinorMm.toFixed(0)} mm</b></span>
              <span>Primary outer <b>{(priOuterRadiusMm * 2).toFixed(1)} mm</b></span>
            </div>
          </section>

          <section className="pane">
            <div className="pane-head">
              <span className="pane-title">Estimates</span>
              <span className="chip" tabIndex={0} data-tip="Closed-form TeslaForge results for the current parameters. Not a measurement of a built coil.">Estimate</span>
            </div>
            <div className="pane-body">
              <div className="hero">
                <p className="hero-kicker">Secondary resonance</p>
                <p className="hero-value">
                  {results ? results.secondary_resonant_frequency_khz.toFixed(2) : '—'}
                  <span>kHz</span>
                </p>
                <p className="hero-note">No measured coil is loaded.</p>
              </div>
              {estimateRows.slice(0, 7).map(([label, value]) => (
                <div className="metric" key={label}>
                  <span>{label}</span>
                  <b>{value}</b>
                </div>
              ))}
              <div className="block">
                <h3>Validation</h3>
                <p className="fine">Capacitor-rating and geometry checks from the API. Not a measurement and not a safety approval.</p>
                <div className="metric">
                  <span>Check level</span>
                  <b>{results ? results.safety_profile.level : 'Unknown'}</b>
                </div>
                <ul className="notes">
                  {results && results.safety_profile.warnings.length > 0 ? (
                    results.safety_profile.warnings.map((warning) => <li key={warning}>{warning}</li>)
                  ) : (
                    <li>No capacitor-rating or geometry check failed.</li>
                  )}
                  {error ? (
                    <li>
                      {error}
                      {apiOffline ? ' Start the Python API on port 8000.' : ''}
                    </li>
                  ) : null}
                </ul>
              </div>
              {estimateRows.slice(7).map(([label, value]) => (
                <div className="metric" key={label}>
                  <span>{label}</span>
                  <b>{value}</b>
                </div>
              ))}
              {results?.estimate_note ? <p className="fine" style={{ marginTop: 14 }}>{results.estimate_note}</p> : null}
            </div>
          </section>
        </main>
      )}

      {view === 'search' && (
        <main className="stage">
          <div className="stage-head">
            <div>
              <h2>Coil-dimension search</h2>
              <p className="stage-copy">Optuna search of the TeslaForge score. Not Krittr. Not a neuroevolution record. The curve is the search score, not a measurement.</p>
            </div>
            <button type="button" className="btn" onClick={runLiveOptimization} disabled={isOptimizing}>
              {isOptimizing ? 'Searching coil dimensions…' : 'Search coil dimensions'}
            </button>
          </div>
          <div className="chart-frame">
            {telemetry.length > 0 ? (
              <Line
                data={{
                  labels: telemetry.map((point) => point.trial),
                  datasets: [
                    {
                      label: 'Tuning mismatch (kHz)',
                      data: telemetry.map((point) => Math.max(1e-6, point.tuning_error_khz)),
                      borderColor: '#ffffff',
                      backgroundColor: 'rgba(255, 255, 255, 0.06)',
                      borderWidth: 1.5,
                      pointRadius: 0,
                      tension: 0.05,
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  animation: { duration: 0 },
                  plugins: { legend: { display: false }, tooltip: { backgroundColor: '#202020', titleColor: '#fff', bodyColor: '#a0a0a0', borderColor: '#2b2b2b', borderWidth: 1 } },
                  scales: {
                    x: { display: false },
                    y: {
                      type: 'logarithmic',
                      grid: { color: '#2b2b2b' },
                      ticks: { color: '#737373' },
                      border: { color: '#2b2b2b' },
                    },
                  },
                }}
              />
            ) : (
              <div className="chart-empty">The search has not been run. Workspace is showing the coil in the parameters.</div>
            )}
          </div>
          {design ? (
            <>
              <table className="sheet">
                <thead>
                  <tr>
                    <th>Returned design</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  <tr><td>Secondary diameter</td><td>{design.sec_diameter_mm.toFixed(1)} mm</td></tr>
                  <tr><td>Secondary turns</td><td>{design.sec_turns}</td></tr>
                  <tr><td>Secondary wire</td><td>{design.sec_wire_diameter_mm.toFixed(2)} mm</td></tr>
                  <tr><td>Secondary insulation</td><td>{design.sec_insulation_mm.toFixed(2)} mm</td></tr>
                  <tr><td>Secondary spacing</td><td>{design.sec_spacing_mm.toFixed(2)} mm</td></tr>
                  <tr><td>Primary inner diameter</td><td>{design.pri_inner_diameter_mm.toFixed(1)} mm</td></tr>
                  <tr><td>Primary turns</td><td>{design.pri_turns.toFixed(2)}</td></tr>
                  <tr><td>Primary spacing</td><td>{design.pri_spacing_mm.toFixed(2)} mm</td></tr>
                  <tr><td>Primary wire</td><td>{design.pri_wire_diameter_mm.toFixed(1)} mm</td></tr>
                  <tr><td>Topload</td><td>{design.top_major_mm.toFixed(1)} × {design.top_minor_mm.toFixed(1)} mm</td></tr>
                  <tr><td>Tuning difference</td><td>{design.tuning_error_hz.toFixed(1)} Hz</td></tr>
                  <tr><td>Secondary wire length</td><td>{design.secondary_wire_length_m.toFixed(1)} m</td></tr>
                  <tr><td>Trials</td><td>{design.n_trials}</td></tr>
                </tbody>
              </table>
              <p className="fine" style={{ marginTop: 12 }}>{design.note}</p>
            </>
          ) : null}
          {error && !apiOffline ? <p className="callout">{error}</p> : null}
        </main>
      )}

      {view === 'engine' && (
        <main className="stage">
          <div className="stage-head">
            <div>
              <h2>Engine</h2>
              <p className="stage-copy">
                Krittr seed, crossover, and mutation. Fitness is the TeslaForge tuning error plus secondary wire length.
                This is not the pointmass plant. evo_run remains pointmass-v1 / goto-v1, and this button does not call BasicEvoRun.
                Coupling in Workspace is the calculator value. Evolutionary fitness does not include it.
              </p>
            </div>
            <button type="button" className="btn" onClick={runKrittrEvolution} disabled={evolving}>
              {evolving ? 'Running coil evolution…' : 'Run coil evolution'}
            </button>
          </div>
          {krittr ? (
            <table className="sheet">
              <thead>
                <tr><th>Status</th><th>Value</th></tr>
              </thead>
              <tbody>
                <tr><td>Integration</td><td>{krittr.integration}</td></tr>
                <tr><td>Coil neuroevolution</td><td>{krittr.coil_neuroevolution ? 'driver, not evo_run' : 'not supported'}</td></tr>
                <tr><td>Plant</td><td>{krittr.plant}</td></tr>
                <tr><td>Score rule</td><td>{krittr.score_rule}</td></tr>
                <tr><td>Caller-supplied fitness</td><td>{krittr.caller_supplied_fitness ? 'yes' : 'no'}</td></tr>
                <tr><td>Java used</td><td>{krittr.java_used ? 'yes' : 'no'}</td></tr>
                <tr><td>evo_run</td><td>{krittr.evo_run.built ? 'built' : 'not built'}</td></tr>
                <tr><td>Coil driver</td><td>{krittr.coil_driver?.built ? `built, ${krittr.coil_driver.phenotype}` : 'not built'}</td></tr>
                <tr><td>Flight library</td><td className="code">{krittr.flight_library.built ? krittr.flight_library.sha256 : 'not built'}</td></tr>
                <tr><td>Compiler on {krittr.host}</td><td>{krittr.compiler}. Pinned compiler {krittr.pinned_compiler} is {krittr.pinned_compiler_installed ? 'installed' : 'not installed'}.</td></tr>
                {krittr.evo_run.error ? <tr><td>Compile error</td><td>{krittr.evo_run.error}</td></tr> : null}
                {krittr.evo_run.note ? <tr><td>evo_run note</td><td>{krittr.evo_run.note}</td></tr> : null}
                <tr><td>Boundary</td><td>{krittr.reason}</td></tr>
              </tbody>
            </table>
          ) : (
            <p className="stage-copy">{krittrNote ?? 'Loading engine status.'}</p>
          )}
          {evolveError ? <p className="callout">{evolveError}</p> : null}
          {evolveResult ? (
            <>
              <p className="fine" style={{ marginTop: 18 }}>
                Evolution result from this run. {evolveResult.evaluations} evaluations. Best fitness {evolveResult.best.fitness.toFixed(3)}.
                Tuning {evolveResult.best.tuning_hz.toFixed(1)} Hz. Wire {evolveResult.best.wire_m.toFixed(1)} m.
                Primary turns after the local tune {evolveResult.local_tune_primary_turns.toFixed(3)}. {evolveResult.local_tune_note}
              </p>
              <table className="sheet">
                <thead>
                  <tr>
                    <th>Generation</th>
                    <th>Index</th>
                    <th>Fitness</th>
                    <th>Tuning</th>
                    <th>Wire</th>
                  </tr>
                </thead>
                <tbody>
                  {evolveResult.by_generation.map((row) => (
                    <tr key={row.generation}>
                      <td>{row.generation}</td>
                      <td>{row.index}</td>
                      <td>{row.fitness.toFixed(3)}</td>
                      <td>{row.tuning_hz.toFixed(1)} Hz</td>
                      <td>{row.wire_m.toFixed(1)} m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}
        </main>
      )}
    </div>
  );
}

export default App;
