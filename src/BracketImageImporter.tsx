import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { imageBracketSizes, suggestedBracketSize, suggestFirstRound, mergeImageCandidates, isUncertainCandidate, type ImageCandidate, type ScanRegion } from "./lib/bracketImageLayout";
import "./styles/image-import.css";

type ReviewRow = { id: string; name: string };
type Layout = "auto" | "mirrored" | "left" | "right" | "all";
const MAX_BYTES = 15 * 1024 * 1024;
const toRows = (items: ImageCandidate[]) => items.map(({ id, name }) => ({ id, name }));
export default function BracketImageImporter({ onApply, hasEntries }: {
  onApply: (names: string[], size: number, title: string) => void; hasEntries: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const job = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const [source, setSource] = useState<{ file: Blob; url: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ status: "", fraction: 0 });
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [candidates, setCandidates] = useState<ImageCandidate[]>([]);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [size, setSize] = useState<number>(16);
  const [title, setTitle] = useState("");
  const [layout, setLayout] = useState<Layout>("auto");
  const [applied, setApplied] = useState(false);
  const [selectArea, setSelectArea] = useState(false);
  const [scanRegion, setScanRegion] = useState<ScanRegion | null>(null);
  const [notice, setNotice] = useState("");
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => () => { job.current?.abort(); }, []);
  useEffect(() => () => { if (source) URL.revokeObjectURL(source.url); }, [source]);

  async function start(file: Blob, enhanced = false) {
    if (!["image/png", "image/jpeg", "image/webp", "image/bmp", "image/gif"].includes(file.type)) {
      setError("Choose a PNG, JPG, WebP, BMP or GIF image."); return;
    }
    if (file.size > MAX_BYTES) { setError("Choose an image smaller than 15 MB."); return; }
    job.current?.abort();
    const controller = new AbortController();
    job.current = controller;
    setSource({ file, url: URL.createObjectURL(file) });
    setBusy(true); setError(""); setNotice(""); setSelectArea(false); setScanRegion(null); setDone(false); setCandidates([]); setRows([]); setApplied(false); setLayout("auto"); setTitle("");
    setProgress({ status: "Preparing image…", fraction: 0 });
    try {
      const { readBracketImage } = await import("./lib/bracketImageOcr");
      const items = await readBracketImage(file, controller.signal, (status, fraction) => {
        if (!controller.signal.aborted) setProgress({ status, fraction });
      }, { enhanced });
      if (controller.signal.aborted) return;
      const detected = suggestFirstRound(items);
      setCandidates(items); setRows(toRows(detected)); setSize(suggestedBracketSize(detected.length)); setDone(true);
      const detectedIds = new Set(detected.map(item => item.id));
      const heading = items.filter(item => !detectedIds.has(item.id) && item.y1 < .18 && item.x1 - item.x0 > .12 && (item.x0 + item.x1) / 2 > .3 && (item.x0 + item.x1) / 2 < .7)
        .sort((a, b) => (b.y1 - b.y0) - (a.y1 - a.y0))[0];
      setTitle(heading?.name.slice(0, 80) ?? "");
      if (!items.length) setError("No readable names detected. Try a sharper image, or enter the names below.");
    } catch (reason) {
      if (controller.signal.aborted) return;
      setError(reason instanceof Error ? reason.message : "Could not read this image.");
      setDone(true);
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }

  useEffect(() => {
    function paste(event: ClipboardEvent) {
      const item = Array.from(event.clipboardData?.items ?? []).find(item => item.kind === "file" && item.type.startsWith("image/"));
      const file = item?.getAsFile() ?? Array.from(event.clipboardData?.files ?? []).find(file => file.type.startsWith("image/"));
      if (file) { event.preventDefault(); void start(file); }
    }
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, []);

  function enhance() {
    if (!source || busy) return;
    if (rows.some(r => !candidates.some(c => c.id === r.id && c.name === r.name)) && !window.confirm("Run a fresh enhanced scan and reset your edited review list?")) return;
    void start(source.file, true);
  }

  function point(event: ReactPointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)), y: Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)) };
  }
  function regionFromPoints(a: { x: number; y: number }, b: { x: number; y: number }) {
    return { x: Math.min(a.x,b.x), y: Math.min(a.y,b.y), width: Math.abs(a.x-b.x), height: Math.abs(a.y-b.y) };
  }

  async function scanArea() {
    if (!source || !scanRegion || scanRegion.width < .02 || scanRegion.height < .02 || busy) return;
    const region = scanRegion;
    const controller = new AbortController();
    job.current?.abort();
    job.current = controller;
    setBusy(true); setError(""); setNotice(""); setSelectArea(false);
    setProgress({ status: "Reading selected area", fraction: 0 });
    try {
      const { readBracketImage } = await import("./lib/bracketImageOcr");
      const found = await readBracketImage(source.file, controller.signal, (status, fraction) => {
        if (!controller.signal.aborted) setProgress({ status, fraction });
      }, { region, enhanced: true });
      if (controller.signal.aborted) return;
      const merged = mergeImageCandidates(candidates, found, 35);
      setCandidates(merged);
      setRows(current => current.map(row => {
        const before = candidates.find(c => c.id === row.id);
        const after = merged.find(c => c.id === row.id);
        return before && after && row.name === before.name ? { ...row, name: after.name } : row;
      }));
      setApplied(false);
      setNotice(found.length ? `Area scanned: ${found.length} text labels read. Click the highlighted labels to add missing entries.` : "No readable text found in the selected area. Try a larger or clearer region.");
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not read this area.");
    } finally {
      if (!controller.signal.aborted) { setBusy(false); setScanRegion(null); }
    }
  }

  function chooseLayout(value: Layout) {
    if (rows.some(r => !candidates.some(c => c.id === r.id && c.name === r.name)) && !window.confirm("Reset the edited review list to the newly detected layout?")) return;
    setLayout(value);
    const detected = suggestFirstRound(candidates, value);
    setRows(toRows(detected)); setSize(suggestedBracketSize(detected.length)); setApplied(false);
  }
  const selected = new Set(rows.map(row => row.id));
  const count = rows.filter(row => row.name.trim()).length;
  const valid = count > 0 && rows.length <= size;
  const candidateById = new Map(candidates.map(c => [c.id, c]));
  const lowCount = rows.filter(row => { const c = candidateById.get(row.id); return c && row.name === c.name && isUncertainCandidate(c); }).length;

  function toggle(candidate: ImageCandidate) {
    setApplied(false);
    setRows(current => current.some(row => row.id === candidate.id) ? current.filter(row => row.id !== candidate.id) : [...current, { id: candidate.id, name: candidate.name }]);
  }
  function move(index: number, delta: number) {
    setApplied(false);
    setRows(current => {
      const next = [...current], other = index + delta;
      if (other < 0 || other >= next.length) return current;
      [next[index], next[other]] = [next[other], next[index]];
      return next;
    });
  }
  function apply() {
    if (!valid) return;
    if (hasEntries && !window.confirm("Replace the current builder entries with this image's opening matchups?")) return;
    onApply(rows.map(row => row.name.trim()), size, title.trim());
    setApplied(true);
  }

  return <section className="bracketImageImport">
    <div className={`bracketImageDrop ${dragging ? "dragging" : ""}`}
      onDragOver={event => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => { event.preventDefault(); setDragging(false); const file = Array.from(event.dataTransfer.files).find(file => file.type.startsWith("image/")); if (file) void start(file); else setError("Drop an image file."); }}>
      <input type="file" accept="image/png,image/jpeg,image/webp,image/bmp,image/gif" ref={input} hidden onChange={event => { const file = event.target.files?.[0]; if (file) void start(file); event.target.value = ""; }} />
      <b>Drop a bracket image here</b>
      <p>Or paste a screenshot with Ctrl+V / ⌘V.</p>
      <button type="button" onClick={() => input.current?.click()}>Choose image</button>
      <small>PNG, JPG or WebP · Up to 15 MB · Processed on your device</small>
    </div>
    {busy && <div className="bracketImageProgress" role="status">
      <div><b>{progress.status}</b><button type="button" onClick={() => { job.current?.abort(); setBusy(false); setSelectArea(false); setScanRegion(null); }}>Cancel</button></div>
      <progress max={1} value={Math.min(1, Math.max(0, progress.fraction))} />
    </div>}
    {error && <p className="bracketImageError" role="alert">{error}</p>}
    {notice && <p className="bracketImageNotice" role="status">{notice}</p>}
    {source && done && <div className="bracketImageScanTools">
      <button type="button" disabled={busy} onClick={enhance}>Enhanced scan</button>
      <button type="button" disabled={busy} className={selectArea ? "active" : ""} onClick={() => { setSelectArea(!selectArea); setScanRegion(null); }}>Select scan area</button>
      {selectArea && <button type="button" disabled={busy || !scanRegion || scanRegion.width < .02 || scanRegion.height < .02} onClick={() => void scanArea()}>Scan area</button>}
      <small>{selectArea ? "Drag a rectangle over the text you want to read." : "Enhanced scan rescans small text; select an area for a targeted pass."}</small>
    </div>}
    {source && <div className="bracketImagePreview">
      <div className={`bracketImageSource ${selectArea ? "selecting" : ""}`}
        onPointerDown={event => {
          if (!selectArea || busy || event.button !== 0) return;
          event.preventDefault();
          dragStart.current = point(event); setScanRegion(null);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => { if (selectArea && dragStart.current) setScanRegion(regionFromPoints(dragStart.current, point(event))); }}
        onPointerUp={event => {
          if (!selectArea || !dragStart.current) return;
          setScanRegion(regionFromPoints(dragStart.current, point(event)));
          dragStart.current = null;
        }}
        onPointerCancel={() => { dragStart.current = null; setScanRegion(null); }}>
        <img src={source.url} alt="Bracket screenshot supplied for text recognition" />
        {done && candidates.map(candidate => <button type="button" key={candidate.id} className={`bracketImageMarker ${selected.has(candidate.id) ? "chosen" : ""} ${isUncertainCandidate(candidate) ? "uncertain" : ""}`}
          style={{ left: `${candidate.x0 * 100}%`, top: `${candidate.y0 * 100}%`, width: `${(candidate.x1 - candidate.x0) * 100}%`, height: `${(candidate.y1 - candidate.y0) * 100}%` }}
          aria-label={`${selected.has(candidate.id) ? "Remove" : "Add"} ${candidate.name}`} title={`${candidate.name} · OCR confidence ${Math.round(candidate.confidence)}%`} disabled={busy || selectArea} onClick={() => toggle(candidate)} />)}
        {scanRegion && <div className="bracketImageSelection" style={{ left: `${scanRegion.x * 100}%`, top: `${scanRegion.y * 100}%`, width: `${scanRegion.width * 100}%`, height: `${scanRegion.height * 100}%` }} />}
      </div>
    </div>}
    {done && <div className="bracketImageReview">
      <h3>Review opening matchups</h3>
      <p>Detected {candidates.length} text labels. Confirm the first-round names in order, left top-to-bottom, then right top-to-bottom. Click text on the image to add or remove it.</p>
      <label className="bracketImageTitle">Suggested bracket name<input maxLength={80} value={title} onChange={event => { setTitle(event.target.value); setApplied(false); }} placeholder="Optional" /></label>
      <div className="bracketImageOptions">
        <label>Detection layout<select value={layout} onChange={event => chooseLayout(event.target.value as Layout)}>
          <option value="auto">Automatic</option><option value="mirrored">Two-sided bracket</option><option value="left">Left column</option><option value="right">Right column</option><option value="all">All detected text</option>
        </select></label>
        <label>Bracket size<select value={size} onChange={event => { setSize(Number(event.target.value)); setApplied(false); }}>{imageBracketSizes.map(n => <option key={n} value={n}>{n} entries</option>)}</select></label>
      </div>
      <div className="bracketImageCount"><b>{count} / {size} named entries</b>{rows.length > size ? <span>Remove {rows.length - size} extra rows or increase bracket size.</span> : count < size ? <span>Missing spots will remain blank; fill them before opening the bracket.</span> : <span>Ready to create.</span>}</div>
      {lowCount > 0 && <p className="bracketImageWarning" role="status">{lowCount} detected {lowCount === 1 ? "entry needs" : "entries need"} review. Orange labels have low OCR confidence or very short/noisy text; recognition confidence is not a guarantee of accuracy.</p>}
      <div className="bracketImageRows">
        {rows.map((row, index) => {
          const candidate = candidateById.get(row.id);
          const inferred = candidate && row.name === candidate.name ? candidate : undefined;
          return <div className={`bracketImageRow ${inferred && isUncertainCandidate(inferred) ? "needsReview" : ""}`} key={row.id}>
          <span title={`Matchup ${Math.floor(index / 2) + 1}`}>{index + 1}</span>
          <input aria-label={`Opening slot ${index + 1}`} value={row.name} onChange={event => { setRows(current => current.map(item => item.id === row.id ? { ...item, name: event.target.value } : item)); setApplied(false); }} placeholder="Entry name" />
          <span className={`bracketImageConfidence ${inferred && isUncertainCandidate(inferred) ? "low" : ""}`} title={inferred ? "OCR confidence (not a guarantee of accuracy)" : "Manually added or edited"}>{inferred ? `${Math.round(inferred.confidence)}%` : "Edited"}</span>
          <button type="button" aria-label={`Move entry ${index + 1} up`} disabled={!index} onClick={() => move(index, -1)}>↑</button>
          <button type="button" aria-label={`Move entry ${index + 1} down`} disabled={index === rows.length - 1} onClick={() => move(index, 1)}>↓</button>
          <button type="button" aria-label={`Remove entry ${index + 1}`} onClick={() => { setRows(current => current.filter(item => item.id !== row.id)); setApplied(false); }}>×</button>
        </div>; })}
      </div>
      <div className="bracketImageReviewActions">
        <button type="button" disabled={rows.length >= 64} onClick={() => { setRows(current => [...current, { id: `manual-${nextId.current++}`, name: "" }]); setApplied(false); }}>+ Add entry</button>
        <button type="button" className="bracketImageApply" disabled={!valid || applied || busy} onClick={apply}>{applied ? "Entries imported" : "Create bracket from image"}</button>
      </div>
      {applied && <p role="status">Entries added to your bracket. Check the name, then select Open bracket or Save changes.</p>}
      <p className="bracketImageNote">This recreates the opening field and matchups, not past winners, scores or individual card photos. Verify the names and order before saving.</p>
    </div>}
  </section>;
}
