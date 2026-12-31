import { useEffect, useRef, useState } from "react";
import { supabase } from "./lib/supabase";

type PreviewEntry = { seed: number; name: string; short_name: string | null; image_url: string | null; image_asset_id: string | null };
export default function BracketCardPreview({ id, size, order, updatedAt, viewerId, onOpen }: {
  id: string; size: number; order: number[]; updatedAt: string; viewerId: string | null; onOpen: () => void;
}) {
  const [entries,setEntries] = useState<PreviewEntry[]>([]);
  const [loaded,setLoaded] = useState(false);
  const [visible,setVisible] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const seeds = [order[0],order[1],order[size/2],order[size/2+1]];
  const seedKey = seeds.join(",");
  useEffect(() => {
    if (!ref.current || !("IntersectionObserver" in window)) { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect(); } }, { rootMargin: "250px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let alive = true;
    setEntries([]); setLoaded(false);
    if (!visible) return;
    void (async () => {
      const {data,error} = await supabase.from("contestants").select("seed,name,short_name,image_url,image_asset_id").eq("tournament_id",id).in("seed",seedKey.split(",").map(Number));
      if (!alive) return;
      if (error || !data) {setLoaded(true); return;}
      const rows = data as PreviewEntry[];
      // Honor the existing image-library exclusion in public-facing card previews.
      const urls = rows.flatMap(row => row.image_url ? [row.image_url] : []);
      const ids = rows.flatMap(row => row.image_asset_id ? [row.image_asset_id] : []);
      if (urls.length || ids.length) {
        const {data:blocked,error:blockedError} = await supabase.rpc("social_preview_blocked_images",{p_ids:ids,p_urls:urls});
        if (!alive) return;
        const denied = Array.isArray(blocked) ? blocked as {id:string|null;public_url:string|null}[] : [];
        setEntries(rows.map(row=>({...row,image_url:blockedError || !Array.isArray(blocked) || denied.some(b=>(b.id && b.id===row.image_asset_id)||(b.public_url && b.public_url===row.image_url))?null:row.image_url})));
      } else if (alive) setEntries(rows);
      if (alive) setLoaded(true);
    })();
    return () => { alive = false; };
  }, [id,seedKey,visible,updatedAt,viewerId]);
  const bySeed = new Map(entries.map(e=>[e.seed,e]));
  function slot(seed:number) {
    const e = bySeed.get(seed);
    return <span className="galleryPreviewEntry" key={seed}><span className="galleryPreviewPhoto"><span>{e?.name ? e.name.split(/\s+/).slice(0,2).map(s=>s[0]).join("").toUpperCase() : "–"}</span>{e?.image_url && /^https?:\/\//i.test(e.image_url) && <img src={e.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={event=>event.currentTarget.style.display="none"}/>}</span><b>{e?.short_name || e?.name || (loaded?"Open slot":"")}</b></span>;
  }
  return <button ref={ref} className="galleryPreview" onClick={onOpen} aria-label="Open bracket preview">
    <span className="galleryPreviewTop"><span>FIELD PREVIEW</span><span>{Math.log2(size)} ROUNDS</span></span>
    <span className="galleryPreviewDiagram">
      <span className="galleryPreviewSide left">{seeds.slice(0,2).map(slot)}</span>
      <span className="galleryPreviewCenter"><span className="galleryPreviewMark">★</span><b>{size}</b><small>ENTRIES</small></span>
      <span className="galleryPreviewSide right">{seeds.slice(2).map(slot)}</span>
    </span>
    <span className="galleryPreviewBottom">Explore the bracket <span aria-hidden="true">→</span></span>
  </button>;
}
