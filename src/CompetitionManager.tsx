import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { supabase } from "./lib/supabase";

type Mode = "prediction" | "community" | "hybrid";
type Status = "draft" | "registration" | "live" | "completed" | "cancelled";
type Competition = {
  id: string; owner_id: string; name: string; description: string; source_name: string; source_bracket_id?: string | null;
  size: number; mode: Mode; visibility: "public" | "unlisted"; status: Status; current_round: number; prediction_count?: number; joined_by_me?: boolean;
};
type Entry = { seed: number; name: string; details: string | null; image_url: string | null };
type Picks = Record<string, number>;
export type CompetitionCanvasProps = {
  id: string; name: string; size: number; entries: Entry[]; order: number[]; winners: Picks;
  highlights?: Picks; canSelect?: (round: number, match: number) => boolean; onSelect?: (round: number, match: number, seed: number) => void;
};
type Result = { round_number: number; match_number: number; seed: number; first_votes: number; second_votes: number; method: string };
type Detail = {
  competition: Competition; entries: Entry[]; order: number[]; results: Result[]; my_picks: Picks | null; my_votes: Picks;
  leaderboard: { user_id: string; name: string; score: number; correct: number }[];
  prediction_count: number; voter_count: number;
};
type Source = { id: string; name: string; bracket_size: number; visibility: string };
const modes: Record<Mode, { name: string; explanation: string }> = {
  prediction: { name: "Prediction", explanation: "Players predict every winner. The host records the official results." },
  community: { name: "Community vote", explanation: "The most votes advance. Ties and matchups with no votes use a coin flip." },
  hybrid: { name: "Hybrid", explanation: "Votes set the odds. A 70/30 vote means a 70/30 chance of advancing. Ties or no votes are 50/50." },
};
const statuses: Record<Status, string> = { draft: "Draft", registration: "Predictions open", live: "Live", completed: "Completed", cancelled: "Cancelled" };
const key = (round: number, match: number) => round + "-" + match;
function sides(order: number[], round: number, match: number, picks: Picks): [number | undefined, number | undefined] {
  return round === 1 ? [order[match * 2], order[match * 2 + 1]] : [picks[key(round - 1, match * 2)], picks[key(round - 1, match * 2 + 1)]];
}
function updatePick(order: number[], picks: Picks, round: number, match: number, seed: number) {
  const next = { ...picks, [key(round, match)]: seed };
  for (let r = round + 1; r <= Math.log2(order.length); r++) {
    for (let m = 0; m < order.length / 2 ** r; m++) {
      const k = key(r, m);
      if (!sides(order, r, m, next).includes(next[k])) delete next[k];
    }
  }
  return next;
}
async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}
function Photo({ entry }: { entry?: Entry }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [entry?.image_url]);
  return <span className="compPhoto">{entry?.image_url && !failed ? <img src={entry.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : (entry?.name || "?").split(/\s+/).slice(0, 2).map(s => s[0]).join("").toUpperCase()}</span>;
}
function roundName(size: number, r: number) {
  const n = size / 2 ** (r - 1);
  return n === 2 ? "Final" : n === 4 ? "Semifinals" : n === 8 ? "Quarterfinals" : "Round of " + n;
}

export function CompetitionDiscovery({userId,onOpen,onBrowse}:{userId:string|null;onOpen:(id:string)=>void;onBrowse:()=>void}) {
  const [rows,setRows]=useState<Competition[]>([]);
  const [loading,setLoading]=useState(true);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let alive=true;
    setLoading(true);setFailed(false);setRows([]);
    void rpc<Competition[]>("competition_list").then(data=>{if(alive)setRows((data??[]).filter(c=>c.visibility==="public"&&["registration","live","completed"].includes(c.status)));}).catch(()=>{if(alive)setFailed(true);}).finally(()=>{if(alive)setLoading(false);});
    return ()=>{alive=false;};
  },[userId]);
  const groups=[{status:"live",title:"Live competitions"},{status:"registration",title:"Accepting predictions"},{status:"completed",title:"Completed competitions"}];
  return <section className="exploreActivity"><div className="compSectionHeader"><div><h2>Competitions</h2><p>Find a competition to join or follow.</p></div><button className="compSecondary" onClick={onBrowse}>All competitions →</button></div>
    {loading?<p className="activityEmpty">Loading competitions…</p>:failed?<p className="activityEmpty">Competitions are temporarily unavailable.</p>:!rows.length?<p className="activityEmpty">No public competitions yet.</p>:groups.map(group=>{
      const items=rows.filter(c=>c.status===group.status).slice(0,3);if(!items.length)return null;
      return <div className="activityGroup" key={group.status}><h3>{group.title}</h3><div className="activityGrid">{items.map(c=><button className="activityCard" key={c.id} onClick={()=>onOpen(c.id)}><span className={"compStatus "+c.status}>{statuses[c.status]}</span><b>{c.name}</b><span>{modes[c.mode].name} · {c.size} entries · {c.prediction_count??0} predictions</span><strong>{c.status==="registration"?"Make predictions":c.status==="live"?"View competition":"View results"} →</strong></button>)}</div></div>;
    })}
  </section>;
}

export default function CompetitionManager({ userId, initialId, initialSource, initialCreate, renderCanvas, onDetailChange, onSignIn, onOpenSource }: {
  userId: string | null; initialId: string | null; initialSource: string | null; initialCreate: boolean; renderCanvas: (props: CompetitionCanvasProps) => ReactNode; onDetailChange: (id:string|null)=>void; onSignIn: () => void;
  onOpenSource: (id: string) => void;
}) {
  const [id, setId] = useState(initialId);
  const [creating, setCreating] = useState(initialCreate || Boolean(initialSource));
  const [list, setList] = useState<Competition[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [source, setSource] = useState(initialSource || "");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [mode, setMode] = useState<Mode>("hybrid");
  const [visibility, setVisibility] = useState<"public" | "unlisted">("unlisted");
  const [filter, setFilter] = useState<"discover" | "entries" | "hosting" | "completed">(initialCreate?"hosting":"discover");
  const [query, setQuery] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [picks, setPicks] = useState<Picks>({});
  const [decisions, setDecisions] = useState<Picks>({});
  const [predictionRound, setPredictionRound] = useState(1);
  const [resultRound, setResultRound] = useState(1);
  const [tab, setTab] = useState<"overview" | "bracket" | "leaderboard" | "manage">("overview");
  const [bracketView,setBracketView]=useState<"play"|"results">("play");
  const [layout,setLayout]=useState<"rounds"|"canvas">("rounds");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const request = useRef(0);
  const actionPending = useRef(false);

  useEffect(() => {
    if (!userId) { setSources([]); setFilter(f=>f==="entries"||f==="hosting"?"discover":f); return; }
    let alive = true;
    void supabase.from("tournaments").select("id,name,bracket_size,visibility").eq("owner_id",userId).order("updated_at",{ascending:false}).then(({data,error}) => {
      if (!alive) return;
      if (error) { setError(error.message); return; }
      const rows = (data ?? []) as Source[];
      setSources(rows);
      if (initialSource) setName(rows.find(s => s.id === initialSource)?.name || "");
    });
    return () => { alive = false; };
  }, [userId, initialSource]);

  async function loadList() {
    const token = ++request.current;
    setLoading(true); setError("");
    try {
      const rows = await rpc<Competition[]>("competition_list");
      if (token === request.current) setList(rows);
    } catch (e) { if (token === request.current) setError(String((e as Error).message)); }
    finally { if (token === request.current) setLoading(false); }
  }

  async function loadDetail(target: string, reset = false, keepPicks = false) {
    const token = ++request.current;
    setLoading(true); setError("");
    if (reset) { setDetail(null); setPicks({}); setDecisions({}); setPredictionRound(1); setTab("overview"); setBracketView("play"); }
    try {
      const data = await rpc<Detail>("competition_get",{p_id:target});
      if (token !== request.current) return;
      setDetail(data);
      if (!keepPicks) setPicks(data.my_picks ?? {});
      setDecisions(current => !reset && data.competition.current_round === detail?.competition.current_round ? current : {});
      setResultRound(Math.max(1,data.competition.current_round));
      if (reset && data.competition.status === "completed") setBracketView("results");
    } catch (e) { if (token === request.current) { setDetail(null); setError((e as Error).message); } }
    finally { if (token === request.current) setLoading(false); }
  }

  useEffect(() => {
    onDetailChange(id);
    setNotice("");
    if (id) void loadDetail(id,true); else { setDetail(null); void loadList(); }
    return () => { ++request.current; };
    // id changes are the navigation boundary. Mutations refresh explicitly.
  }, [id, userId]);

  async function act(work: () => Promise<void>) {
    if (actionPending.current) return;
    actionPending.current = true; setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (e) { setError((e as Error).message || "Something went wrong."); }
    finally { actionPending.current = false; setBusy(false); }
  }
  function backToList() { setCreating(false); setId(null); setNotice(""); }
  const c = detail?.competition;
  const isHost = Boolean(userId && c?.owner_id === userId);
  const dirty = JSON.stringify(picks) !== JSON.stringify(detail?.my_picks ?? {});
  async function control(action: string, prompt: string) {
    if (!c || !window.confirm(prompt)) return;
    await act(async () => {
      await rpc("competition_control",{p_id:c.id,p_action:action,p_round:c.current_round,p_winners:decisions});
      setDecisions({});
      if (action === "delete") { backToList(); return; }
      await loadDetail(c.id);
      setNotice(action === "resolve" ? "Round finalized. Results and scores updated." : "Competition updated.");
    });
  }
  async function create() {
    if (!userId) return onSignIn();
    if (!source || !name.trim()) return setError("Choose a source bracket and enter a competition name.");
    await act(async () => {
      const created = await rpc<string>("competition_create",{p_bracket:source,p_name:name.trim(),p_description:description.trim(),p_mode:mode,p_visibility:visibility});
      setCreating(false); setFilter("hosting"); setId(created);
    });
  }
  async function share() {
    if (!c) return;
    const url = new URL(window.location.pathname,window.location.origin);
    url.searchParams.set("competition",c.id);
    try { await navigator.clipboard.writeText(url.toString()); setNotice("Competition link copied."); }
    catch { window.prompt("Copy the competition link",url.toString()); }
  }
  function navigateOut() {
    if (c?.status === "registration" && dirty && !window.confirm("Leave without submitting your changed predictions?")) return;
    backToList();
  }

  const renderError = error && <div className="compAlert error" role="alert">{error}</div>;
  const renderNotice = notice && <div className="compAlert" role="status">{notice}</div>;

  const visibleList = list.filter(t => {
    const inTab = filter==="hosting" ? t.owner_id===userId : filter==="entries" ? t.joined_by_me===true : filter==="completed" ? t.status==="completed" : t.visibility==="public" && ["registration","live"].includes(t.status);
    return inTab && [t.name,t.source_name,t.description].some(s=>s.toLowerCase().includes(query.toLowerCase()));
  });
  if (!id) return <div className="workspace compPage">
    <section className="compHero"><div><small>FATBRACKETS LIVE</small><h1>Competitions</h1><p>Predict the winners, vote for your favorites, and climb the leaderboard.</p></div>
      <button className="compPrimary" onClick={() => userId ? setCreating(true) : onSignIn()} disabled={busy}>＋ Create competition</button></section>
    {renderError}
    {creating && <section className="compPanel compCreate"><div className="compSectionHeader"><div><h2>Create a competition</h2><p>Uses a snapshot of your saved bracket. Results never change the original.</p></div><button className="compSecondary" onClick={() => setCreating(false)} disabled={busy}>Cancel</button></div>
      {!userId ? <button className="compPrimary" onClick={onSignIn}>Sign in to create</button> : <>
      <div className="compFormGrid">
        <label>Source bracket<select value={source} onChange={e => { setSource(e.target.value); setName(sources.find(s => s.id===e.target.value)?.name || ""); }}><option value="">Choose one of your brackets</option>{sources.map(t => <option key={t.id} value={t.id}>{t.name} · {t.bracket_size} entries</option>)}</select></label>
        <label>Competition name<input value={name} maxLength={100} onChange={e=>setName(e.target.value)} placeholder="e.g. Best TV Dad — Fan Championship" /></label>
        <label>Visibility<select value={visibility} onChange={e=>setVisibility(e.target.value as typeof visibility)}><option value="unlisted">Unlisted — anyone with the link</option><option value="public">Public — discoverable in Competitions</option></select></label>
        <label>Description (optional)<textarea value={description} maxLength={1000} onChange={e=>setDescription(e.target.value)} rows={2} /></label>
      </div>
      <h3>How are winners decided?</h3><div className="compModes">{(Object.keys(modes) as Mode[]).map(m => <button key={m} className={mode===m?"chosen":""} onClick={()=>setMode(m)} aria-pressed={mode===m}><b>{modes[m].name}</b><span>{modes[m].explanation}</span></button>)}</div>
      <p className="compNote">All modes allow full-bracket predictions before the host starts round one. {sources.find(s=>s.id===source)?.visibility==="private" && "Your source is private; publishing this competition shares its copied entries and images."}</p>
      <button className="compPrimary" disabled={busy || !source || !name.trim()} onClick={create}>{busy?"Creating…":"Create draft"}</button>
      </>}
    </section>}
    <div className="compListToolbar"><div className="compTabs"><button className={filter==="discover"?"active":""} onClick={()=>setFilter("discover")}>Discover</button>{userId&&<><button className={filter==="entries"?"active":""} onClick={()=>setFilter("entries")}>My Entries</button><button className={filter==="hosting"?"active":""} onClick={()=>setFilter("hosting")}>I’m Hosting</button></>}<button className={filter==="completed"?"active":""} onClick={()=>setFilter("completed")}>Completed</button></div><input aria-label="Search competitions" placeholder="Search competitions" value={query} onChange={e=>setQuery(e.target.value)} /><button className="compSecondary" onClick={loadList} disabled={loading || busy}>Refresh</button></div>
    {loading ? <div className="compPanel">Loading competitions…</div> : <div className="compGrid">{visibleList.map(t=><article key={t.id} className="compPanel compTile"><div className="compMeta"><span className={"compStatus "+t.status}>{statuses[t.status]}</span><span>{t.owner_id===userId?"Your competition":modes[t.mode].name}</span></div><h2>{t.name}</h2><p>{t.description || modes[t.mode].explanation}</p><div className="compTileStats"><span><b>{t.size}</b> entries</span><span><b>{t.prediction_count??0}</b> predictions</span><span>{t.visibility}</span></div><button className="compPrimary" onClick={()=>setId(t.id)}>{t.owner_id===userId?"Manage competition":"Open competition"} →</button></article>)}</div>}
    {!loading && !visibleList.length && <div className="compPanel compEmpty">{error?"Could not load competitions.":filter==="entries"?(list.some(t=>t.joined_by_me===undefined)?"Run the competition-navigation.sql update to enable My Entries.":"Your submitted predictions and votes will appear here."):filter==="hosting"?"You haven’t hosted a competition yet.":filter==="completed"?"No completed competitions found.":"No public competitions are open right now."}</div>}
  </div>;

  if (!c || !detail) return <div className="workspace compPage"><button className="compSecondary" onClick={backToList}>← Competitions</button>{renderError}<div className="compPanel">{loading?"Loading competition…":"Competition unavailable."}</div></div>;

  const entries = new Map(detail.entries.map(e=>[e.seed,e]));
  const actual: Picks = Object.fromEntries(detail.results.map(r=>[key(r.round_number,r.match_number),r.seed]));
  const resultByKey = new Map(detail.results.map(r=>[key(r.round_number,r.match_number),r]));
  const rounds = Math.log2(c.size);
  const champion = entries.get(actual[key(rounds,0)]);
  const canPredict = c.status==="registration" && !(isHost && c.mode==="prediction");
  const manual = c.mode==="prediction" && isHost && c.status==="live";
  const round = c.current_round;

  function roundTabs(current: number,set: (r: number)=>void) {
    return <div className="compRoundTabs" aria-label="Rounds">{Array.from({length:rounds},(_,i)=>i+1).map(r=><button key={r} className={current===r?"active":""} onClick={()=>set(r)} aria-pressed={current===r}>{roundName(c!.size,r)}</button>)}</div>;
  }
  function actionable(kind:"predict"|"live"|"result",r:number,m:number) {
    const pair=sides(detail!.order,r,m,kind==="predict"?picks:actual);
    return !busy&&!loading&&pair.every(x=>x!==undefined)&&(kind==="predict"?canPredict:kind==="live"&&(manual||c!.mode!=="prediction")&&c!.status==="live"&&r===round);
  }
  function choose(kind:"predict"|"live"|"result",r:number,m:number,seed:number) {
    if(!actionable(kind,r,m))return;
    if(!userId)return onSignIn();
    if(kind==="predict")setPicks(old=>updatePick(detail!.order,old,r,m,seed));
    else if(manual)setDecisions(old=>({...old,[key(r,m)]:seed}));
    else void act(async()=>{await rpc("competition_vote",{p_id:c!.id,p_round:r,p_match:m,p_seed:seed});await loadDetail(c!.id);setNotice("Vote recorded.");});
  }
  function field(kind:"predict"|"live"|"result",r:number) {
    if(layout==="rounds") return matches(r,kind);
    return renderCanvas({id:c!.id,name:c!.name,size:c!.size,entries:detail!.entries,order:detail!.order,winners:kind==="predict"?picks:actual,highlights:kind==="live"?{...actual,...(manual?decisions:detail!.my_votes)}:undefined,canSelect:(round,match)=>actionable(kind,round,match),onSelect:(round,match,seed)=>choose(kind,round,match,seed)});
  }
  function matches(r: number, kind: "predict"|"live"|"result") {
    return <div className="compMatchGrid">{Array.from({length:c!.size/2**r},(_,m)=>{
      const k = key(r,m), result = resultByKey.get(k);
      const pair = sides(detail!.order,r,m,kind==="predict"?picks:actual);
      const chosen = kind==="predict"?picks[k]:kind==="live"?(manual?decisions[k]:detail!.my_votes[k]):result?.seed;
      return <article className="compMatch" key={k}><div className="compMatchLabel"><b>Matchup {m+1}</b>{result && <span>{result.method==="coin_flip"?"Coin flip":result.method==="weighted_random"?"Weighted draw":result.method==="majority"?"Majority vote":"Host result"}</span>}</div>{pair.map((s,i)=>{
        const entry = s===undefined?undefined:entries.get(s);
        const disabled = !entry || !actionable(kind,r,m);
        return <button className={"compEntry "+(s!==undefined&&chosen===s?"chosen":"")} key={i} disabled={disabled} aria-pressed={s!==undefined&&chosen===s} onClick={()=>{if(entry)choose(kind,r,m,entry.seed);}}><Photo entry={entry}/><span><b>{entry?.name || "To be determined"}</b>{entry?.details&&<small>{entry.details}</small>}</span>{result&&c!.mode!=="prediction"&&<strong>{i===0?result.first_votes:result.second_votes} votes</strong>}{s!==undefined&&s===chosen&&<em>✓</em>}</button>;
      })}</article>;
    })}</div>;
  }

  return <div className="workspace compPage">
    <button className="compSecondary" onClick={navigateOut} disabled={busy}>← Competitions</button>
    <section className="compHero compDetailHero"><div><div className="compMeta"><span className={"compStatus "+c.status}>{statuses[c.status]}</span><span>{modes[c.mode].name} · {c.size} entries · {c.visibility}</span></div><h1>{c.name}</h1><p>{c.description || modes[c.mode].explanation}</p><small>From {c.source_name}{isHost&&c.source_bracket_id&&<> · <button className="compLink" onClick={()=>onOpenSource(c.source_bracket_id!)}>Original bracket ↗</button></>}</small></div><div className="compHeroActions">{c.status!=="draft"&&<button className="compPrimary" onClick={share}>Copy share link</button>}<button className="compSecondary" disabled={busy||loading} onClick={()=>{if(!dirty||c.status!=="registration"||window.confirm("Refresh and discard unsaved predictions?")) void loadDetail(c.id);}}>Refresh</button></div></section>
    {renderError}{renderNotice}
    <div className="compStats"><div><small>Prediction entries</small><b>{detail.prediction_count}</b></div><div><small>Round</small><b>{round?round+"/"+rounds:"Not started"}</b></div><div><small>{champion?"Champion":c.mode==="prediction"?"Scoring":"Round voters"}</small><b>{champion?.name??(c.mode==="prediction"?"1 · 2 · 4…":detail.voter_count)}</b></div></div>
    <div className="compTabs compDetailTabs">{(["overview","bracket","leaderboard",...(isHost?["manage"]:[])] as ("overview"|"bracket"|"leaderboard"|"manage")[]).map(t=><button key={t} className={tab===t?"active":""} onClick={()=>setTab(t)}>{t==="leaderboard"?"Leaderboard":t==="manage"?"Manage":t==="bracket"?"Bracket":"Overview"}</button>)}</div>
    {tab==="overview"&&<section className="compPanel compOverview"><div><h2>{c.status==="registration"?"Predictions are open":c.status==="live"?"Round "+round+" is live":c.status==="draft"?"Ready to launch":c.status==="completed"?"Competition complete":"Competition cancelled"}</h2><p>{modes[c.mode].explanation}</p><p>Correct predictions earn 1 point in round one, doubling each round. Predictions lock when the host starts the competition.</p>{champion&&<div className="compChampion"><Photo entry={champion}/><div><small>CHAMPION</small><h2>{champion.name}</h2></div></div>}</div><div className="compHostActions"><button className="compPrimary" onClick={()=>{setBracketView(c.status==="completed"||c.status==="cancelled"?"results":"play");setTab("bracket");}}>{c.status==="registration"?"Make predictions":c.status==="live"?"Open current round":"View bracket"} →</button>{isHost&&<button className="compSecondary" onClick={()=>setTab("manage")}>Host controls</button>}</div></section>}
    {tab==="manage"&&isHost&&<section className="compPanel compHost"><div><h2>Host controls</h2><p>{c.status==="draft"?"Review the field before opening predictions.":c.status==="registration"?"Start when everyone has entered. Predictions lock permanently.":c.status==="live"?"Finalize the entire round to advance the winners. Results cannot be redrawn.":"This competition is closed."}</p></div><div className="compHostActions">
    {c.status==="draft"&&<><button className="compPrimary" disabled={busy||loading} onClick={()=>control("open","Open predictions and share this snapshot with participants?")}>Open predictions</button><button className="compDanger" disabled={busy||loading} onClick={()=>control("delete","Permanently delete this draft competition?")}>Delete draft</button></>}
    {c.status==="registration"&&<button className="compPrimary" disabled={busy||loading} onClick={()=>control("start","Lock all predictions and start round one? This cannot be undone.")}>Lock & start competition</button>}
    {manual&&<button className="compSecondary" onClick={()=>{setBracketView("play");setTab("bracket");}}>Select winners</button>}
    {c.status==="live"&&<button className="compPrimary" disabled={busy||loading||(manual&&Object.keys(decisions).length!==c.size/2**round)} onClick={()=>control("resolve",manual?"Finalize these winners? They cannot be changed.":"Close voting and resolve every matchup in this round? Ties or no votes use a coin flip. Results cannot be redrawn.")}>Finalize {roundName(c.size,round)}</button>}
    {(c.status==="registration"||c.status==="live")&&<button className="compDanger" disabled={busy||loading} onClick={()=>control("cancel","Cancel this competition permanently? Existing results stay visible.")}>Cancel competition</button>}
    </div></section>}

    {tab==="bracket"&&<div className="compBracketToolbar"><div className="compTabs"><button className={bracketView==="play"?"active":""} onClick={()=>setBracketView("play")}>{c.status==="registration"?"Predictions":c.status==="live"?"Current round":"Field"}</button><button className={bracketView==="results"?"active":""} onClick={()=>setBracketView("results")}>Official results</button></div><div className="compTabs"><button className={layout==="rounds"?"active":""} onClick={()=>setLayout("rounds")}>Round cards</button><button className={layout==="canvas"?"active":""} onClick={()=>setLayout("canvas")}>Interactive bracket</button></div></div>}
    {tab==="bracket"&&bracketView==="play"&&<section className="compPanel">
      {c.status==="registration"?<><div className="compSectionHeader"><div><h2>Predict the entire bracket</h2><p>{isHost&&c.mode==="prediction"?"As host, you decide results and cannot enter your own prediction pool.":!userId?"Sign in to make predictions.":"Choose a winner in each matchup before the host starts the competition."}</p></div>{!userId?<button className="compPrimary" onClick={onSignIn}>Sign in</button>:canPredict&&<button className="compPrimary" disabled={busy||loading||Object.keys(picks).length!==c.size-1} onClick={()=>act(async()=>{await rpc("competition_submit",{p_id:c.id,p_picks:picks});await loadDetail(c.id);setNotice("Predictions submitted. You can revise them until the competition starts.");})}>{dirty||!detail.my_picks?"Submit predictions":"Submitted ✓"}</button>}</div>
      <div className="compProgress"><span>{Object.keys(picks).length} / {c.size-1} matchups selected {dirty?"· Unsaved":detail.my_picks?"· Submitted":""}</span><progress value={Object.keys(picks).length} max={c.size-1}/></div>{layout==="rounds"&&roundTabs(predictionRound,setPredictionRound)}{field("predict",predictionRound)}{layout==="rounds"&&<div className="compRoundFooter"><button className="compSecondary" disabled={predictionRound===1} onClick={()=>setPredictionRound(r=>r-1)}>← Previous round</button><button className="compSecondary" disabled={predictionRound===rounds} onClick={()=>setPredictionRound(r=>r+1)}>Next round →</button></div>}</>:
      c.status==="live"?<><div className="compSectionHeader"><div><h2>{roundName(c.size,round)} · {manual?"Record winners":c.mode==="prediction"?"Awaiting results":"Cast your votes"}</h2><p>{manual?"Select one winner in each matchup, then finalize the round.":c.mode==="prediction"?"The host will record the official results.":modes[c.mode].explanation+" Vote totals are revealed after the round closes."}</p></div>{!userId&&c.mode!=="prediction"&&<button className="compPrimary" onClick={onSignIn}>Sign in to vote</button>}</div>{field("live",round)}{manual&&<button className="compSecondary" onClick={()=>setTab("manage")}>Manage round →</button>}</>:
      <><h2>{c.status==="draft"?"Review opening matchups":c.status==="completed"?"Competition finished":"Competition cancelled"}</h2>{champion&&<div className="compChampion"><Photo entry={champion}/><div><small>CHAMPION</small><h2>{champion.name}</h2></div></div>}{c.status==="draft"?field("result",1):<button className="compSecondary" onClick={()=>setBracketView("results")}>View bracket results</button>}</>}
    </section>}
    {tab==="bracket"&&bracketView==="results"&&<section className="compPanel"><h2>Official bracket results</h2>{champion&&<div className="compChampion"><Photo entry={champion}/><div><small>CHAMPION</small><h2>{champion.name}</h2></div></div>}{layout==="rounds"&&roundTabs(resultRound,setResultRound)}{field("result",resultRound)}{detail.my_picks&&<details className="compMyPicks"><summary>My submitted predictions</summary>{Array.from({length:rounds},(_,i)=>i+1).map(r=><div key={r}><h3>{roundName(c.size,r)}</h3><ul>{Array.from({length:c.size/2**r},(_,m)=>{const k=key(r,m),p=detail.my_picks![k];return <li key={k}>{entries.get(p)?.name}{actual[k]!==undefined&&(actual[k]===p?" ✓":" ✕")}</li>;})}</ul></div>)}</details>}</section>}
    {tab==="leaderboard"&&<section className="compPanel"><h2>Prediction leaderboard</h2><p>Correct picks score 1 point in round one, then 2, 4, 8 and so on. Tied scores share a rank.</p>{detail.leaderboard.length===0?<div className="compEmpty">{c.status==="draft"||c.status==="registration"?"Rankings appear when the competition starts.":"No predictions were submitted."}</div>:<div className="compTableWrap"><table className="compTable"><thead><tr><th>Rank</th><th>Player</th><th>Correct picks</th><th>Points</th></tr></thead><tbody>{detail.leaderboard.map(p=><tr key={p.user_id} className={p.user_id===userId?"mine":""}><td>{detail.leaderboard.findIndex(x=>x.score===p.score)+1}</td><td>{p.name}{p.user_id===userId?" (you)":""}</td><td>{p.correct}</td><td><b>{p.score}</b></td></tr>)}</tbody></table></div>}</section>}
  </div>;
}
