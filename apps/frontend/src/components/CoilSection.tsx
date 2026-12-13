type CoilSectionProps = {
  secDiameterMm: number;
  secHeightMm: number;
  priInnerDiameterMm: number;
  priOuterDiameterMm: number;
  topMajorMm: number;
  topMinorMm: number;
};

export default function CoilSection({
  secDiameterMm,
  secHeightMm,
  priInnerDiameterMm,
  priOuterDiameterMm,
  topMajorMm,
  topMinorMm,
}: CoilSectionProps) {
  const padL = 28;
  const padR = 108;
  const padT = 36;
  const padB = 64;
  const drawW = 280;
  const drawH = 460;
  const width = padL + drawW + padR;
  const height = padT + drawH + padB;

  const spanW = Math.max(priOuterDiameterMm, topMajorMm, secDiameterMm, 1);
  const spanH = Math.max(secHeightMm + topMinorMm, 1);
  const scale = Math.min(drawW / spanW, drawH / spanH);
  const cx = padL + drawW / 2;
  const base = padT + (drawH - spanH * scale) / 2 + secHeightMm * scale + (topMinorMm * scale) / 2;

  const x = (mm: number) => cx + mm * scale;
  const y = (mmUp: number) => base - mmUp * scale;

  const secHalf = secDiameterMm / 2;
  const priIn = priInnerDiameterMm / 2;
  const priOut = priOuterDiameterMm / 2;
  const topRx = topMajorMm / 2;
  const topRy = topMinorMm / 2;
  const secTop = secHeightMm;
  const outer = Math.max(secHalf, topRx, priOut);

  const dimX = x(outer) + 16;

  return (
    <div className="section-wrap">
      <svg
        className="section-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Coil section. Secondary ${secDiameterMm.toFixed(0)} by ${secHeightMm.toFixed(0)} millimetres. Topload ${topMajorMm.toFixed(0)} by ${topMinorMm.toFixed(0)} millimetres.`}
      >
        <line x1={cx} y1={y(secTop + topRy) - 12} x2={cx} y2={y(0) + 28} stroke="#2b2b2b" strokeDasharray="3 4" />
        <rect
          x={x(-secHalf)}
          y={y(secTop)}
          width={Math.max(secDiameterMm * scale, 1)}
          height={Math.max(secHeightMm * scale, 1)}
          fill="none"
          stroke="#ffffff"
          strokeWidth="1.25"
        />
        <ellipse
          cx={cx}
          cy={y(secTop)}
          rx={Math.max(topRx * scale, 1)}
          ry={Math.max(topRy * scale, 1)}
          fill="none"
          stroke="#a0a0a0"
          strokeWidth="1.25"
        />
        <line x1={x(-priOut)} y1={y(0) + 10} x2={x(priOut)} y2={y(0) + 10} stroke="#a0a0a0" strokeWidth="1.25" />
        <line x1={x(-priIn)} y1={y(0) + 6} x2={x(-priIn)} y2={y(0) + 14} stroke="#ffffff" strokeWidth="1" />
        <line x1={x(priIn)} y1={y(0) + 6} x2={x(priIn)} y2={y(0) + 14} stroke="#ffffff" strokeWidth="1" />

        <line x1={dimX} y1={y(secTop)} x2={dimX} y2={y(0)} stroke="#2b2b2b" />
        <line x1={dimX - 4} y1={y(secTop)} x2={dimX + 4} y2={y(secTop)} stroke="#2b2b2b" />
        <line x1={dimX - 4} y1={y(0)} x2={dimX + 4} y2={y(0)} stroke="#2b2b2b" />
        <text x={dimX + 8} y={(y(secTop) + y(0)) / 2}>{secHeightMm.toFixed(0)} mm</text>

        <text x={cx} y={y(secTop + topRy) - 10} textAnchor="middle">
          {topMajorMm.toFixed(0)} × {topMinorMm.toFixed(0)} mm
        </text>
        <text x={cx} y={y(0) + 32} textAnchor="middle">
          Ø {secDiameterMm.toFixed(0)} mm
        </text>
        <text x={cx} y={y(0) + 48} textAnchor="middle">
          primary {priInnerDiameterMm.toFixed(0)}–{priOuterDiameterMm.toFixed(0)} mm
        </text>
      </svg>
      <p className="section-caption">Section from the parameters. Outline only. Not a field solution and not a measured coil.</p>
    </div>
  );
}
