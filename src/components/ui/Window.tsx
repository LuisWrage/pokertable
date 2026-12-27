import { useId, type HTMLAttributes, type ReactNode, type Ref } from 'react';
import IconButton from './IconButton';

interface Props extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title: ReactNode;
  /** Without it there is no cross: the window closes by one of its buttons. */
  onClose?: () => void;
  /** Buttons at the bottom, side by side and equally wide. The yellow one first. */
  actions?: ReactNode;
  ref?: Ref<HTMLElement>;
}

/** Something handed to you: a small sheet of ivory above everything else. */
export default function Window({ title, onClose, actions, className, children, ...rest }: Props) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} {...rest} className={`${className ? `${className} ` : ''}ui-window on-ivory`}>
      <header className="ui-window-head">
        <h2 className="ui-window-title" id={titleId}>
          {title}
        </h2>
        {onClose && <IconButton icon="close" label="Schließen" size={20} hint="none" onClick={onClose} />}
      </header>
      {children && <div className="ui-window-body">{children}</div>}
      {actions && <div className="ui-actions">{actions}</div>}
    </section>
  );
}
