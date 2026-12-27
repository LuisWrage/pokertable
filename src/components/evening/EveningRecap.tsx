import { useRef, useState, type CSSProperties } from 'react';
import type { CardCode } from '../../../shared/types/protocol';
import { fmtSigned } from '../../../shared/utils/format';
import { useSuitColors } from '../../cosmetics/suitColors';
import { eveningPicture } from '../../evening/picture';
import type { Recap } from '../../evening/recap';
import { useDialog } from '../../hooks/useDialog';
import { sharePicture } from '../../utils/shareLink';
import CardFace from '../common/CardFace';
import Qty from '../lobby/Qty';
import { germanCardName } from '../hud/handReadoutText';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';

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
  failed: 'Das Bild ließ sich nicht zeichnen. Versuch es noch einmal.',
  closed: 'Die nächste Runde ließ sich nicht öffnen. Prüfe deine Verbindung und versuch es noch einmal.',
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
      setHelp('closed');
      setBusy(null);
    });
  };
  const goesOn = over || !!next;
  const [first] = recap.rows;
  const won = first?.net && first.net > 0 ? first.net : null;
  const own = recap.rows.find((r) => r.playerId === me);
  /** Said beside the winner: how it went for whoever reads this. */
  const mine = !own || own.place === 1 ? null
    : own.net !== null ? <>Du: <span className={`num${own.net > 0 ? ' is-pos' : own.net < 0 ? ' is-neg' : ''}`}>{fmtSigned(own.net)}</span></>
      : own.place !== null ? `Du: Platz ${own.place}` : null;

  return (
    <div className="evening" role="dialog" aria-modal="true" aria-labelledby="evening-title" data-qa="evening" ref={panel} tabIndex={-1}>
      <main className="evening-page">
        <div className="evening-read">
          <div className="evening-result">
            <header className="evening-head">
              <p>{recap.when}</p>
              <h1 id="evening-title">{recap.title}</h1>
              {won !== null && <Qty className="evening-won" value={fmtSigned(won)} unit="Chips" tone="good" size="xl" />}
              {mine && <p className="evening-mine" data-qa="evening-mine">{mine}</p>}
            </header>
            <ol className="evening-rows">
              {recap.rows.map((row, i) => (
                <li key={row.playerId} className={`ui-row${row.playerId === me ? ' is-own on-ivory' : ''}`} style={{ '--at': i } as CSSProperties}>
                  <span className="evening-place num">{row.place}</span>
                  <Avatar name={row.name} size={32} />
                  <span className="ui-row-text">
                    <span className="ui-row-name">{row.name}</span>
                  </span>
                  {row.net !== null && <span className={`evening-net num${row.net > 0 ? ' is-pos' : row.net < 0 ? ' is-neg' : ''}`}>{fmtSigned(row.net)}</span>}
                </li>
              ))}
            </ol>
          </div>
          <div className="evening-told">
            {recap.best && (
              <section>
                <h2 className="ui-subheading">{tournament ? 'Hand des Turniers' : 'Hand des Abends'}</h2>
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
        </div>
        <footer className="evening-ways">
          {next && <p className="evening-asked" role="status">{next.name} hat die nächste Runde eröffnet.</p>}
          {goesOn && (
            <Button kind="main" size="l" wide data-qa="evening-next" disabled={busy === 'share'} loading={busy === 'next'} onClick={() => void goOn()}>
              {next ? 'Zur nächsten Runde' : 'Nächste Runde mit denselben Leuten'}
            </Button>
          )}
          <div className="ui-actions">
            <Button kind="quiet" size="l" data-qa="evening-lobby" disabled={busy === 'next'} onClick={onLobby}>
              Zur Lobby
            </Button>
            <Button kind={goesOn ? 'side' : 'main'} size="l" icon="share" data-qa="evening-share" disabled={busy === 'next'} loading={busy === 'share'} onClick={() => void share()}>
              {tournament ? 'Ergebnis teilen' : 'Abend teilen'}
            </Button>
          </div>
          <p className="evening-help" role="status">{help && HELP[help]}</p>
        </footer>
      </main>
    </div>
  );
}
