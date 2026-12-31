import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { MatchFocus } from "./lib/bracketFocus";

type Entry = { id?: string; seed: number; name: string; details: string; imageUrl: string; accentColor: string };
type PickMap = Record<string, string>;
type Match<E extends Entry> = { round: number; match: number; key: string; options: Array<E | null>; picked?: string; ready: boolean };

export function roundTitle(size: number, round: number) {
  const remaining = size / 2 ** (round - 1);
  return remaining === 2 ? "Final" : remaining === 4 ? "Semifinals" : remaining === 8 ? "Quarterfinals" : `Round of ${remaining}`;
}

export function nextOpenIndex<E extends Entry>(matches: Match<E>[], after = -1) {
  const next = matches.findIndex((m, i) => i > after && m.ready && !m.picked);
  return next >= 0 ? next : matches.findIndex(m => m.ready && !m.picked);
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]?.toUpperCase() ?? "").join("") || "?";
}

function EntryPhoto({ entry }: { entry: Entry }) {
  const [failed, setFailed] = useState(false);
  const src = entry.imageUrl.trim();
  const fallback = !src || failed;
  return <div className={`duelPhoto${fallback ? " duelFallback" : ""}`} style={{ "--entry-accent": entry.accentColor } as CSSProperties}>
    {fallback ? <div className="duelFallbackArt" aria-hidden="true">
      <div className="duelFallbackSlashes"><i/><i/><i/></div>
      <div className="duelFallbackMedallion"><span>{initials(entry.name)}</span></div>
      <div className="duelFallbackBrand"><i/><i/><i/></div>
    </div> : <img src={src} alt="" draggable={false} onError={() => setFailed(true)} />}
  </div>;
}

export default function MatchupView<E extends Entry>({ size, winners, participants, editable, seedLabel, regions, onWinner, pattern, canvas, gradient, tint, selectedColor, selectedText, cardText, emptyText, surfaceText, hoverText, winnerMark, initialFocus, onFocusChange }: {
  initialFocus?: MatchFocus; onFocusChange?: (focus: MatchFocus) => void;
  size: number; winners: PickMap; participants: (round: number, match: number) => Array<E | null>;
  editable: boolean; seedLabel: (entry: E) => number | null; regions: string[]; onWinner: (round: number, match: number, entry: E) => void;
  pattern: string; canvas: string; gradient: string; tint: number; selectedColor: string; selectedText: string; cardText: string; emptyText: string; surfaceText: string; hoverText: string; winnerMark: string;
}) {
  const rounds = Math.log2(size);
  const matches: Match<E>[] = [];
  for (let round = 1; round <= rounds; round++) {
    for (let match = 0; match < size / 2 ** round; match++) {
      const key = `${round}-${match}`;
      const options = participants(round, match).map(entry => entry?.name.trim() && entry.id ? entry : null);
      const ready = options.length === 2 && options.every(Boolean);
      const picked = options.some(entry => entry?.id && entry.id === winners[key]) ? winners[key] : undefined;
      matches.push({ round, match, key, options, picked, ready });
    }
  }
  const firstOpen = nextOpenIndex(matches);
  const completed = matches.filter(m => m.picked).length;
  const [index, setIndex] = useState(() => {
    const requested = initialFocus ? matches.findIndex(m => m.round === initialFocus.round && m.match === initialFocus.match) : -1;
    return requested >= 0 ? requested : editable && firstOpen >= 0 ? firstOpen : completed === matches.length ? matches.length - 1 : 0;
  });
  const pending = useRef<{ key: string; id: string; index: number } | null>(null);
  const currentIndex = Math.min(index, matches.length - 1);
  const current = matches[currentIndex];
  const champion = matches[matches.length - 1]?.options.find(e => e?.id === matches[matches.length - 1].picked && !!e?.id);
  const regionIndex = size >= 32 && current.round <= 4 ? Math.floor(current.match / (16 / 2 ** current.round)) : -1;

  useLayoutEffect(() => {
    onFocusChange?.({ round: current.round, match: current.match });
  }, [current.round, current.match, onFocusChange]);

  // Advance only after the shared winner state reflects the click. This also
  // picks up newly unlocked matchups and downstream invalidation from App.
  useEffect(() => {
    const click = pending.current;
    if (!click) return;
    if (winners[click.key] !== click.id) { pending.current = null; return; }
    pending.current = null;
    const next = nextOpenIndex(matches, click.index);
    if (next >= 0) setIndex(next);
    else if (completed === matches.length) setIndex(matches.length - 1);
  }, [winners, matches, completed]);

  function navigate(next: number) {
    pending.current = null;
    setIndex(Math.max(0, Math.min(matches.length - 1, next)));
  }
  function select(entry: E) {
    if (!editable || !current.ready || !entry.id) return;
    pending.current = { key: current.key, id: entry.id, index: currentIndex };
    onWinner(current.round, current.match, entry);
  }
  const viewStyle = {
    "--duel-canvas": canvas, "--duel-gradient": gradient, "--duel-tint": tint / 100,
    "--duel-selected": selectedColor, "--duel-selected-text": selectedText, "--duel-card-text": cardText, "--duel-empty-text": emptyText,
    "--duel-surface-text": surfaceText, "--duel-hover-text": hoverText,
  } as CSSProperties;
  const complete = completed === matches.length;

  return <section className={`duelView duelPattern-${pattern}`} style={viewStyle} aria-label="Matchup view">
    <div className="duelBoard">
      <div className="duelTop">
        <div><p className="duelKicker">{roundTitle(size, current.round)}{regionIndex >= 0 ? ` · ${regions[regionIndex] || `Region ${regionIndex + 1}`}` : ""}</p>
          <h2 aria-live="polite">Matchup {current.match + 1} <span>of {size / 2 ** current.round}</span></h2></div>
        <div className="duelJump">
          <label><span>Round</span><select aria-label="Round" value={current.round} onChange={e => navigate(matches.findIndex(m => m.round === Number(e.target.value)))}>
            {Array.from({ length: rounds }, (_, i) => <option key={i} value={i + 1}>{roundTitle(size, i + 1)}</option>)}
          </select></label>
          <label><span>Matchup</span><select aria-label="Matchup" value={current.match} onChange={e => navigate(matches.findIndex(m => m.round === current.round && m.match === Number(e.target.value)))}>
            {matches.filter(m => m.round === current.round).map(m => <option value={m.match} key={m.key}>{m.match + 1}{m.picked ? " · Picked" : !m.ready ? " · Pending" : ""}</option>)}
          </select></label>
        </div>
      </div>
      <div className="duelArena">
        {current.options.map((entry, slot) => {
          const selected = !!entry?.id && entry.id === current.picked;
          const seed = entry ? seedLabel(entry) : null;
          return <article key={slot} className={`duelEntry ${selected ? "isPicked" : ""} ${entry ? "" : "isEmpty"}`}>
            {entry ? <>
              <EntryPhoto key={entry.imageUrl + entry.id} entry={entry}/>
              <div className="duelEntryCopy">{seed !== null && <span className="duelSeed">Seed {seed}</span>}
                <h3>{entry.name}</h3>{entry.details && <p>{entry.details}</p>}
              </div>
              {editable && <button type="button" className="duelChoose" disabled={!current.ready} aria-pressed={selected} aria-label={`Select ${entry.name} as winner`} onClick={() => select(entry)}>{selected ? "✓ Selected" : "Select winner"}</button>}
              {!editable && selected && <div className="duelPickedLabel">✓ Winner</div>}
            </> : <><div className="duelPhoto duelPlaceholder">?</div><div className="duelEntryCopy"><h3>{current.round === 1 ? "Entry TBD" : "Winner TBD"}</h3><p>{current.round === 1 ? "Awaiting entry" : "Complete the previous matchup"}</p></div></>}
          </article>;
        })}
        <span className="duelVersus" aria-hidden="true">VS</span>
      </div>
      {complete && champion && <div className="duelChampion" role="status">{winnerMark && <span aria-hidden="true">{winnerMark}</span>} <div><small>Champion</small><strong>{champion.name}</strong></div></div>}
      <div className="duelBottom">
        <div className="duelNavigation">
          <button type="button" disabled={currentIndex === 0} onClick={() => navigate(currentIndex - 1)} aria-label="Previous matchup">← <span>Previous</span></button>
          <span className="duelPosition">{currentIndex + 1} / {matches.length}</span>
          <button type="button" disabled={currentIndex === matches.length - 1} onClick={() => navigate(currentIndex + 1)} aria-label="Next matchup"><span>Next</span> →</button>
        </div>
        <div className="duelProgress"><div><span>{completed} of {matches.length} matchups selected</span>{editable && firstOpen >= 0 && <button type="button" onClick={() => navigate(firstOpen)}>Next unpicked ↗</button>}</div>
          <progress aria-label="Bracket progress" value={completed} max={matches.length}/></div>
      </div>
    </div>
  </section>;
}
