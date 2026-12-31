import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./lib/supabase";

type LinkedBracket = { id: string; name: string; visibility: string; can_open: boolean };
type ImageAsset = {
  id: string;
  label: string;
  public_url: string;
  created_at: string;
  hide_from_previews: boolean;
  deletion_pending: boolean;
  usage_count: number;
  brackets: LinkedBracket[];
};
type DeleteItem = { id: string; storage_path: string };

function errorText(error: unknown) {
  return error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
}

function Thumbnail({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return <div className="imageLibraryThumb">
    {!failed && url ? <img src={url} alt={name} loading="lazy" onError={() => setFailed(true)} /> : <span>Unavailable</span>}
  </div>;
}

export default function AdminImageLibrary({ onBack, onOpenBracket }: {
  onBack: () => void;
  onOpenBracket: (id: string) => Promise<void>;
}) {
  const [rows, setRows] = useState<ImageAsset[]>([]);
  const [query, setQuery] = useState("");
  const [unusedOnly, setUnusedOnly] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [allowed, setAllowed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc("admin_list_image_assets");
      if (error) throw error;
      const items = (data ?? []) as ImageAsset[];
      setRows(items);
      setSelected(current => new Set([...current].filter(id => items.some(item => item.id === id))));
      setAllowed(true);
    } catch (err) {
      setRows([]); setSelected(new Set()); setAllowed(false);
      setError(errorText(err));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return rows.filter(row => (!unusedOnly || row.usage_count === 0) &&
      (!term || [row.label, row.public_url, ...row.brackets.map(b => b.name)].some(value => value.toLowerCase().includes(term))));
  }, [rows, query, unusedOnly]);
  const chosen = rows.filter(row => selected.has(row.id));
  const countVisibleSelected = visible.filter(row => selected.has(row.id)).length;
  const allVisible = visible.length > 0 && countVisibleSelected === visible.length;
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = countVisibleSelected > 0 && !allVisible;
  }, [countVisibleSelected, allVisible]);

  const affectedEntries = chosen.reduce((count, row) => count + row.usage_count, 0);
  const affectedBrackets = new Set(chosen.flatMap(row => row.brackets.map(b => b.id))).size;

  function toggle(id: string) {
    setSelected(current => {
      const next = new Set(current);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }
  function toggleVisible() {
    setSelected(current => {
      const next = new Set(current);
      visible.forEach(row => allVisible ? next.delete(row.id) : next.add(row.id));
      return next;
    });
  }

  async function updatePreview(row: ImageAsset, hidden: boolean) {
    setBusy(true); setError(""); setMessage("");
    try {
      const { error } = await supabase.rpc("admin_set_image_preview", { p_id: row.id, p_hidden: hidden });
      if (error) throw error;
      setRows(current => current.map(item => item.id === row.id ? { ...item, hide_from_previews: hidden } : item));
      setMessage(hidden ? "Image hidden from image suggestions and new social previews." : "Image allowed in image suggestions and social previews.");
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  async function deleteSelected() {
    setConfirm(false);
    if (!chosen.length || busy) return;
    setBusy(true); setError(""); setMessage("");
    const completed: string[] = [];
    const failures: string[] = [];
    try {
      const ids = chosen.map(row => row.id);
      // Prepare small batches; never delete an object until the authorized
      // database operation has detached its references.
      for (let offset = 0; offset < ids.length; offset += 100) {
        const batch = ids.slice(offset, offset + 100);
        const { data, error } = await supabase.rpc("admin_prepare_image_deletion", { p_ids: batch });
        if (error) { failures.push(errorText(error)); continue; }
        const items = (data ?? []) as DeleteItem[];
        for (const item of items) {
          try {
            const { error: storageError } = await supabase.storage.from("contestant-images").remove([item.storage_path]);
            if (storageError) throw storageError;
            const { error: finishError } = await supabase.rpc("admin_finish_image_deletion", { p_id: item.id });
            if (finishError) throw finishError;
            completed.push(item.id);
          } catch (err) {
            failures.push(`${rows.find(row => row.id === item.id)?.label ?? item.id}: ${errorText(err)}`);
          }
        }
      }
      setSelected(current => new Set([...current].filter(id => !completed.includes(id))));
      await refresh();
      if (completed.length) setMessage(`Deleted ${completed.length} image${completed.length === 1 ? "" : "s"}.`);
      if (failures.length) setError(`Some images could not be fully deleted. Pending images are detached and can be selected for retry. ${failures.join(" • ")}`);
      if (!failures.length && !completed.length) setMessage("Selected images are no longer in the library.");
    } catch (err) { setError(errorText(err)); await refresh(); }
    finally { setBusy(false); }
  }

  async function openLinkedBracket(id: string) {
    setError("");
    try { await onOpenBracket(id); } catch (err) { setError(errorText(err)); }
  }

  return <div className="workspace bracketStudioPage imageLibraryPage">
    <div className="studioHero imageLibraryHero">
      <div><h1>Image Library</h1><p>Manage uploaded entry images and their visibility in image suggestions and social previews.</p></div>
      <button className="secondaryStudioButton" onClick={onBack} disabled={busy}>Admin Settings</button>
    </div>
    {error && <p role="alert" className="imageLibraryError">{error}</p>}
    {message && <p role="status" className="imageLibraryMessage">{message}</p>}
    {!allowed && !loading && <div className="imageLibraryPanel"><p>Administrator access is required. If you recently gained access, refresh this page.</p><button onClick={() => void refresh()}>Retry</button></div>}
    {loading && !allowed && <div className="imageLibraryPanel" role="status">Loading image library…</div>}
    {allowed && <>
      <div className="imageLibraryStats">
        <div><b>{rows.length}</b><span>Uploaded images</span></div>
        <div><b>{rows.filter(row => row.usage_count === 0).length}</b><span>Unused images</span></div>
        <div><b>{rows.filter(row => row.hide_from_previews).length}</b><span>Hidden from previews</span></div>
        <div><b>{rows.filter(row => row.deletion_pending).length}</b><span>Pending deletion</span></div>
      </div>
      <div className="imageLibraryPanel">
        <div className="imageLibraryToolbar">
          <input type="search" aria-label="Search images and brackets" placeholder="Search images or brackets…" value={query} onChange={event => setQuery(event.target.value)} />
          <label><input type="checkbox" checked={unusedOnly} onChange={event => setUnusedOnly(event.target.checked)} /> Unused only</label>
          <button onClick={() => { setError(""); setMessage(""); void refresh(); }} disabled={busy || loading}>Refresh</button>
          <span className="imageLibraryResultCount">{visible.length} results</span>
        </div>
        <div className="imageLibraryBulk">
          <label><input ref={selectAllRef} type="checkbox" checked={allVisible} disabled={!visible.length || busy || loading} onChange={toggleVisible} /> Select all filtered</label>
          <span>{chosen.length} selected{chosen.length > countVisibleSelected ? ` (${chosen.length - countVisibleSelected} outside filter)` : ""}</span>
          <button onClick={() => setSelected(new Set())} disabled={!chosen.length || busy}>Clear selection</button>
          <button className="imageLibraryDanger" disabled={!chosen.length || busy || loading} onClick={() => setConfirm(true)}>{busy ? "Working…" : "Delete selected"}</button>
        </div>
        <div className="imageLibraryTableWrap">
          <table className="imageLibraryTable">
            <thead><tr><th scope="col">Delete</th><th scope="col">Image / name</th><th scope="col">Used by brackets</th><th scope="col">Uses</th><th scope="col">Uploaded</th><th scope="col">Hide from previews</th></tr></thead>
            <tbody>{visible.map(row => <tr key={row.id} className={selected.has(row.id) ? "imageLibrarySelected" : ""}>
              <td><input type="checkbox" aria-label={`Select ${row.label} for deletion`} checked={selected.has(row.id)} disabled={busy || loading} onChange={() => toggle(row.id)} /></td>
              <td><div className="imageLibraryIdentity"><Thumbnail url={row.public_url} name={row.label} /><div><strong>{row.label}</strong>{row.deletion_pending && <small className="imageLibraryPending">Pending deletion · retry</small>}</div></div></td>
              <td><div className="imageLibraryLinks">{row.brackets.length ? row.brackets.map(bracket =>
                bracket.can_open ? <button key={bracket.id} className="imageLibraryLink" disabled={busy} onClick={() => void openLinkedBracket(bracket.id)}>{bracket.name}</button> :
                  <span key={bracket.id}>{bracket.name} <small>(private / restricted)</small></span>
              ) : <span className="imageLibraryUnused">Unused</span>}</div></td>
              <td>{row.usage_count}</td>
              <td><time dateTime={row.created_at}>{new Date(row.created_at).toLocaleDateString()}</time></td>
              <td><label className="imageLibraryVisibility"><input type="checkbox" checked={row.hide_from_previews} aria-label={`Hide ${row.label} from previews`} disabled={busy || loading || row.deletion_pending} onChange={event => void updatePreview(row, event.target.checked)} /> {row.hide_from_previews ? "Hidden" : "Visible"}</label></td>
            </tr>)}</tbody>
          </table>
          {loading ? <p className="imageLibraryEmpty" role="status">Refreshing…</p> : !visible.length && <p className="imageLibraryEmpty">No images match your filters.</p>}
        </div>
        <p className="imageLibraryFootnote">Uses count current entry references, not historical reuses. Hidden images are excluded from Edit Entry suggestions and new social previews, but remain visible inside brackets. Previously exported images cannot be recalled.</p>
      </div>
    </>}
    {confirm && <DeleteConfirmation count={chosen.length} entries={affectedEntries} brackets={affectedBrackets} onCancel={() => setConfirm(false)} onConfirm={() => void deleteSelected()} />}
  </div>;
}

function DeleteConfirmation({ count, entries, brackets, onCancel, onConfirm }: {
  count: number; entries: number; brackets: number; onCancel: () => void; onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="imageLibraryDialog" onCancel={event => { event.preventDefault(); onCancel(); }} aria-labelledby="image-delete-title">
    <h2 id="image-delete-title">Permanently delete {count} image{count === 1 ? "" : "s"}?</h2>
    <p>Based on the current list, {entries} entry reference{entries === 1 ? "" : "s"} across {brackets} bracket{brackets === 1 ? "" : "s"} will lose their photos. Entries, brackets, and picks will remain intact.</p>
    <p>Uploaded files will be removed from storage. This cannot be undone.</p>
    <div><button autoFocus onClick={onCancel}>Cancel</button><button className="imageLibraryDanger" onClick={onConfirm}>Delete permanently</button></div>
  </dialog>;
}
