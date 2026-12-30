import { hasShareSheet } from '#platform/share';
import { useMemo, useState } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import { roomUrl } from '../../hooks/useRoute';
import { shareLink } from '../../utils/shareLink';
import { SetupRow, StepHead, withNumbers } from './SetupRows';
import { activePassword, blindsLabel, hasThreeCards, type TableSetup } from './tableSetup';

interface Props {
  code: string;
  setup: TableSetup;
  onBack: () => void;
  onEnter: () => void;
}

/** The table is open: invite people, then sit down. */
export default function TableReady({ code, setup, onBack, onEnter }: Props) {
  const link = useMemo(() => roomUrl(code), [code]);
  const password = activePassword(setup);
  const [share] = useState(hasShareSheet);
  const [copied, setCopied] = useState(false);
  /** The browser refused to copy: only then the link itself is shown, to be taken by hand. */
  const [byHand, setByHand] = useState(false);

  const invite = async () => {
    soundEngine.unlock();
    const done = await shareLink({ title: 'Poker Club', url: link });
    setByHand(done === 'refused');
    if (done !== 'copied') return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  };

  return (
    <div className="lc-setup" data-qa="casual-created">
      <div className="lc-setup-side">
        <StepHead title="Dein Tisch ist bereit" backLabel="Anderen Tisch einrichten" onBack={onBack} />
        <p className="lc-pane-note">
          {setup.isPublic
            ? 'Jeder kann dazukommen. Wer deinen Link nutzt, hat Vorrang, wenn der Tisch voll ist.'
            : 'Nur wer Link oder Code hat, kommt an den Tisch.'}
        </p>
      </div>
      <div className="lc-setup-body">
        <div className="lc-set-list">
          <SetupRow label="Tisch" id="ready-table">
            <span className="lc-set-value">{withNumbers(`${blindsLabel(setup.stake)}, ${setup.seats} Plätze`)}</span>
          </SetupRow>
          <SetupRow label="Code" id="ready-code">
            <span className="lc-set-value lc-set-code lc-num is-code" data-qa="created-code">{code}</span>
          </SetupRow>
          {hasThreeCards(setup) && (
            <SetupRow label="Drei Karten" id="ready-three">
              <span className="lc-set-value">Der Dealer wählt</span>
            </SetupRow>
          )}
          {password && (
            <SetupRow label="Passwort" id="ready-password">
              <span className="lc-set-value">{password}</span>
            </SetupRow>
          )}
          {byHand && (
            <SetupRow label="Link" id="ready-link" htmlFor="lobby-invite">
              <input className="lc-set-input lc-num" id="lobby-invite" readOnly autoFocus value={link} onFocus={(e) => e.currentTarget.select()} />
            </SetupRow>
          )}
        </div>
        <div className="lc-setup-actions is-pair">
          <button type="button" className="lc-ghost" data-qa="casual-invite" onClick={() => void invite()} aria-live="polite">
            {copied ? 'Kopiert' : share ? 'Link teilen' : 'Link kopieren'}
          </button>
          <button type="button" className="lc-cta" data-qa="casual-enter" onClick={onEnter}>
            Tisch betreten
          </button>
        </div>
      </div>
    </div>
  );
}
