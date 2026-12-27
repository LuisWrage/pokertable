import type { ReactNode } from 'react';
import Icon, { type IconName } from './Icon';

export type Tone = 'good' | 'bad' | 'warn' | 'info';

export const TONE_ICON: Record<Tone, IconName> = { good: 'check', bad: 'warning', warn: 'clock', info: 'info' };

/** One line in the page that belongs to what stands above it: what went wrong and what helps, or a quiet hint. */
export default function Note({ tone = 'bad', icon, className, children }: { tone?: Tone; icon?: IconName; className?: string; children: ReactNode }) {
  return (
    <p className={`${className ? `${className} ` : ''}ui-note is-${tone}`} role={tone === 'bad' ? 'alert' : undefined}>
      <Icon name={icon ?? TONE_ICON[tone]} size={16} />
      <span>{children}</span>
    </p>
  );
}
