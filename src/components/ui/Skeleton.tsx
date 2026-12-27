interface Props {
  /** A line of text, a person or chip, a button, or a surface of any height. */
  shape?: 'line' | 'round' | 'key' | 'block';
  /** Width and height as CSS lengths; every shape has its own height already. */
  w?: string;
  h?: string;
}

/** Holds the place of something that is still on its way, in its shape, so nothing jumps when it comes. */
export default function Skeleton({ shape = 'line', w, h }: Props) {
  return <span className={`ui-ghost is-${shape}`} style={{ width: w, height: h }} aria-hidden="true" />;
}

/** The place of a list of people: disc, name, second line and, with `action`, the button. */
export function SkeletonRows({ rows = 3, action = false }: { rows?: number; action?: boolean }) {
  return (
    <div className="ui-ghost-rows" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div className="ui-row" key={i}>
          <Skeleton shape="round" />
          <span className="ui-row-text">
            <Skeleton w={['46%', '34%', '40%'][i % 3]} />
            <Skeleton w={['28%', '38%', '24%'][i % 3]} />
          </span>
          {action && <Skeleton shape="key" w="96px" />}
        </div>
      ))}
    </div>
  );
}
