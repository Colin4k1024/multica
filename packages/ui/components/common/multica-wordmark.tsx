import { brand } from "../../lib/brand.generated";
import { cn } from "../../lib/utils";
import { WORDMARK, WORDMARK_STROKE } from "../../lib/multica-brand";

interface MulticaWordmarkProps extends React.ComponentProps<"svg"> {
  /**
   * Write the letters along their centre lines and spin the star onto the i
   * (M1, ~2s), starting after this many ms. Omit for the static mark.
   */
  writeDelayMs?: number;
  /** Accessible name; the drawn letters carry no text. */
  title?: string;
}

const LETTER_MS = 150;
const STAR_AFTER_MS = 6 * LETTER_MS + 420;

/**
 * The Multica wordmark (G2 with the star on the i). Drawn, not typed — never
 * substitute a font. Colour follows `currentColor`; height follows `className`
 * (1em default), measured from the top of the star to the baseline.
 */
export function MulticaWordmark({
  writeDelayMs,
  title = brand.name,
  className,
  ...props
}: MulticaWordmarkProps) {
  if (brand.custom) {
    const width = Math.max(100, [...brand.name].length * 80);
    return (
      <svg viewBox={brand.wordmark ? `0 0 ${brand.wordmarkAspectRatio * 100} 100` : `0 0 ${width} 100`} role="img" aria-label={title}
        className={cn("inline-block h-[1em] w-auto shrink-0 overflow-visible", className)} {...props}>
        {brand.wordmark ? <image href={brand.wordmark} width={brand.wordmarkAspectRatio * 100} height="100" preserveAspectRatio="xMidYMid meet" /> :
          <text x="0" y="78" fill="currentColor" fontSize="80" fontFamily="inherit">{brand.name}</text>}
      </svg>
    );
  }
  const write = writeDelayMs != null;
  return (
    <svg
      viewBox={WORDMARK.viewBox}
      role="img"
      aria-label={title}
      fill="none"
      stroke="currentColor"
      strokeWidth={WORDMARK_STROKE}
      className={cn("inline-block h-[1em] w-auto shrink-0 overflow-visible", className)}
      {...props}
    >
      {WORDMARK.letters.map((letter, i) => (
        <g key={i}>
          <path
            d={letter.d}
            pathLength={write ? 1 : undefined}
            className={write ? "multica-write" : undefined}
            style={write ? { animationDelay: `${writeDelayMs + i * LETTER_MS}ms` } : undefined}
          />
          {letter.star ? (
            <path
              d={letter.star}
              fill="currentColor"
              stroke="none"
              className={cn("multica-star", write && "multica-star-in")}
              style={write ? { animationDelay: `${writeDelayMs + STAR_AFTER_MS}ms` } : undefined}
            />
          ) : null}
        </g>
      ))}
    </svg>
  );
}
