interface PayoffProgressRingProps {
  percentage: number;
  color?: string;
}

/**
 * Decorative duplicate of the adjacent progress bar and % label — hidden from
 * assistive tech so the numbers aren't announced twice.
 */
export function PayoffProgressRing({
  percentage,
  color = "var(--color-savings)",
}: PayoffProgressRingProps) {
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (percentage / 100) * circumference;

  return (
    <div
      aria-hidden="true"
      className="relative flex items-center justify-center h-14 w-14 shrink-0"
    >
      <svg className="w-full h-full">
        {/* Rotation lives on a <g> (not the <svg> root) with fill-box origin so
            the transform resolves against the ring geometry in every browser. */}
        <g className="rotate-[-90deg] [transform-box:fill-box] origin-center">
          <circle
            cx="28"
            cy="28"
            r={radius}
            className="stroke-muted"
            strokeWidth="3.5"
            fill="transparent"
          />
          <circle
            cx="28"
            cy="28"
            r={radius}
            stroke={color}
            strokeWidth="3.5"
            fill="transparent"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            className="transition-[stroke-dashoffset] duration-300 ease-out"
          />
        </g>
      </svg>
      <div className="absolute flex flex-col items-center justify-center">
        <span className="text-xs font-bold">{Math.round(percentage)}%</span>
      </div>
    </div>
  );
}
