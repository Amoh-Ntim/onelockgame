const HOT = 3;

/** "Possibilities left", rolling like an odometer. Goes red and rattles when it is nearly over. */
export function PossibilityCounter({ value, label = 'possible codes left' }: { value: number; label?: string }) {
  const digits = String(value).split('');
  const n = digits.length;
  return (
    <div className={`counter ${value <= HOT ? 'hot' : ''}`} role="img" aria-label={`${value.toLocaleString('en-US')} ${label}`}>
      <span className="odometer" key={value <= HOT ? `hot-${value}` : 'cool'}>
        {/* Keyed from the right, so the ones column stays the ones column. */}
        {digits.map((d, i) => {
          const place = n - 1 - i;
          return (
            <span key={place} className="col" data-comma={place > 0 && place % 3 === 0 ? ',' : undefined}>
              <span className="reel" style={{ transform: `translateY(${-Number(d) * 10}%)`, transitionDelay: `${place * 60}ms` }}>
                {'0123456789'.split('').map((x) => (
                  <i key={x}>{x}</i>
                ))}
              </span>
            </span>
          );
        })}
      </span>
      <span className="counter-label">{label}</span>
    </div>
  );
}
