import { useRef, useState, type ReactNode } from 'react';
import type { CardCode } from '../../../shared/types/protocol';
import { fmtSigned } from '../../../shared/utils/format';
import { useSuitColors } from '../../cosmetics/suitColors';
import { eveningPicture } from '../../evening/picture';
import type { Recap } from '../../evening/recap';
import { useDialog } from '../../hooks/useDialog';
import { sharePicture } from '../../utils/shareLink';
import CardFace from '../common/CardFace';
import { germanCardName } from '../hud/handReadoutText';

interface Props {
  recap: Recap;
  /** The own row. */
  me: string | null;
  /** The next table is already open. */
  next?: { code: string; name: string };
  /** Others are still playing here: nobody is asked over to another table. */
  over: boolean;
  tournament: boolean;
  onNext: () => Promise<void>;
  onLobby: () => void;
}

const HELP = {
  saved: 'Das Bild ist gespeichert.',
  again: 'Dein Bild ist fertig. Tipp noch einmal zum Teilen.',
  failed: 'Das hat gerade nicht geklappt. Versuch es gleich noch einmal.',
} as const;

const Cards = ({ cards }: { cards: CardCode[] }) =>
  cards.length > 0 && <div className="evening-cards">{cards.map((c) => <CardFace key={c} code={c} alt={germanCardName(c)} />)}</div>;

/** A private round is over: the result, the hand of the evening, the boldest bluff, and the way into the next round. */
export default function EveningRecap({ recap, me, next, over, tournament, onNext, onLobby }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const colors = useSuitColors();
  const [busy, setBusy] = useState<'next' | 'share' | null>(null);
  const [help, setHelp] = useState<keyof typeof HELP | null>(null);
  useDialog(panel, true, onLobby);

  const share = async () => {
    setBusy('share');
    const done = await eveningPicture(recap, colors).then((picture) => sharePicture(picture, tournament ? 'turnier.png' : 'pokerabend.png', recap.title)).catch(() => 'failed' as const);
    setHelp(done === 'closed' ? null : done);
    setBusy(null);
  };
  const goOn = async () => {
    setBusy('next');
    await onNext().catch(() => {
      setHelp('failed');
      setBusy(null);
    });
  };
  const button = (label: ReactNode, main: boolean, onClick: () => void, qa: string) => (
    <button type="button" className={main ? 'lc-cta' : 'lc-ghost'} data-qa={qa} disabled={busy !== null} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <div className="evening" role="dialog" aria-modal="true" aria-labelledby="evening-title" data-qa="evening" ref={panel} tabIndex={-1}>
      <div className="evening-page">
        <header className="evening-head">
          <p>{recap.when}</p>
          <h2 id="evening-title">{recap.title}</h2>
        </header>
        <ol className="evening-rows">
          {recap.rows.map((row) => (
            <li key={row.playerId} className={row.playerId === me ? 'is-me' : undefined}>
              <span className="evening-place">{row.place}</span>
              <span className="evening-name">{row.name}</span>
              {row.net !== null && <span className={`evening-net${row.net > 0 ? ' is-pos' : ''}`}>{fmtSigned(row.net)}</span>}
            </li>
          ))}
        </ol>
        <div className="evening-told">
          {recap.best && (
            <section>
              <h3>{tournament ? 'Hand des Turniers' : 'Hand des Abends'}</h3>
              <Cards cards={recap.best.cards} />
              <p>{recap.best.sentence}</p>
            </section>
          )}
          {recap.bluff && (
            <section className="is-small" data-qa="evening-bluff">
              <Cards cards={recap.bluff.cards} />
              <p>{recap.bluff.sentence}</p>
            </section>
          )}
        </div>
        <footer className="evening-ways">
          {next && <p className="evening-asked" role="status">{next.name} hat die nächste Runde eröffnet.</p>}
          {(over || next) && button(next ? 'Zur nächsten Runde' : 'Nächste Runde mit denselben Leuten', true, () => void goOn(), 'evening-next')}
          <div className="evening-pair">
            {button(tournament ? 'Ergebnis teilen' : 'Abend teilen', false, () => void share(), 'evening-share')}
            {button('Zur Lobby', false, onLobby, 'evening-lobby')}
          </div>
          <p className="evening-help" role="status">{help && HELP[help]}</p>
        </footer>
      </div>
    </div>
  );
}
