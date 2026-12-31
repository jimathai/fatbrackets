import { Fragment, useEffect, useLayoutEffect, useState } from "react";
import type { CSSProperties } from "react";
import { stageForMatch, type MatchFocus } from "./lib/bracketFocus";

type Entry = {id?: string; seed: number; name: string; shortName: string; details: string; imageUrl: string; accentColor: string};
type Picks = Record<string, string>;
type Stage = { label: string; firstRound: number; lastRound: number; entrants: number; region: number | null };
type Match<E extends Entry> = { round: number; match: number; options: Array<E | null>; picked?: string; ready: boolean };

export function regionalStages(size: number, names: string[]): Stage[] {
  const rounds = Math.log2(size);
  if (size < 32) return [{label: "Full bracket", firstRound: 1, lastRound: rounds, entrants: size, region: null}];
  const count = size / 16;
  const regions: Stage[] = Array.from({length: count}, (_, region) => ({
    label: names[region] || `Region ${region + 1}`, firstRound: 1, lastRound: 4, entrants: 16, region
  }));
  return [...regions, {label: count === 2 ? "Championship" : count === 4 ? "Final Four" : "Final Eight", firstRound: 5, lastRound: rounds, entrants: count, region: null}];
}

function titleForRound(stage: Stage, r: number) {
  const remaining = stage.entrants / 2 ** (r - stage.firstRound);
  if (remaining === 2) return stage.region !== null ? "Regional final" : "Final";
  if (remaining === 4) return stage.region !== null ? "Regional semifinals" : "Semifinals";
  return `Round of ${remaining}`;
}

function Photo({entry}: {entry: Entry}) {
  const [failed, setFailed] = useState(false);
  const initials = entry.name.trim().split(/\s+/).slice(0, 2).map(x => Array.from(x)[0]?.toUpperCase() || "").join("");
  return <span className="regionalPhoto" style={{"--regional-accent": entry.accentColor} as CSSProperties}>
    {entry.imageUrl.trim() && !failed ? <img src={entry.imageUrl} alt="" draggable={false} onError={() => setFailed(true)}/> : <em>{initials || "?"}</em>}
  </span>;
}

export default function RegionalView<E extends Entry>({size, names, winners, participants, editable, seedLabel, onWinner, pattern, canvas, gradient, tint, surfaceText, cardText, emptyText, hoverText, selectedText, selectedColor, winnerMark, initialStage = 0, initialFocus, onStageChange}: {
  initialStage?: number; initialFocus?: MatchFocus; onStageChange?: (stage: number) => void;
  size: number; names: string[]; winners: Picks; participants: (round: number, match: number) => Array<E | null>; editable: boolean; seedLabel: (entry: E) => number | null;
  onWinner: (round: number, match: number, entry: E) => void; pattern: string; canvas: string; gradient: string; tint: number; surfaceText: string; cardText: string; emptyText: string; hoverText: string; selectedText: string; selectedColor: string; winnerMark: string;
}) {
  const stages = regionalStages(size, names);
  const startStage = Math.max(0, Math.min(initialStage, stages.length - 1));
  const start = initialFocus && stageForMatch(size, initialFocus) === startStage ? initialFocus : undefined;
  const [stageIndex, setStageIndex] = useState(startStage);
  const [mobileRound, setMobileRound] = useState(start ? start.round - stages[startStage].firstRound : 0);
  const [mobilePage, setMobilePage] = useState(() => {
    if (!start) return 0;
    const s = stages[startStage];
    const count = s.entrants / 2 ** (start.round - s.firstRound + 1);
    return Math.floor((start.match - (s.region ?? 0) * count) / 4);
  });
  const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 900px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 900px)");
    const update = () => setCompact(query.matches);
    query.addEventListener("change", update);
    update();
    return () => query.removeEventListener("change", update);
  }, []);

  const currentStageIndex = Math.min(stageIndex, stages.length - 1);
  const stage = stages[currentStageIndex];
  useLayoutEffect(() => { onStageChange?.(currentStageIndex); }, [currentStageIndex, onStageChange]);
  const rounds = Array.from({length: stage.lastRound - stage.firstRound + 1}, (_, i) => stage.firstRound + i);
  function matchesFor(s: Stage, round: number): Match<E>[] {
    const count = s.entrants / 2 ** (round - s.firstRound + 1);
    const offset = s.region !== null ? s.region * count : 0;
    return Array.from({length: count}, (_, local) => {
      const match = local + offset;
      const options = participants(round, match).map(e => e?.id && e.name.trim() ? e : null);
      const winner = winners[`${round}-${match}`];
      return {round, match, options, picked: winner && options.some(e => e?.id === winner) ? winner : undefined, ready: options.length === 2 && options.every(Boolean)};
    });
  }
  const field = rounds.map(r => matchesFor(stage, r));
  const stageMatches = field.flat();
  const pickedCount = stageMatches.filter(m => m.picked).length;
  const stageFinal = field[field.length - 1][0];
  const champion = stageFinal.options.find(e => e?.id && e.id === stageFinal.picked);
  const all = stages.flatMap((s, i) => Array.from({length: s.lastRound-s.firstRound+1}, (_, ri) => matchesFor(s,s.firstRound+ri).map((m,local) => ({m,stage:i,ri,local}))).flat());
  const globalPicked = all.filter(x => x.m.picked).length;
  // Use the same round-first order as the canvas and matchup views.
  const next = all.filter(x => x.m.ready && !x.m.picked).sort((a,b) => a.m.round-b.m.round || a.m.match-b.m.match)[0];

  function goStage(i: number) {
    setStageIndex(Math.max(0,Math.min(i,stages.length-1)));
    setMobileRound(0); setMobilePage(0);
  }
  function goRound(i: number) {
    setMobileRound(Math.max(0,Math.min(i,rounds.length-1))); setMobilePage(0);
  }
  const compactRound = Math.min(mobileRound, field.length-1);
  const roundMatches = field[compactRound];
  const pageSize = 4;
  const pageCount = Math.ceil(roundMatches.length/pageSize);
  const page = Math.min(mobilePage,pageCount-1);
  function goNextOpen() {
    if (!next) return;
    setStageIndex(next.stage); setMobileRound(next.ri); setMobilePage(Math.floor(next.local/pageSize));
  }
  function pair(m: Match<E>, local: number, positioning?: CSSProperties) {
    return <div className="regionalPair" key={m.match} style={positioning} aria-label={`Matchup ${local+1}`}>
      {m.options.map((entry, slot) => {
        const selected = !!entry?.id && entry.id === m.picked;
        if (!entry) return <div className="regionalEntry regionalEmpty" key={slot}><span className="regionalPhoto regionalUnknown">?</span><span className="regionalName">{m.round === 1 ? "Entry TBD" : "Winner TBD"}</span></div>;
        const seed = seedLabel(entry);
        const content = <><Photo key={entry.id + entry.imageUrl} entry={entry}/>{seed !== null && <span className="regionalSeed">{seed}</span>}<span className="regionalName">{entry.name}</span>{selected && <span className="regionalCheck" aria-hidden="true">✓</span>}</>;
        return editable ? <button type="button" className={`regionalEntry${selected ? " regionalPicked" : ""}`} key={slot} disabled={!m.ready} title={entry.details ? `${entry.name} — ${entry.details}` : entry.name} aria-pressed={selected} aria-label={`Select ${entry.name} as winner, round ${m.round}, matchup ${m.match + 1}`} onClick={() => onWinner(m.round,m.match,entry)}>{content}</button> :
          <div className={`regionalEntry${selected ? " regionalPicked" : ""}`} title={entry.name} key={slot}>{content}</div>;
      })}
    </div>;
  }
  const championLabel = stage.region !== null ? "Region winner" : "Champion";
  const crown = <div className={`regionalChampion${champion ? " regionalChampionReady" : ""}`}>
    {winnerMark && <span className="regionalChampionMark" aria-hidden="true">{winnerMark}</span>}
    {champion ? <><Photo key={champion.id + champion.imageUrl} entry={champion}/><small>{championLabel}</small><strong>{champion.name}</strong></> : <><span className="regionalChampionUnknown">?</span><small>{championLabel}</small><strong>To be determined</strong></>}
  </div>;

  // The fixed tree is made of equal-width columns separated by SVG connector
  // gutters. Each center is a fraction of the full board, so resizing cannot
  // shift connectors away from their corresponding matchups.
  const columns = field.length + 1;
  const treeStyle = {
    gridTemplateColumns: Array.from({length:columns},(_,i) => i === columns-1 ? "minmax(0,.92fr)" : "minmax(0,1fr) var(--regional-gap)").join(" "),
    "--regional-tree-height": `clamp(${Math.max(252,field[0].length * 48)}px, calc(100cqh - 195px), ${Math.max(252,field[0].length * 74)}px)`,
    "--regional-first-count": field[0].length,
  } as CSSProperties;
  const style = {
    "--duel-canvas": canvas, "--duel-gradient": gradient, "--duel-tint": tint/100,
    "--duel-surface-text": surfaceText, "--regional-card-text": cardText, "--regional-empty-text": emptyText,
    "--regional-selected": selectedColor, "--regional-selected-text": selectedText, "--regional-hover-text": hoverText
  } as CSSProperties;
  return <section className={`duelView regionalView duelPattern-${pattern}`} style={style} aria-label="Regional view">
    <div className="regionalBoard">
      <div className="regionalToolbar">
        <div className="regionalHeading"><small>{stage.region !== null ? "Region" : stages.length > 1 ? "Championship stage" : "Bracket"}</small><h2 aria-live="polite">{stage.label}</h2><p>{pickedCount} of {stageMatches.length} matchups selected</p></div>
        {stages.length > 1 && <div className="regionalStageNavigation">
          <button type="button" onClick={() => goStage(currentStageIndex-1)} disabled={currentStageIndex===0} aria-label="Previous region">←</button>
          <select aria-label="Choose region" value={currentStageIndex} onChange={e=>goStage(Number(e.target.value))}>{stages.map((s,i)=><option key={i} value={i}>{s.label}</option>)}</select>
          <button type="button" onClick={() => goStage(currentStageIndex+1)} disabled={currentStageIndex===stages.length-1} aria-label="Next region">→</button>
        </div>}
        {stages.length>1 && <nav className="regionalTabs" aria-label="Regions">{stages.map((s,i)=><button type="button" key={i} aria-pressed={i===currentStageIndex} onClick={()=>goStage(i)}>{s.label}</button>)}</nav>}
      </div>
      {compact ? <>
        <div className="regionalCompactNav">
          <button type="button" aria-label="Previous round" disabled={compactRound===0} onClick={()=>goRound(compactRound-1)}>←</button>
          <select aria-label="Choose round" value={compactRound} onChange={e=>goRound(Number(e.target.value))}>{rounds.map((r,i)=><option key={r} value={i}>{titleForRound(stage,r)}</option>)}</select>
          <button type="button" aria-label="Next round" disabled={compactRound===rounds.length-1} onClick={()=>goRound(compactRound+1)}>→</button>
        </div>
        <div className="regionalCompactMatches">{roundMatches.slice(page*pageSize,(page+1)*pageSize).map((m,i)=>pair(m,page*pageSize+i))}</div>
        {pageCount>1 && <div className="regionalPageNav"><button type="button" disabled={page===0} onClick={()=>setMobilePage(page-1)}>← Previous</button><span>Matchups {page*pageSize+1}–{Math.min((page+1)*pageSize,roundMatches.length)} of {roundMatches.length}</span><button type="button" disabled={page===pageCount-1} onClick={()=>setMobilePage(page+1)}>Next →</button></div>}
        {compactRound===field.length-1 && crown}
      </> : <div className="regionalTree" style={treeStyle}>
        {field.map((matches,i)=><Fragment key={rounds[i]}>
          <div className="regionalColumn"><h3>{titleForRound(stage,rounds[i])}</h3><div className="regionalColumnBody">{matches.map((m,local)=>pair(m,local,{top:`${(local+.5)/matches.length*100}%`}))}</div></div>
          <div className="regionalGutter"><span/><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {matches.map((m,j)=>{
              const start=(j+.5)/matches.length*100;
              const end=matches.length===1?50:(Math.floor(j/2)+.5)/(matches.length/2)*100;
              return <path key={m.match} d={`M 0 ${start} H 50 V ${end} H 100`} vectorEffect="non-scaling-stroke"/>;
            })}
          </svg></div>
        </Fragment>)}
        <div className="regionalColumn"><h3>{championLabel}</h3><div className="regionalColumnBody regionalCrownColumn">{crown}</div></div>
      </div>}
      <div className="regionalFooter"><div className="duelProgress"><div><span>{globalPicked} of {size-1} total matchups selected</span>{editable && next && <button type="button" onClick={goNextOpen}>Next unpicked →</button>}</div><progress aria-label="Bracket progress" value={globalPicked} max={size-1}/></div></div>
    </div>
  </section>;
}
