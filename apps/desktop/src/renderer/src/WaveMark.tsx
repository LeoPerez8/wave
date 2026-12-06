import { logoIconPaths } from "@wave/core";

/** Wave's logo, its two waves stroked in [colour], in a [size] square. */
export function WaveMark({ size, colour }: { readonly size: number; readonly colour: string }) {
  const paths = logoIconPaths({ size, inset: 0 });
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      {[paths.top, paths.bottom].map((d) => (
        <path
          key={d}
          d={d}
          stroke={colour}
          strokeWidth={paths.stroke}
          strokeLinecap="round"
          fill="none"
        />
      ))}
    </svg>
  );
}
