import { clock } from '../time';
import type { Item } from '../stops';

export function StopList({ items }: { items: Item[] }) {
  return (
    <ol className="stops">
      {items.map(item => {
        if (item.kind === 'now') {
          return (
            <li key={item.key} className="stop now" style={{ '--c': item.colour } as React.CSSProperties}>
              <span className="st-time">NOW</span>
              <span className="rail"><span className="now-mark">▼</span></span>
              <span className="st-name">{item.label}{item.status}</span>
            </li>
          );
        }
        if (item.kind === 'change') {
          return (
            <li key={item.key} className={`change${item.tight ? ' tight' : ''}`}>
              <span><b>{item.walk ?? 'Change'} · {item.wait} min</b></span>
              <span className="change-sub">
                {item.next} {item.nextStatus || 'scheduled'}
              </span>
            </li>
          );
        }
        return (
          <li key={item.key} className={`stop${item.major ? ' major' : ''}${item.passed ? ' passed' : ''}`} style={{ '--c': item.colour } as React.CSSProperties}>
            <span className="st-time">{clock(item.time)}</span>
            <span className="rail"><span className="dot" /></span>
            <span className="st-name">{item.name}{item.tag && <span className="tag">{item.tag}</span>}</span>
          </li>
        );
      })}
    </ol>
  );
}
