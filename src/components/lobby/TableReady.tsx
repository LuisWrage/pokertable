import { hasShareSheet } from '#platform/share';
import { useMemo, useState } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import { roomUrl } from '../../hooks/useRoute';
import { shareLink } from '../../utils/shareLink';
import Button from '../ui/Button';
import Field from '../ui/Field';
import { SetupRow, StepHead } from './SetupRows';
import { activePassword, blindsLabel, hasThreeCards, tournamentOf, type TableSetup } from './tableSetup';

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
    <div className="lc-step" data-qa="casual-created">
      <StepHead title="Dein Tisch ist bereit" backLabel="Anderen Tisch einrichten" onBack={onBack} />
      <div className="lc-set-list">
        <p className="ui-text is-soft">
          {setup.isPublic
            ? 'Jeder kann dazukommen. Wer deinen Link nutzt, hat Vorrang, wenn der Tisch voll ist.'
            : 'Nur wer Link oder Code hat, kommt an den Tisch.'}
        </p>
        <p className="lc-ready-code">
          <span className="lc-ready-label">Code</span>
          <span className="lc-ready-value" data-qa="created-code">{code}</span>
        </p>
        <SetupRow label="Tisch" id="ready-table">
          <span className="num">{`${tournamentOf(setup) ? 'Turnier' : blindsLabel(setup.stake)} · ${setup.seats} Plätze`}</span>
        </SetupRow>
        {hasThreeCards(setup) && (
          <SetupRow label="Drei Karten" id="ready-three">
            Der Dealer wählt vor jeder Hand zwei oder drei
          </SetupRow>
        )}
        {password && (
          <SetupRow label="Passwort" id="ready-password">
            <span className="lc-ready-password">{password}</span>
          </SetupRow>
        )}
        {byHand && (
          <Field label="Der Link zum Kopieren" id="lobby-invite" readOnly autoFocus value={link} onChange={() => undefined} onFocus={(e) => e.currentTarget.select()} hint="Dein Browser lässt das Kopieren nicht zu. Halte den Link gedrückt und kopiere ihn selbst." />
        )}
      </div>
      <div className="lc-step-foot ui-actions">
        <Button size="l" icon={copied ? 'check' : share ? 'share' : 'copy'} data-qa="casual-invite" onClick={() => void invite()} aria-live="polite">
          {copied ? 'Link kopiert' : share ? 'Link teilen' : 'Link kopieren'}
        </Button>
        <Button kind="main" size="l" display data-qa="casual-enter" onClick={onEnter}>
          Zum Tisch
        </Button>
      </div>
    </div>
  );
}
