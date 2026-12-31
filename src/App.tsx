"use client";

import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { supabase } from "./lib/supabase";
import { PickAutosave, type PickSaveStatus } from "./lib/pickAutosave";
import AdminImageLibrary from "./AdminImageLibrary";
import BracketImageImporter from "./BracketImageImporter";
import CompetitionManager, { CompetitionDiscovery, type CompetitionCanvasProps } from "./CompetitionManager";
import BracketCardPreview from "./BracketCardPreview";
import MatchupView from "./MatchupView";
import RegionalView from "./RegionalView";
import { stageForMatch, firstStageMatch, type MatchFocus } from "./lib/bracketFocus";
import { processContestantImage, processCroppedContestantImage } from "./lib/imageProcessing";
import type { ProcessedImage } from "./lib/imageProcessing";
import "./styles/globals.css";
import "./styles/auth.css";
import "./styles/product.css";
import "./styles/competitions.css";
import "./styles/navigation-refresh.css";
import "./styles/matchup-view.css";
import "./styles/regional-view.css";
import "./styles/bracket-toolbar.css";
import "./styles/profile.css";

const sizes = [4, 8, 16, 32, 64];
const premiumSize = 128;
const colors = ["#ed4d4d", "#7c3aed", "#2563eb", "#0891b2", "#0f766e", "#ea580c", "#db2777", "#ca8a04"];
const primaryTags = ["Music", "Movies & TV", "Sports", "Food", "Games", "People", "Anything Goes", "Undefined"];
const nextMatchupModeKey = "fatbrackets:next-matchup-mode";
const lastBracketKey = "fatbrackets:last-open-bracket";

type View = "dashboard" | "explore" | "builder" | "manage" | "bracket" | "admin" | "image-library" | "profile" | "public-profile" | "competitions";
type SaveState = "idle" | "saving" | "saved" | "error";
type UserProfile = {
  id: string;
  display_name: string;
  first_name: string;
  last_name: string;
  location: string;
  bio: string;
  avatar_url: string;
};
function normalizeProfile(id: string, data?: Partial<UserProfile> | null): UserProfile {
  return { id, display_name: data?.display_name ?? "", first_name: data?.first_name ?? "", last_name: data?.last_name ?? "", location: data?.location ?? "", bio: data?.bio ?? "", avatar_url: data?.avatar_url ?? "" };
}
function messageFromError(error: unknown, fallback: string): string {
  return error && typeof error === "object" && "message" in error && typeof error.message === "string" ? error.message : fallback;
}
type BracketSubmission = {
  id?: string;
  tournament_id: string;
  user_id: string;
  picks: WinnerMap;
  champion_id: string | null;
  submitted_at: string;
  updated_at?: string;
};
type Tournament = {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  bracket_size: number;
  status: "draft" | "published" | "completed";
  visibility: "private" | "unlisted" | "public";
  tags: string[];
  voting_enabled: boolean;
  updated_at: string;
  cloned_from_id?: string | null;
  cloned_from_name?: string | null;
  theme_json?: BracketTheme | null;
};
type Contestant = {
  id?: string;
  seed: number;
  name: string;
  shortName: string;
  details: string;
  imageUrl: string;
  imageAssetId?: string | null;
  accentColor: string;
  locked?: boolean;
  overallSeed?: number;
};
type ImportedEntry = {
  name: string;
  seed?: number;
  description?: string;
  imageUrl?: string;
};
type ImageUploadPayload = File | { processed: ProcessedImage; label: string };
type WinnerMap = Record<string, string>;
type SeedingStyle = "regional" | "overall" | "seedless";
type EntryMethod = "manual" | "paste" | "upload" | "image";


type BracketTheme = {
  preset: "classic" | "heavyweight" | "neon" | "minimal";
  canvasBackgroundColor: string;
  canvasGradientEnd: string;
  canvasPattern: "grid" | "dots" | "crosshatch" | "none";
  canvasTint: number;
  connectorColor: string;
  connectorWidth: number;
  connectorStyle: "solid" | "dashed" | "dotted";
  cardBackground: string;
  cardHoverBackground: string;
  advancedRoundCardBackground: string;
  selectedCardBackground: string;
  cardBorderColor: string;
  cardBorderWidth: number;
  cardRadius: number;
  cardShadow: number;
  imageShape: "rounded" | "circle" | "square";
  imageFit: "cover" | "contain";
  showRegionAxes: boolean;
  winnerMark: "star" | "crown" | "trophy" | "bolt" | "none";
  winnerMarkColor: string;
};

type SharedBracketStyle = {
  id: string;
  owner_id: string;
  name: string;
  theme_json: BracketTheme;
  usage_count: number;
  created_at: string;
};

const defaultBracketTheme: BracketTheme = {
  preset: "classic", canvasBackgroundColor: "#0a1428", canvasGradientEnd: "#13213a", canvasPattern: "grid", canvasTint: 0, connectorColor: "#536581", connectorWidth: 3, connectorStyle: "solid",
  cardBackground: "#14223b", cardHoverBackground: "#203454", advancedRoundCardBackground: "#101c31", selectedCardBackground: "#263d62", cardBorderColor: "#32435e", cardBorderWidth: 1, cardRadius: 14, cardShadow: 65, imageShape: "rounded", imageFit: "cover", showRegionAxes: true, winnerMark: "star", winnerMarkColor: "#ed4d4d",
};

const themePresets: Record<BracketTheme["preset"], Partial<BracketTheme>> = {
  classic: defaultBracketTheme,
  heavyweight: { canvasBackgroundColor: "#140a08", canvasGradientEnd: "#26120f", canvasPattern: "crosshatch", canvasTint: 8, connectorColor: "#f97316", connectorWidth: 7, cardBackground: "#211714", advancedRoundCardBackground: "#180f0c", selectedCardBackground: "#4a2417", cardBorderColor: "#fb923c", cardBorderWidth: 3, cardRadius: 8, cardShadow: 85, imageShape: "square" },
  neon: { canvasBackgroundColor: "#08051a", canvasGradientEnd: "#170b2b", canvasPattern: "grid", canvasTint: 4, connectorColor: "#22d3ee", connectorWidth: 4, cardBackground: "#15102b", advancedRoundCardBackground: "#0e0920", selectedCardBackground: "#352061", cardBorderColor: "#d946ef", cardBorderWidth: 2, cardRadius: 18, cardShadow: 90, imageShape: "circle" },
  minimal: { canvasBackgroundColor: "#eef2f7", canvasGradientEnd: "#f8fafc", canvasPattern: "none", canvasTint: 0, connectorColor: "#94a3b8", connectorWidth: 2, cardBackground: "#ffffff", advancedRoundCardBackground: "#f1f5f9", selectedCardBackground: "#dbeafe", cardBorderColor: "#cbd5e1", cardBorderWidth: 1, cardRadius: 10, cardShadow: 20, imageShape: "rounded" },
};

type AppSettings = {
  frictionStrength: number;
  momentumSensitivity: number;
  defaultZoom: number;
  minimumZoom: number;
  maximumZoom: number;
  matchupHoverScale: number;
  doubleTapZoomPercent: number;
  canvasBackgroundColor: string;
  canvasPattern: "grid" | "dots" | "crosshatch" | "none";
  canvasTint: number;
};

const defaultAppSettings: AppSettings = {
  frictionStrength: 140,
  momentumSensitivity: 1,
  defaultZoom: 0.82,
  minimumZoom: 0.22,
  maximumZoom: 1.75,
  matchupHoverScale: 1.06,
  doubleTapZoomPercent: 35,
  canvasBackgroundColor: "#0a1428",
  canvasPattern: "grid",
  canvasTint: 0,
};

function loadAppSettings(): AppSettings {
  if (typeof window === "undefined") return defaultAppSettings;
  try {
    const stored = window.localStorage.getItem("fatbrackets:admin-settings");
    return stored ? { ...defaultAppSettings, ...JSON.parse(stored) } : defaultAppSettings;
  } catch {
    return defaultAppSettings;
  }
}

function blankContestants(size: number): Contestant[] {
  return Array.from({ length: size }, (_, index) => ({
    seed: index + 1,
    name: "",
    shortName: "",
    details: "",
    imageUrl: "",
    accentColor: colors[index % colors.length],
    overallSeed: index + 1,
  }));
}

function defaultRegionNames(size: number) {
  if (size < 32) return [];
  const count = size / 16;
  if (count === 2) return ["North", "South"];
  if (count === 4) return ["North", "South", "East", "West"];
  if (count === 8) return ["North", "South", "East", "West", "Northeast", "Northwest", "Southeast", "Southwest"];
  return Array.from({ length: count }, (_, index) => `Region ${index + 1}`);
}

function regionCountForSize(size: number) {
  return size >= 32 ? size / 16 : 1;
}

function regionalSeedForSlot(slotSeed: number) {
  return ((slotSeed - 1) % 16) + 1;
}

function overallSeedForSlot(slotSeed: number, size: number) {
  const regionCount = regionCountForSize(size);
  if (regionCount === 1) return slotSeed;
  const regionIndex = Math.floor((slotSeed - 1) / 16);
  const regionalSeed = regionalSeedForSlot(slotSeed);
  const position = regionalSeed % 2 === 1 ? regionIndex : regionCount - 1 - regionIndex;
  return (regionalSeed - 1) * regionCount + position + 1;
}

function slotForOverallSeed(overallSeed: number, size: number) {
  const regionCount = regionCountForSize(size);
  if (regionCount === 1) return overallSeed;
  const regionalSeed = Math.ceil(overallSeed / regionCount);
  const position = (overallSeed - 1) % regionCount;
  const regionIndex = regionalSeed % 2 === 1 ? position : regionCount - 1 - position;
  return regionIndex * 16 + regionalSeed;
}

function displayedSeed(contestant: Contestant, size: number, style: SeedingStyle) {
  return style === "regional" && size >= 32
    ? regionalSeedForSlot(contestant.seed)
    : contestant.overallSeed ?? overallSeedForSlot(contestant.seed, size);
}

function seedOrder(size: number) {
  let order = [1, 2];
  for (let current = 4; current <= size; current *= 2) {
    order = order.flatMap((seed) => [seed, current + 1 - seed]);
  }
  return order;
}

function firstRoundSlotOrder(size: number) {
  if (size < 32) return seedOrder(size);
  const regionCount = size / 16;
  const regionalOrder = seedOrder(16);
  return Array.from({ length: regionCount }, (_, regionIndex) =>
    regionalOrder.map((regionalSeed) => regionIndex * 16 + regionalSeed),
  ).flat();
}

function initials(name: string) {
  if (!name.trim()) return "+";
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

function matchKey(round: number, match: number) {
  return `${round}-${match}`;
}

type ShareLayout = "bracket" | "spotlight";
type ShareFormat = "social" | "square";

function shareDimensions(format: ShareFormat) {
  return format === "square" ? { width: 1080, height: 1080 } : { width: 1200, height: 630 };
}

function shareUrl(slug: string, tournamentId: string | null) {
  const key = slug || tournamentId || "";
  if (typeof window === "undefined") return key;
  if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
    return `${window.location.origin}/?bracket=${encodeURIComponent(key)}`;
  }
  return `${window.location.origin}/share/${encodeURIComponent(key)}`;
}

const shareImageCache = new Map<string, Promise<HTMLImageElement | null>>();
const shareObjectUrls = new Set<string>();

function sniffImageMime(bytes: Uint8Array, declaredType = "") {
  const declared = declaredType.toLowerCase().split(";")[0].trim();
  if (declared.startsWith("image/")) return declared;
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  if (bytes.length >= 6) {
    const sig = String.fromCharCode(...bytes.slice(0, 6));
    if (sig === "GIF87a" || sig === "GIF89a") return "image/gif";
  }
  if (bytes.length >= 12) {
    const brand = String.fromCharCode(...bytes.slice(4, 12));
    if (brand.includes("ftypavif") || brand.includes("ftypavis")) return "image/avif";
  }
  return "";
}

async function responseToImageBlob(response: Response) {
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const mime = sniffImageMime(bytes, response.headers.get("content-type") || "");
  if (!mime) throw new Error("The image host did not return an image.");
  return new Blob([buffer], { type: mime });
}

async function loadCanvasImage(url: string) {
  if (!url) return null;
  if (shareImageCache.has(url)) return shareImageCache.get(url) as Promise<HTMLImageElement | null>;

  const promise = (async () => {
    const loadImageElement = (source: string, useCors: boolean) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      if (useCors) image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Image could not be loaded."));
      image.src = source;
    });

    // Keep the path that already works in the live bracket. If the host supplies
    // CORS headers, this is both the fastest and most reliable canvas source.
    try {
      return await loadImageElement(url, /^https?:\/\//i.test(url));
    } catch (directError) {
      if (!/^https?:\/\//i.test(url)) {
        console.warn("Share image could not be loaded", url, directError);
        return null;
      }
    }

    // Only stubborn remote images go through FatBrackets. Converting the proxy
    // response into a same-origin object URL avoids canvas tainting without
    // forcing every working image through the proxy.
    try {
      const response = await fetch(`/api/image-proxy?url=${encodeURIComponent(url)}`, { cache: "force-cache" });
      if (!response.ok) throw new Error(`Image proxy failed (${response.status}).`);
      const blob = await responseToImageBlob(response);
      const objectUrl = URL.createObjectURL(blob);
      shareObjectUrls.add(objectUrl);
      return await loadImageElement(objectUrl, false);
    } catch (proxyError) {
      console.warn("Share image could not be loaded", url, proxyError);
      return null;
    }
  })();

  shareImageCache.set(url, promise);
  return promise;
}

async function fetchImageBlobForImport(url: string) {
  if (!url) throw new Error("No image URL is available.");
  try {
    const direct = await fetch(url, { cache: "no-store" });
    if (direct.ok) return await responseToImageBlob(direct);
  } catch {
    // External image hosts commonly block browser fetches. Fall through to the FatBrackets proxy.
  }
  const response = await fetch(`/api/image-proxy?url=${encodeURIComponent(url)}`, { cache: "no-store" });
  if (!response.ok) {
    let detail = "";
    try { detail = (await response.json())?.error || ""; } catch {}
    throw new Error(detail || `Could not import image (${response.status}).`);
  }
  return await responseToImageBlob(response);
}

function isLegacyContestantImage(contestant: Contestant) {
  if (!contestant.imageUrl || contestant.imageAssetId) return false;
  if (!/^https?:\/\//i.test(contestant.imageUrl)) return false;
  return !contestant.imageUrl.includes("/storage/v1/object/public/contestant-images/");
}

function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

async function filterSocialPreviewImages(contestants: Contestant[]) {
  const ids = [...new Set(contestants.flatMap(entry => entry.imageAssetId ? [entry.imageAssetId] : []))];
  const urls = [...new Set(contestants.flatMap(entry => entry.imageUrl ? [entry.imageUrl] : []))];
  if (!ids.length && !urls.length) return { entries: contestants, unavailable: false };
  const { data, error } = await supabase.rpc("social_preview_blocked_images", { p_ids: ids, p_urls: urls });
  // Fail closed: no photos in a newly generated image if visibility cannot be checked.
  if (error || !Array.isArray(data)) return { entries: contestants.map(entry => ({ ...entry, imageUrl: "" })), unavailable: true };
  const blocked = data as Array<{ id: string | null; public_url: string | null }>;
  const blockedIds = new Set(blocked.map(row => row.id));
  const blockedUrls = new Set(blocked.map(row => row.public_url));
  return { entries: contestants.map(entry =>
    (entry.imageAssetId && blockedIds.has(entry.imageAssetId)) || blockedUrls.has(entry.imageUrl)
      ? { ...entry, imageUrl: "" } : entry), unavailable: false };
}

async function createBracketShareImage(options: {
  name: string; creator: string; contestants: Contestant[]; winners: WinnerMap; size: number; theme: BracketTheme; layout: ShareLayout; format: ShareFormat; showImages: boolean; showSeeds: boolean; showCreator: boolean; seedingStyle: SeedingStyle;
}) {
  const { width, height } = shareDimensions(options.format);
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image generation is unavailable in this browser.");
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, options.theme.canvasBackgroundColor || "#081426");
  gradient.addColorStop(1, options.theme.canvasGradientEnd || "#16233d");
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "rgba(255,255,255,.045)";
  for (let x = 0; x < width; x += 32) ctx.fillRect(x, 0, 1, height);
  for (let y = 0; y < height; y += 32) ctx.fillRect(0, y, width, 1);

  ctx.fillStyle = "#f6f8fb"; ctx.font = `800 ${options.format === "square" ? 48 : 40}px Arial, sans-serif`;
  ctx.fillText(options.name || "FatBrackets", 48, 64);
  if (options.showCreator) {
    ctx.fillStyle = "#aebbd0"; ctx.font = "600 18px Arial, sans-serif";
    ctx.fillText(options.creator ? `by ${options.creator}` : "FatBrackets", 50, 92);
  }
  ctx.textAlign = "right"; ctx.fillStyle = "#ef4444"; ctx.font = "900 22px Arial, sans-serif"; ctx.fillText("FATBRACKETS", width - 48, 62); ctx.textAlign = "left";

  const filled = options.contestants.filter((entry) => entry.name.trim()).sort((a,b) => a.seed-b.seed);
  const championId = options.winners[matchKey(Math.log2(options.size), 0)];
  const champion = filled.find((entry) => entry.id === championId);
  const imageCache = new Map<string, HTMLImageElement | null>();
  if (options.showImages) {
    await Promise.all(filled.slice(0, options.layout === "spotlight" ? 8 : filled.length).map(async (entry) => { if (entry.imageUrl) imageCache.set(entry.imageUrl, await loadCanvasImage(entry.imageUrl)); }));
  }
  const drawEntry = (entry: Contestant, x: number, y: number, w: number, h: number, selected = false) => {
    ctx.fillStyle = selected ? (options.theme.selectedCardBackground || "#7f1d1d") : (options.theme.cardBackground || "#14223b");
    ctx.strokeStyle = selected ? (options.theme.winnerMarkColor || "#ef4444") : (options.theme.cardBorderColor || "#40516e");
    ctx.lineWidth = Math.max(1, options.theme.cardBorderWidth || 1); roundedRect(ctx, x, y, w, h, Math.min(options.theme.cardRadius || 12, h/3)); ctx.fill(); ctx.stroke();
    let textX = x + 12;
    const img = entry.imageUrl ? imageCache.get(entry.imageUrl) : null;
    if (options.showImages && img && h >= 24) {
      const d = Math.min(h - 8, 42); ctx.save(); roundedRect(ctx, x + 6, y + 4, d, d, options.theme.imageShape === "circle" ? d/2 : options.theme.imageShape === "square" ? 0 : 8); ctx.clip();
      const s = Math.min(img.naturalWidth, img.naturalHeight); ctx.drawImage(img, (img.naturalWidth-s)/2, (img.naturalHeight-s)/2, s, s, x+6, y+4, d, d); ctx.restore(); textX = x + d + 14;
    }
    const seedText = options.showSeeds && options.seedingStyle !== "seedless" ? `${displayedSeed(entry, options.size, options.seedingStyle)}  ` : "";
    ctx.fillStyle = "#f8fafc"; ctx.font = `800 ${Math.max(10, Math.min(18, h*.34))}px Arial, sans-serif`;
    const rawLabel = `${seedText}${entry.name}`;
    const maxChars = Math.max(9, Math.floor((w-(textX-x)-12)/8)); const label = rawLabel.length > maxChars ? rawLabel.slice(0,maxChars-1)+"…" : rawLabel; ctx.fillText(label, textX, y + h*.58);
  };

  if (options.layout === "spotlight") {
    const hero = champion || filled[0] || null;
    const featured = filled.filter((entry) => entry.id !== hero?.id).slice(0, options.format === "square" ? 6 : 4);
    const heroX = options.format === "square" ? 70 : 64;
    const heroY = options.format === "square" ? 170 : 150;
    const heroW = options.format === "square" ? width - 140 : 430;
    const heroH = options.format === "square" ? 360 : 340;

    ctx.fillStyle = "rgba(255,255,255,.035)";
    roundedRect(ctx, heroX, heroY, heroW, heroH, 26); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.lineWidth = 1; ctx.stroke();

    if (hero) {
      const heroImg = hero.imageUrl ? imageCache.get(hero.imageUrl) : null;
      if (options.showImages && heroImg) {
        const imageSize = options.format === "square" ? 230 : 215;
        const imageX = heroX + (heroW - imageSize) / 2;
        const imageY = heroY + 28;
        ctx.save(); roundedRect(ctx, imageX, imageY, imageSize, imageSize, options.theme.imageShape === "circle" ? imageSize / 2 : 24); ctx.clip();
        const s = Math.min(heroImg.naturalWidth, heroImg.naturalHeight);
        ctx.drawImage(heroImg, (heroImg.naturalWidth-s)/2, (heroImg.naturalHeight-s)/2, s, s, imageX, imageY, imageSize, imageSize); ctx.restore();
      }
      ctx.textAlign = "center";
      ctx.fillStyle = options.theme.winnerMarkColor || "#ef4444";
      ctx.font = `900 ${options.format === "square" ? 18 : 16}px Arial, sans-serif`;
      ctx.fillText(champion ? "CURRENT CHAMPION" : "FEATURED ENTRY", heroX + heroW / 2, heroY + heroH - 82);
      ctx.fillStyle = "#fff";
      ctx.font = `900 ${options.format === "square" ? 36 : 32}px Arial, sans-serif`;
      ctx.fillText(hero.name, heroX + heroW / 2, heroY + heroH - 42);
      ctx.textAlign = "left";
    }

    const listX = options.format === "square" ? 70 : 535;
    const listY = options.format === "square" ? 560 : 150;
    const listW = options.format === "square" ? width - 140 : width - listX - 64;
    const listCardH = options.format === "square" ? 76 : 72;
    const listGap = options.format === "square" ? 12 : 14;
    const cols = options.format === "square" ? 2 : 1;
    const colGap = 14;
    const cardW = cols === 1 ? listW : (listW - colGap) / 2;
    featured.forEach((entry, index) => {
      const col = index % cols; const row = Math.floor(index / cols);
      drawEntry(entry, listX + col * (cardW + colGap), listY + row * (listCardH + listGap), cardW, listCardH, entry.id === championId);
    });

    ctx.fillStyle = "#f8fafc"; ctx.font = `900 ${options.format === "square" ? 31 : 26}px Arial, sans-serif`;
    const promoY = options.format === "square" ? height - 125 : height - 94;
    ctx.fillText(`${filled.length} entries. One bracket.`, options.format === "square" ? 70 : 535, promoY);
    ctx.fillStyle = "#aebbd0"; ctx.font = `700 ${options.format === "square" ? 18 : 16}px Arial, sans-serif`;
    ctx.fillText("Fill it out, remix it, and share your picks on FatBrackets.", options.format === "square" ? 70 : 535, promoY + 30);
  } else {
    const contestantById = new Map(options.contestants.filter((entry) => entry.id).map((entry) => [entry.id as string, entry]));
    const rounds = Math.log2(options.size);
    const sideRounds = Math.max(1, rounds - 1);
    const order = firstRoundSlotOrder(options.size);
    const participants = (round: number, match: number): Array<Contestant | null> => {
      if (round === 1) {
        return [options.contestants[order[match * 2] - 1] ?? null, options.contestants[order[match * 2 + 1] - 1] ?? null];
      }
      return [0, 1].map((offset) => {
        const winnerId = options.winners[matchKey(round - 1, match * 2 + offset)];
        return winnerId ? contestantById.get(winnerId) ?? null : null;
      });
    };

    const contentTop = options.format === "square" ? 145 : 118;
    const contentBottom = height - (options.format === "square" ? 118 : 58);
    const contentHeight = contentBottom - contentTop;
    const centerX = width / 2;
    const centerGap = options.format === "square" ? 190 : 170;
    const outerMargin = options.format === "square" ? 28 : 36;
    const sideSpan = centerX - centerGap / 2 - outerMargin;
    const columnGap = Math.max(14, options.format === "square" ? 20 : 24);
    const cardWidth = Math.max(78, Math.min(options.format === "square" ? 150 : 165, (sideSpan - columnGap * (sideRounds - 1)) / sideRounds));
    const leftXs = Array.from({ length: sideRounds }, (_, index) => outerMargin + index * (cardWidth + columnGap));
    const rightXs = Array.from({ length: sideRounds }, (_, index) => width - outerMargin - cardWidth - index * (cardWidth + columnGap));
    const firstCountPerSide = options.size / 4;
    const firstStep = contentHeight / Math.max(1, firstCountPerSide);
    const matchHeight = Math.max(19, Math.min(64, firstStep * 0.72));
    const rowHeight = matchHeight / 2;
    const fontSize = Math.max(7, Math.min(13, rowHeight * 0.43));
    const lineWidth = Math.max(1, Math.min(3.5, options.theme.connectorWidth || 2));

    const leftCenters = new Map<string, { x: number; y: number }>();
    const rightCenters = new Map<string, { x: number; y: number }>();
    for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
      const target = sideIndex === 0 ? leftCenters : rightCenters;
      for (let i = 0; i < firstCountPerSide; i++) {
        target.set(`1-${i}`, { x: 0, y: contentTop + firstStep * (i + 0.5) });
      }
      for (let round = 2; round <= sideRounds; round++) {
        const count = options.size / 2 ** (round + 1);
        for (let i = 0; i < count; i++) {
          const a = target.get(`${round - 1}-${i * 2}`)!;
          const b = target.get(`${round - 1}-${i * 2 + 1}`)!;
          target.set(`${round}-${i}`, { x: 0, y: (a.y + b.y) / 2 });
        }
      }
    }

    const connector = (fromX: number, fromY: number, toX: number, toY: number) => {
      const bend = (fromX + toX) / 2;
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.lineTo(bend, fromY);
      ctx.lineTo(bend, toY);
      ctx.lineTo(toX, toY);
      ctx.stroke();
    };

    ctx.strokeStyle = options.theme.connectorColor || "#64748b";
    ctx.lineWidth = lineWidth;
    if (options.theme.connectorStyle === "dashed") ctx.setLineDash([10, 7]);
    else if (options.theme.connectorStyle === "dotted") ctx.setLineDash([2, 6]);
    else ctx.setLineDash([]);

    const drawMatch = (round: number, match: number, x: number, yCenter: number) => {
      const entries = participants(round, match);
      const winnerId = options.winners[matchKey(round, match)];
      const top = yCenter - matchHeight / 2;
      roundedRect(ctx, x, top, cardWidth, matchHeight, Math.min(options.theme.cardRadius || 10, matchHeight / 4));
      ctx.fillStyle = options.theme.cardBackground || "#14223b";
      ctx.fill();
      ctx.strokeStyle = options.theme.cardBorderColor || "#40516e";
      ctx.lineWidth = Math.max(1, options.theme.cardBorderWidth || 1);
      ctx.stroke();
      entries.forEach((entry, slot) => {
        const rowTop = top + slot * rowHeight;
        if (slot === 1) {
          ctx.beginPath();
          ctx.moveTo(x + 4, rowTop);
          ctx.lineTo(x + cardWidth - 4, rowTop);
          ctx.strokeStyle = options.theme.cardBorderColor || "#40516e";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        if (!entry) {
          ctx.fillStyle = "rgba(255,255,255,.36)";
          ctx.font = `700 ${fontSize}px Arial, sans-serif`;
          ctx.fillText("TBD", x + 8, rowTop + rowHeight * .63);
          return;
        }
        if (winnerId === entry.id) {
          ctx.fillStyle = options.theme.selectedCardBackground || "#7f1d1d";
          ctx.fillRect(x + 1, rowTop + 1, cardWidth - 2, rowHeight - 2);
        }
        let textX = x + 8;
        const img = entry.imageUrl ? imageCache.get(entry.imageUrl) : null;
        if (options.showImages && img && rowHeight >= 18) {
          const d = Math.min(rowHeight - 5, 28);
          ctx.save();
          roundedRect(ctx, x + 4, rowTop + (rowHeight - d) / 2, d, d, options.theme.imageShape === "circle" ? d / 2 : options.theme.imageShape === "square" ? 0 : 5);
          ctx.clip();
          const s = Math.min(img.naturalWidth, img.naturalHeight);
          ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, x + 4, rowTop + (rowHeight - d) / 2, d, d);
          ctx.restore();
          textX = x + d + 10;
        }
        ctx.fillStyle = "#f8fafc";
        ctx.font = `800 ${fontSize}px Arial, sans-serif`;
        const room = cardWidth - (textX - x) - 7;
        const chars = Math.max(5, Math.floor(room / Math.max(5, fontSize * .58)));
        const seedText = options.showSeeds && options.seedingStyle !== "seedless" ? `${displayedSeed(entry, options.size, options.seedingStyle)} ` : "";
        const rawLabel = `${seedText}${entry.name}`;
        const label = rawLabel.length > chars ? rawLabel.slice(0, Math.max(1, chars - 1)) + "…" : rawLabel;
        ctx.fillText(label, textX, rowTop + rowHeight * .63);
      });
    };

    for (const side of ["left", "right"] as const) {
      const centers = side === "left" ? leftCenters : rightCenters;
      const xs = side === "left" ? leftXs : rightXs;
      for (let round = 1; round <= sideRounds; round++) {
        const count = options.size / 2 ** (round + 1);
        const offset = side === "left" ? 0 : count;
        for (let localMatch = 0; localMatch < count; localMatch++) {
          const center = centers.get(`${round}-${localMatch}`)!;
          drawMatch(round, offset + localMatch, xs[round - 1], center.y);
          if (round > 1) {
            const childA = centers.get(`${round - 1}-${localMatch * 2}`)!;
            const childB = centers.get(`${round - 1}-${localMatch * 2 + 1}`)!;
            if (side === "left") {
              connector(xs[round - 2] + cardWidth, childA.y, xs[round - 1], center.y);
              connector(xs[round - 2] + cardWidth, childB.y, xs[round - 1], center.y);
            } else {
              connector(xs[round - 2], childA.y, xs[round - 1] + cardWidth, center.y);
              connector(xs[round - 2], childB.y, xs[round - 1] + cardWidth, center.y);
            }
          }
        }
      }
    }

    const finalists = participants(rounds, 0);
    const finalWinnerId = options.winners[matchKey(rounds, 0)];
    const finalWidth = Math.max(118, centerGap - 30);
    const finalX = centerX - finalWidth / 2;
    const finalHeight = Math.max(58, Math.min(88, contentHeight * .16));
    const finalTop = contentTop + contentHeight * .5 - finalHeight / 2;
    const finalRow = finalHeight / 2;
    const semifinalLeftY = leftCenters.get(`${sideRounds}-0`)?.y ?? centerX;
    const semifinalRightY = rightCenters.get(`${sideRounds}-0`)?.y ?? centerX;
    connector(leftXs[sideRounds - 1] + cardWidth, semifinalLeftY, finalX, finalTop + finalRow / 2);
    connector(rightXs[sideRounds - 1], semifinalRightY, finalX + finalWidth, finalTop + finalRow * 1.5);

    roundedRect(ctx, finalX, finalTop, finalWidth, finalHeight, 12);
    ctx.fillStyle = options.theme.cardBackground || "#14223b";
    ctx.fill();
    ctx.strokeStyle = options.theme.cardBorderColor || "#40516e";
    ctx.lineWidth = Math.max(1, options.theme.cardBorderWidth || 1);
    ctx.stroke();
    finalists.forEach((entry, slot) => {
      const y = finalTop + slot * finalRow;
      if (slot === 1) {
        ctx.beginPath(); ctx.moveTo(finalX + 4, y); ctx.lineTo(finalX + finalWidth - 4, y); ctx.stroke();
      }
      if (!entry) {
        ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.font = "700 10px Arial, sans-serif"; ctx.fillText("Finalist TBD", finalX + 8, y + finalRow * .62); return;
      }
      if (entry.id === finalWinnerId) { ctx.fillStyle = options.theme.selectedCardBackground || "#7f1d1d"; ctx.fillRect(finalX + 1, y + 1, finalWidth - 2, finalRow - 2); }
      ctx.fillStyle = "#fff"; ctx.font = `800 ${Math.max(9, Math.min(13, finalRow * .34))}px Arial, sans-serif`;
      const maxChars = Math.max(7, Math.floor((finalWidth - 16) / 7.2));
      const seedText = options.showSeeds && options.seedingStyle !== "seedless" ? `${displayedSeed(entry, options.size, options.seedingStyle)} ` : "";
      const rawLabel = `${seedText}${entry.name}`;
      const label = rawLabel.length > maxChars ? rawLabel.slice(0, maxChars - 1) + "…" : rawLabel;
      ctx.fillText(label, finalX + 8, y + finalRow * .62);
    });

    const champion = finalWinnerId ? contestantById.get(finalWinnerId) : null;
    const champY = Math.min(contentBottom - 6, finalTop + finalHeight + 34);
    ctx.textAlign = "center";
    ctx.fillStyle = options.theme.winnerMarkColor || "#ef4444";
    ctx.font = `900 ${options.format === "square" ? 18 : 15}px Arial, sans-serif`;
    ctx.fillText(champion ? `★ ${champion.name}` : "CHAMPION TBD", centerX, champY);
    ctx.fillStyle = "#9fb0c8";
    ctx.font = "700 8px Arial, sans-serif";
    ctx.fillText("FATBRACKETS CHAMPION", centerX, champY + 14);
    ctx.textAlign = "left";
    ctx.setLineDash([]);
  }
  ctx.fillStyle="#aebbd0";ctx.font="700 15px Arial, sans-serif";ctx.fillText("Fill it out • Remix it • Share it",48,height-28);ctx.textAlign="right";ctx.fillText("fatbrackets.com",width-48,height-28);ctx.textAlign="left";
  return await new Promise<Blob>((resolve,reject)=>canvas.toBlob((blob)=>blob?resolve(blob):reject(new Error("Could not create share image.")),"image/png",.94));
}

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [imageAdminId, setImageAdminId] = useState<string | null>(null);
  const [view, setView] = useState<View>("explore");
  const [viewHistory, setViewHistory] = useState<View[]>([]);
  const [loading, setLoading] = useState(true);
  const [exploreLoading, setExploreLoading] = useState(true);
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [publicBrackets, setPublicBrackets] = useState<Tournament[]>([]);
  const [tournamentId, setTournamentId] = useState<string | null>(null);
  const [activeTournament, setActiveTournament] = useState<Tournament | null>(null);
  const [tournamentName, setTournamentName] = useState("");
  const [size, setSize] = useState(16);
  const [contestants, setContestants] = useState<Contestant[]>(blankContestants(16));
  const [tags, setTags] = useState<string[]>(["Undefined"]);
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [seedingStyle, setSeedingStyle] = useState<SeedingStyle>("regional");
  const [regionNames, setRegionNames] = useState<string[]>(defaultRegionNames(16));
  const [winners, setWinners] = useState<WinnerMap>({});
  const [selectedSeed, setSelectedSeed] = useState<number | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [pickSaveStates, setPickSaveStates] = useState<Record<string, PickSaveStatus>>({});
  const pickQueueRef = useRef<PickAutosave | null>(null);
  if (!pickQueueRef.current) pickQueueRef.current = new PickAutosave((key, state) =>
    setPickSaveStates(previous => ({ ...previous, [key]: state })));
  const pickQueue = pickQueueRef.current;
  const pickKey = session && tournamentId && activeTournament?.owner_id === session.user.id
    ? `${session.user.id}:${tournamentId}` : null;
  const latestWinnersRef = useRef(winners);
  useEffect(() => { latestWinnersRef.current = winners; }, [winners]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (pickQueue.dirty()) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pickQueue]);

  // Let an in-flight save finish before leaving or signing out. On failure,
  // stay on the bracket so the owner can retry without losing their picks.
  function afterPickSaves(action: () => void) {
    if (!pickKey || !pickQueue.dirty(pickKey)) { action(); return; }
    void pickQueue.wait(pickKey).then(ok => {
      if (ok) action();
      else window.alert("Your latest picks have not been saved. Use Retry before leaving this bracket.");
    });
  }

  const [search, setSearch] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [authMessage, setAuthMessage] = useState("");
  const [appSettings, setAppSettings] = useState<AppSettings>(loadAppSettings);
  const [bracketTheme, setBracketTheme] = useState<BracketTheme>(defaultBracketTheme);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoadError, setProfileLoadError] = useState("");
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [favoriteBrackets, setFavoriteBrackets] = useState<Tournament[]>([]);
  const [publicProfile, setPublicProfile] = useState<UserProfile | null>(null);
  const [publicProfileBrackets, setPublicProfileBrackets] = useState<Tournament[]>([]);
  const [activeOwnerProfile, setActiveOwnerProfile] = useState<UserProfile | null>(null);
  const [fillMode, setFillMode] = useState(false);
  const [submissionWinners, setSubmissionWinners] = useState<WinnerMap>({});
  const [submissionState, setSubmissionState] = useState<SaveState>("idle");
  const [recentSubmissions, setRecentSubmissions] = useState<Array<BracketSubmission & { tournaments?: Tournament | Tournament[] | null }>>([]);
  const sharedRouteHandledRef = useRef(false);
  const [competitionId, setCompetitionId] = useState<string | null>(null);
  const [competitionSource, setCompetitionSource] = useState<string | null>(null);
  const [competitionVisit, setCompetitionVisit] = useState(0);
  const [competitionCreate, setCompetitionCreate] = useState(false);
  const [profileTab, setProfileTab] = useState<"profile" | "favorites">("profile");
  function openCompetitions(id: string | null = null, source: string | null = null, create = false) {
    setCompetitionId(id); setCompetitionSource(source); setCompetitionCreate(create || Boolean(source)); setCompetitionVisit(v => v + 1);
    navigate("competitions");
  }

  function navigate(nextView: View, options?: { replace?: boolean }) {
    if (nextView === view) return;
    const change = () => {
      if (!options?.replace) setViewHistory((history) => [...history, view].slice(-30));
      setView(nextView);
    };
    if (view === "bracket") afterPickSaves(change);
    else change();
  }

  function goBack() {
    const change = () => setViewHistory((history) => {
      if (!history.length) return history;
      const previous = history[history.length - 1];
      setView(previous);
      if (previous === "dashboard") loadDashboard();

      return history.slice(0, -1);
    });
    if (view === "bracket") afterPickSaves(change);
    else change();
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) setTournaments([]);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const id = session?.user.id;
    setImageAdminId(null);
    if (id) void supabase.rpc("is_image_library_admin").then(({ data, error }) => {
      if (!cancelled && !error && data === true) setImageAdminId(id);
    });
    return () => { cancelled = true; };
  }, [session?.user.id]);

  useEffect(() => {
    if (session) { loadDashboard(); loadProfile(); loadFavorites(); loadRecentSubmissions(); }
    else { setProfile(null); setFavoriteIds([]); setFavoriteBrackets([]); }
  }, [session]);

  useEffect(() => { if (view === "explore") void loadExplore(); }, [view, session?.user.id]);

  useEffect(() => {
    if (sharedRouteHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const competition = params.get("competition");
    if (competition) {
      sharedRouteHandledRef.current = true;
      openCompetitions(competition);
      return;
    }
    const key = params.get("bracket");
    if (!key) return;
    sharedRouteHandledRef.current = true;
    (async () => {
      let { data } = await supabase.from("tournaments")
        .select("id,owner_id,name,slug,bracket_size,status,visibility,tags,voting_enabled,updated_at,cloned_from_id,cloned_from_name,theme_json")
        .eq("slug", key).eq("visibility", "public").maybeSingle();
      if (!data && /^[0-9a-f-]{20,}$/i.test(key)) {
        const result = await supabase.from("tournaments")
          .select("id,owner_id,name,slug,bracket_size,status,visibility,tags,voting_enabled,updated_at,cloned_from_id,cloned_from_name,theme_json")
          .eq("id", key).eq("visibility", "public").maybeSingle();
        data = result.data;
      }
      if (data) await openTournament(data as Tournament, "bracket");
    })();
  }, []);

  async function loadProfile() {
    if (!session) return;
    const { data, error } = await supabase.from("profiles").select("id,display_name,first_name,last_name,location,bio,avatar_url").eq("id", session.user.id).maybeSingle();
    setProfileLoadError(error ? messageFromError(error, "Could not load profile.") : "");
    if (!error || profile?.id !== session.user.id) setProfile(normalizeProfile(session.user.id, data));
  }

  async function loadFavorites() {
    if (!session) return;
    const { data } = await supabase.from("bracket_favorites").select("tournament_id,tournaments(id,owner_id,name,slug,bracket_size,status,visibility,tags,voting_enabled,updated_at,cloned_from_id,cloned_from_name,theme_json)").eq("user_id", session.user.id).order("created_at", { ascending: false });
    const rows = (data ?? []) as unknown as Array<{ tournament_id: string; tournaments: Tournament | Tournament[] | null }>;
    setFavoriteIds(rows.map((row) => row.tournament_id));
    setFavoriteBrackets(rows.map((row) => Array.isArray(row.tournaments) ? row.tournaments[0] : row.tournaments).filter(Boolean) as Tournament[]);
  }

  async function toggleFavorite(tournament: Tournament) {
    if (!session) { setAuthOpen(true); return; }
    if (favoriteIds.includes(tournament.id)) await supabase.from("bracket_favorites").delete().eq("user_id", session.user.id).eq("tournament_id", tournament.id);
    else await supabase.from("bracket_favorites").insert({ user_id: session.user.id, tournament_id: tournament.id });
    await loadFavorites();
  }

  async function saveProfile(next: UserProfile) {
    if (!session || session.user.id !== next.id) throw new Error("Please sign in again.");
    const displayName = next.display_name.trim() || [next.first_name, next.last_name].filter(Boolean).join(" ").trim();
    const payload = { ...next, id: session.user.id, display_name: displayName, updated_at: new Date().toISOString() };
    const { data, error } = await supabase.from("profiles").upsert(payload, { onConflict: "id" }).select("id,display_name,first_name,last_name,location,bio,avatar_url").single();
    if (error) throw error;
    const saved = normalizeProfile(session.user.id, data);
    setProfile(saved);
    return saved;
  }

  async function loadRecentSubmissions() {
    if (!session) return;
    const { data } = await supabase.from("bracket_submissions")
      .select("id,tournament_id,user_id,picks,champion_id,submitted_at,updated_at,tournaments(id,owner_id,name,slug,bracket_size,status,visibility,tags,voting_enabled,updated_at,cloned_from_id,cloned_from_name,theme_json)")
      .eq("user_id", session.user.id)
      .order("submitted_at", { ascending: false })
      .limit(8);
    setRecentSubmissions((data ?? []) as unknown as Array<BracketSubmission & { tournaments?: Tournament | Tournament[] | null }>);
  }

  async function openUserProfile(userId: string) {
    const [{ data: person }, { data: brackets }] = await Promise.all([
      supabase.from("profiles").select("id,display_name,first_name,last_name,location,bio,avatar_url").eq("id", userId).maybeSingle(),
      supabase.from("tournaments").select("id,owner_id,name,slug,bracket_size,status,visibility,tags,voting_enabled,updated_at,cloned_from_id,cloned_from_name,theme_json").eq("owner_id", userId).eq("visibility", "public").order("updated_at", { ascending: false }).limit(12),
    ]);
    setPublicProfile(person ? ({ ...person, id: userId, display_name: person.display_name ?? "", first_name: person.first_name ?? "", last_name: person.last_name ?? "", location: person.location ?? "", bio: person.bio ?? "", avatar_url: person.avatar_url ?? "" } as UserProfile) : null);
    setPublicProfileBrackets((brackets ?? []) as Tournament[]);
    navigate("public-profile");
  }

  async function uploadProfileAvatar(source: ImageUploadPayload) {
    if (!session) throw new Error("Please sign in again.");
    const processed = source instanceof File ? await processContestantImage(source) : source.processed;
    const path = `${session.user.id}/${processed.hash}.webp`;
    const { error: uploadError } = await supabase.storage.from("profile-avatars").upload(path, processed.blob, { contentType: "image/webp", cacheControl: "31536000", upsert: true });
    if (uploadError) throw uploadError;
    const { data } = supabase.storage.from("profile-avatars").getPublicUrl(path);
    // Persist only the avatar, never an older copy of the user's editable details.
    const { error } = await supabase.from("profiles").upsert({ id: session.user.id, avatar_url: data.publicUrl, updated_at: new Date().toISOString() }, { onConflict: "id", defaultToNull: false }).select("id").single();
    if (error) throw error;
    setProfile(current => current?.id === session.user.id ? { ...current, avatar_url: data.publicUrl } : current);
    return data.publicUrl;
  }

  async function loadDashboard() {
    setLoading(true);
    const { data } = await supabase
      .from("tournaments")
      .select("id,owner_id,name,slug,bracket_size,status,visibility,tags,voting_enabled,updated_at,cloned_from_id,cloned_from_name,theme_json")
      .eq("owner_id", session?.user.id ?? "")
      .order("updated_at", { ascending: false });
    setTournaments((data ?? []) as Tournament[]);
    setLoading(false);
  }

  async function loadExplore() {
    setExploreLoading(true);
    const { data } = await supabase
      .from("tournaments")
      .select("id,owner_id,name,slug,bracket_size,status,visibility,tags,voting_enabled,updated_at,cloned_from_id,cloned_from_name,theme_json")
      .eq("visibility", "public")
      .in("status", ["published", "completed"])
      .order("updated_at", { ascending: false })
      .limit(12);
    setPublicBrackets((data ?? []) as Tournament[]);
    setExploreLoading(false);
  }

  const [builderImageStart, setBuilderImageStart] = useState(false);

  function newTournament(importImage = false) {
    setBuilderImageStart(importImage === true);
    setTournamentId(null);
    setActiveTournament(null);
    setTournamentName("");
    setSize(16);
    setContestants(blankContestants(16));
    setTags(["Undefined"]);
    setVisibility("private");
    setSeedingStyle("regional");
    setRegionNames(defaultRegionNames(16));
    setWinners({});
    setSelectedSeed(null);
    setSaveState("idle");
    setBracketTheme(defaultBracketTheme);
    navigate("builder");
  }

  async function openTournament(tournament: Tournament, targetView: "manage" | "bracket" = "manage") {
    const requestedKey = session && tournament.owner_id === session.user.id ? `${session.user.id}:${tournament.id}` : null;
    for (const key of new Set([pickKey, requestedKey])) {
      if (key && pickQueue.dirty(key) && !await pickQueue.wait(key)) {
        window.alert("Your latest picks have not been saved. Retry the save before opening another bracket.");
        return;
      }
    }
    const previousBracketId = window.localStorage.getItem(lastBracketKey);
    if (previousBracketId && previousBracketId !== tournament.id) {
      window.localStorage.setItem(nextMatchupModeKey, "false");
    }
    window.localStorage.setItem(lastBracketKey, tournament.id);
    setLoading(true);
    setFillMode(false);
    setSubmissionWinners({});
    setSubmissionState("idle");
    const [{ data: contestantRows }, { data: matchRows }, { data: ownerProfile }] = await Promise.all([
      supabase.from("contestants").select("*").eq("tournament_id", tournament.id).order("seed"),
      supabase.from("matches").select("round_number,match_number,winner_id").eq("tournament_id", tournament.id),
      supabase.from("profiles").select("id,display_name,first_name,last_name,location,bio,avatar_url").eq("id", tournament.owner_id).maybeSingle(),
    ]);
    setActiveOwnerProfile(ownerProfile ? ({ ...ownerProfile, id: tournament.owner_id, display_name: ownerProfile.display_name ?? "", first_name: ownerProfile.first_name ?? "", last_name: ownerProfile.last_name ?? "", location: ownerProfile.location ?? "", bio: ownerProfile.bio ?? "", avatar_url: ownerProfile.avatar_url ?? "" } as UserProfile) : null);
    const slots = blankContestants(tournament.bracket_size);
    (contestantRows ?? []).forEach((row) => {
      slots[row.seed - 1] = {
        id: row.id,
        seed: row.seed,
        name: row.name,
        shortName: row.short_name ?? "",
        details: row.details ?? "",
        imageUrl: row.image_url ?? "",
        imageAssetId: row.image_asset_id ?? null,
        accentColor: row.accent_color ?? colors[(row.seed - 1) % colors.length],
        overallSeed: row.seed,
      };
    });
    const loadedWinners: WinnerMap = {};
    (matchRows ?? []).forEach((row) => {
      if (row.winner_id) loadedWinners[matchKey(row.round_number, row.match_number - 1)] = row.winner_id;
    });
    setTournamentId(tournament.id);
    setActiveTournament(tournament);
    setBracketTheme({ ...defaultBracketTheme, ...(tournament.theme_json ?? {}) });
    setTournamentName(tournament.name);
    setSize(tournament.bracket_size);
    setTags(tournament.tags?.length ? tournament.tags : ["Undefined"]);
    setVisibility(tournament.visibility === "public" ? "public" : "private");
    const storedRegions = window.localStorage.getItem(`fatbrackets:regions:${tournament.id}`);
    try {
      setRegionNames(storedRegions ? JSON.parse(storedRegions) : defaultRegionNames(tournament.bracket_size));
    } catch {
      setRegionNames(defaultRegionNames(tournament.bracket_size));
    }
    const storedSeedingStyle = window.localStorage.getItem(`fatbrackets:seeding-style:${tournament.id}`) as SeedingStyle | null;
    const nextSeedingStyle: SeedingStyle = storedSeedingStyle === "overall" || storedSeedingStyle === "seedless" ? storedSeedingStyle : "regional";
    setSeedingStyle(nextSeedingStyle);
    const storedOverallSeeds = window.localStorage.getItem(`fatbrackets:overall-seeds:${tournament.id}`);
    try {
      const overallSeeds: number[] = storedOverallSeeds ? JSON.parse(storedOverallSeeds) : [];
      slots.forEach((item, index) => {
        item.overallSeed = overallSeeds[index] || overallSeedForSlot(item.seed, tournament.bracket_size);
      });
    } catch {
      slots.forEach((item) => { item.overallSeed = overallSeedForSlot(item.seed, tournament.bracket_size); });
    }
    const storedLocks = window.localStorage.getItem(`fatbrackets:locks:${tournament.id}`);
    try {
      const lockedSeeds = new Set<number>(storedLocks ? JSON.parse(storedLocks) : []);
      slots.forEach((item) => { item.locked = lockedSeeds.has(item.seed); });
    } catch {
      // Ignore malformed local lock preferences.
    }
    setContestants(slots);
    setWinners(loadedWinners);
    setSelectedSeed(null);
    setSaveState("saved");
    const canManage = Boolean(session && tournament.owner_id === session.user.id);
    navigate(targetView === "manage" && !canManage ? "bracket" : targetView);
    setLoading(false);
  }

  async function openOriginalBracket(originalId: string) {
    const { data, error } = await supabase
      .from("tournaments")
      .select("id,owner_id,name,slug,bracket_size,status,visibility,tags,voting_enabled,updated_at,cloned_from_id,cloned_from_name,theme_json")
      .eq("id", originalId)
      .single();
    if (error || !data) {
      window.alert("The original bracket is no longer available.");
      return;
    }
    await openTournament(data as Tournament, "bracket");
  }

  async function cloneTournament(source: Tournament) {
    if (!session) {
      setAuthOpen(true);
      return;
    }
    setLoading(true);
    const { data: sourceContestants, error: contestantError } = await supabase
      .from("contestants")
      .select("seed,name,short_name,details,image_url,image_asset_id,accent_color")
      .eq("tournament_id", source.id)
      .order("seed");
    if (contestantError) {
      setLoading(false);
      window.alert(`Could not clone bracket: ${contestantError.message}`);
      return;
    }
    const clonedTags = Array.from(new Set([...(source.tags ?? ["Undefined"]), "Remixed"]));
    const cloneName = `${source.name} (Remix)`;
    const slug = `${source.slug || source.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-clone-${crypto.randomUUID().slice(0, 8)}`;
    const { data: cloned, error: cloneError } = await supabase
      .from("tournaments")
      .insert({
        owner_id: session.user.id,
        name: cloneName.slice(0, 80),
        slug,
        bracket_size: source.bracket_size,
        tags: clonedTags,
        visibility: "private",
        status: "draft",
        voting_enabled: false,
        cloned_from_id: source.id,
        cloned_from_name: source.name,
      })
      .select("id,owner_id,name,slug,bracket_size,status,visibility,tags,voting_enabled,updated_at,cloned_from_id,cloned_from_name,theme_json")
      .single();
    if (cloneError || !cloned) {
      setLoading(false);
      window.alert(`Could not clone bracket: ${cloneError?.message ?? "Unknown error"}`);
      return;
    }
    if (sourceContestants?.length) {
      const { error: copyError } = await supabase.from("contestants").insert(sourceContestants.map((item) => ({
        tournament_id: cloned.id,
        seed: item.seed,
        name: item.name,
        short_name: item.short_name,
        details: item.details,
        image_url: item.image_url,
        image_asset_id: item.image_asset_id,
        accent_color: item.accent_color,
      })));
      if (copyError) {
        await supabase.from("tournaments").delete().eq("id", cloned.id);
        setLoading(false);
        window.alert(`Could not copy contestants: ${copyError.message}`);
        return;
      }
    }
    setLoading(false);
    await loadDashboard();
    await openTournament(cloned as Tournament, "manage");
  }

  async function deleteTournament(id: string) {
    if (!session || activeTournament?.owner_id !== session.user.id) {
      window.alert("Only the bracket owner can delete this bracket.");
      return;
    }
    if (!window.confirm("Delete this bracket permanently? This cannot be undone.")) return;
    const { error } = await supabase.from("tournaments").delete().eq("id", id).eq("owner_id", session.user.id);
    if (error) {
      window.alert(`Could not delete bracket: ${error.message}`);
      return;
    }
    setTournaments((current) => current.filter((item) => item.id !== id));
    setTournamentId(null);
    setView("dashboard");
    await loadDashboard();
  }

  async function clearBracket() {
    if (!session || activeTournament?.owner_id !== session.user.id) {
      window.alert("Only the bracket owner can clear this bracket.");
      return;
    }
    if (!window.confirm("Clear every selected winner and reset this bracket? Contestants and seeds will stay in place.")) return;
    if (!tournamentId || !pickKey) return;
    latestWinnersRef.current = {};
    setWinners({});
    const id = tournamentId;
    void pickQueue.enqueue(pickKey, async () => {
      const { error } = await supabase.from("matches").delete().eq("tournament_id", id);
      if (error) throw error;
    });
  }

  function changeSize(nextSize: number) {
    setSize(nextSize);
    setContestants((current) =>
      blankContestants(nextSize).map((slot, index) => current[index] ? { ...current[index], seed: index + 1, overallSeed: current[index].overallSeed ?? index + 1 } : slot),
    );
    setRegionNames((current) => {
      const defaults = defaultRegionNames(nextSize);
      return defaults.map((name, index) => current[index] || name);
    });
    setWinners({});
    setSaveState("idle");
  }

  function updateContestant(seed: number, patch: Partial<Contestant>) {
    setContestants((current) => current.map((item) => item.seed === seed ? { ...item, ...patch } : item));
    setSaveState("idle");
  }

  function randomize() {
    const shuffled = [...contestants].sort(() => Math.random() - 0.5);
    setContestants(shuffled.map((item, index) => ({ ...item, seed: index + 1 })));
    setWinners({});
    setSaveState("idle");
  }

  function invalidatePlayedBracket() {
    if (!Object.keys(winners).length) return true;
    const approved = window.confirm("Changing seeds or regions will reset the current matchup results. Continue?");
    if (approved) setWinners({});
    return approved;
  }

  function swapContestants(fromSeed: number, toSeed: number) {
    if (fromSeed === toSeed || !invalidatePlayedBracket()) return;
    setContestants((current) => {
      const from = current[fromSeed - 1];
      const to = current[toSeed - 1];
      if (!from || !to) return current;
      const content = (item: Contestant) => ({
        name: item.name,
        shortName: item.shortName,
        details: item.details,
        imageUrl: item.imageUrl,
        accentColor: item.accentColor,
        locked: item.locked,
        overallSeed: item.overallSeed,
      });
      const next = [...current];
      next[fromSeed - 1] = {
        ...from,
        ...content(to),
        seed: fromSeed,
        overallSeed: size < 32 ? fromSeed : to.overallSeed,
      };
      next[toSeed - 1] = {
        ...to,
        ...content(from),
        seed: toSeed,
        overallSeed: size < 32 ? toSeed : from.overallSeed,
      };
      return next;
    });
    setSaveState("idle");
  }

  function toggleLock(seed: number) {
    setContestants((current) => current.map((item) => item.seed === seed ? { ...item, locked: !item.locked } : item));
  }

  function randomizeRange(startSeed = 1, endSeed = size) {
    if (!invalidatePlayedBracket()) return;
    setContestants((current) => {
      const next = [...current];
      const indexes = next
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => item.seed >= startSeed && item.seed <= endSeed && !item.locked)
        .map(({ index }) => index);
      const values = indexes.map((index) => ({
        name: next[index].name,
        shortName: next[index].shortName,
        details: next[index].details,
        imageUrl: next[index].imageUrl,
        accentColor: next[index].accentColor,
        locked: next[index].locked,
      }));
      for (let index = values.length - 1; index > 0; index--) {
        const randomIndex = Math.floor(Math.random() * (index + 1));
        [values[index], values[randomIndex]] = [values[randomIndex], values[index]];
      }
      indexes.forEach((slotIndex, index) => { next[slotIndex] = { ...next[slotIndex], ...values[index], overallSeed: overallSeedForSlot(next[slotIndex].seed, size) }; });
      return next;
    });
    setSaveState("idle");
  }

  function changeSeedingStyle(nextStyle: SeedingStyle) {
    if (nextStyle === seedingStyle) return;
    if (!invalidatePlayedBracket()) return;
    if (nextStyle === "overall" && size >= 32) {
      setContestants((current) => {
        const ranked = [...current].sort((a, b) => (a.overallSeed ?? a.seed) - (b.overallSeed ?? b.seed));
        const next = blankContestants(size);
        ranked.forEach((item, index) => {
          const overallSeed = index + 1;
          const slotSeed = slotForOverallSeed(overallSeed, size);
          next[slotSeed - 1] = { ...item, seed: slotSeed, overallSeed };
        });
        return next;
      });
    } else {
      setContestants((current) => current.map((item) => ({ ...item, overallSeed: item.overallSeed ?? overallSeedForSlot(item.seed, size) })));
    }
    setSeedingStyle(nextStyle);
    setSaveState("idle");
  }

  async function storeProcessedContestantImage(contestant: Contestant | undefined, processed: ProcessedImage, label: string) {
    if (!session) throw new Error("Sign in to save images.");
    const { data: existing } = await supabase.from("image_assets").select("id,public_url").eq("content_hash", processed.hash).maybeSingle();
    if (existing) return { imageUrl: existing.public_url, imageAssetId: existing.id as string };

    const path = `${session.user.id}/library/${processed.hash}.webp`;
    const { error: uploadError } = await supabase.storage.from("contestant-images").upload(path, processed.blob, { contentType: "image/webp", cacheControl: "31536000", upsert: false });
    if (uploadError && !uploadError.message.toLowerCase().includes("already exists")) throw uploadError;
    const { data: publicData } = supabase.storage.from("contestant-images").getPublicUrl(path);
    const normalizedName = (contestant?.name || label.replace(/\.[^.]+$/, "")).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const { data: asset, error: assetError } = await supabase.from("image_assets").insert({
      owner_id: session.user.id,
      label: contestant?.name || label,
      normalized_name: normalizedName,
      storage_path: path,
      public_url: publicData.publicUrl,
      content_hash: processed.hash,
      width: processed.width,
      height: processed.height,
      file_size: processed.blob.size,
      mime_type: "image/webp",
    }).select("id,public_url").single();
    if (assetError) throw assetError;
    return { imageUrl: asset.public_url as string, imageAssetId: asset.id as string };
  }

  async function uploadContestantImage(seed: number, source: ImageUploadPayload) {
    if (!session) { setAuthOpen(true); return; }
    let activeId = tournamentId;
    if (!activeId) activeId = await saveTournament();
    if (!activeId) return;
    setSaveState("saving");
    try {
      const contestant = contestants.find((item) => item.seed === seed);
      const processed = source instanceof File ? await processContestantImage(source) : source.processed;
      const label = source instanceof File ? source.name : source.label;
      const stored = await storeProcessedContestantImage(contestant, processed, label);
      updateContestant(seed, stored);
      setSaveState("idle");
    } catch (error) {
      console.error(error);
      window.alert(error instanceof Error ? error.message : "Could not upload image.");
      setSaveState("error");
    }
  }

  async function cacheLegacyContestantImages() {
    if (!session) { setAuthOpen(true); return { total: 0, cached: 0, failed: 0 }; }
    const legacy = contestants.filter((item) => item.name && isLegacyContestantImage(item));
    if (!legacy.length) return { total: 0, cached: 0, failed: 0 };

    const updates = new Map<number, Partial<Contestant>>();
    let failed = 0;
    for (const contestant of legacy) {
      try {
        const blob = await fetchImageBlobForImport(contestant.imageUrl);
        const extension = blob.type.split("/")[1] || "jpg";
        const file = new File([blob], `${contestant.name || `entry-${contestant.seed}`}.${extension}`, { type: blob.type });
        const processed = await processContestantImage(file);
        const stored = await storeProcessedContestantImage(contestant, processed, file.name);
        updates.set(contestant.seed, stored);
      } catch (error) {
        failed += 1;
        console.warn(`Could not cache legacy image for ${contestant.name}`, contestant.imageUrl, error);
      }
    }

    if (updates.size) {
      setContestants((current) => current.map((item) => updates.has(item.seed) ? { ...item, ...updates.get(item.seed) } : item));
      setSaveState("idle");
    }
    return { total: legacy.length, cached: updates.size, failed };
  }

  async function saveTournament(): Promise<string | null> {
    if (!session) {
      setAuthOpen(true);
      return null;
    }
    if (!tournamentName.trim()) return null;
    setSaveState("saving");
    let activeId = tournamentId;
    if (activeId) {
      if (activeTournament?.owner_id !== session.user.id) {
        return failSave("Only the bracket owner can edit this bracket.");
      }
      const { error } = await supabase
        .from("tournaments")
        .update({ name: tournamentName.trim(), bracket_size: size, tags, visibility, status: visibility === "public" ? "published" : "draft", theme_json: bracketTheme, updated_at: new Date().toISOString() })
        .eq("id", activeId)
        .eq("owner_id", session.user.id);
      if (error) return failSave();
    } else {
      const slug = `${tournamentName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "tournament"}-${crypto.randomUUID().slice(0, 8)}`;
      const { data, error } = await supabase
        .from("tournaments")
        .insert({ owner_id: session.user.id, name: tournamentName.trim(), slug, bracket_size: size, tags, visibility, status: visibility === "public" ? "published" : "draft", voting_enabled: false, theme_json: bracketTheme })
        .select("id,owner_id,name,slug,bracket_size,status,visibility,tags,voting_enabled,updated_at,cloned_from_id,cloned_from_name,theme_json")
        .single();
      if (error || !data) return failSave();
      activeId = data.id;
      setTournamentId(activeId);
      setActiveTournament(data as Tournament);
    }

    if (activeId && size >= 32) {
      window.localStorage.setItem(`fatbrackets:regions:${activeId}`, JSON.stringify(regionNames));
    }
    if (activeId) {
      window.localStorage.setItem(`fatbrackets:locks:${activeId}`, JSON.stringify(contestants.filter((item) => item.locked).map((item) => item.seed)));
      window.localStorage.setItem(`fatbrackets:seeding-style:${activeId}`, seedingStyle);
      window.localStorage.setItem(`fatbrackets:overall-seeds:${activeId}`, JSON.stringify(contestants.map((item) => item.overallSeed ?? overallSeedForSlot(item.seed, size))));
    }

    const removedIds = contestants.filter((item) => item.id && !item.name.trim()).map((item) => item.id as string);
    if (removedIds.length) {
      const { error } = await supabase.from("contestants").delete().in("id", removedIds);
      if (error) return failSave(error.message);
    }

    const filled = contestants.filter((item) => item.name.trim());
    if (filled.length) {
      // Existing contestants may have traded seed slots after a drag, randomize,
      // region move, or seeding-style change. Move those rows to unique temporary
      // seeds first so the database's (tournament_id, seed) constraint does not
      // reject an otherwise valid swap.
      const existing = filled.filter((item) => item.id);
      const temporaryResults = await Promise.all(existing.map((item, index) =>
        supabase
          .from("contestants")
          .update({ seed: size + index + 1, updated_at: new Date().toISOString() })
          .eq("id", item.id as string),
      ));
      const temporaryError = temporaryResults.find((result) => result.error)?.error;
      if (temporaryError) return failSave(temporaryError.message);

      const toPayload = (item: Contestant) => ({
        tournament_id: activeId,
        seed: item.seed,
        name: item.name.trim(),
        short_name: item.shortName.trim() || item.name.trim(),
        details: item.details.trim(),
        image_url: item.imageUrl.trim() || null,
        image_asset_id: item.imageAssetId ?? null,
        accent_color: item.accentColor,
        updated_at: new Date().toISOString(),
      });

      const existingRows = filled.filter((item) => item.id);
      const newRows = filled.filter((item) => !item.id);
      const savedRows: Array<{ id: string; seed: number }> = [];

      if (existingRows.length) {
        const { data, error } = await supabase
          .from("contestants")
          .upsert(existingRows.map((item) => ({
            id: item.id as string,
            ...toPayload(item),
          })), { onConflict: "id" })
          .select("id,seed");
        if (error) return failSave(error.message);
        savedRows.push(...((data ?? []) as Array<{ id: string; seed: number }>));
      }

      if (newRows.length) {
        // Do not send an id for brand-new contestants. PostgreSQL's
        // gen_random_uuid() default should create it on insert.
        const { data, error } = await supabase
          .from("contestants")
          .insert(newRows.map(toPayload))
          .select("id,seed");
        if (error) return failSave(error.message);
        savedRows.push(...((data ?? []) as Array<{ id: string; seed: number }>));
      }

      const bySeed = new Map(savedRows.map((row) => [row.seed, row]));
      setContestants((current) => current.map((item) => {
        const row = bySeed.get(item.seed);
        return row ? { ...item, id: row.id } : { ...item, id: item.name.trim() ? item.id : undefined };
      }));
    }

    setSaveState("saved");
    await loadDashboard();
    return activeId;
  }

  function failSave(message?: string) {
    console.error("FatBrackets save failed:", message || "Unknown save error");
    setSaveState("error");
    if (message) window.alert(`Could not save changes: ${message}`);
    return null;
  }

  async function openBracket() {
    const id = await saveTournament();
    if (!id) return;
    const previousBracketId = window.localStorage.getItem(lastBracketKey);
    if (previousBracketId && previousBracketId !== id) {
      window.localStorage.setItem(nextMatchupModeKey, "false");
    }
    window.localStorage.setItem(lastBracketKey, id);
    if (contestants.some((item) => !item.name.trim())) {
      setSaveState("error");
      return;
    }
    setSelectedSeed(null);
    setView("bracket");
  }

  const contestantById = useMemo(
    () => new Map(contestants.filter((item) => item.id).map((item) => [item.id as string, item])),
    [contestants],
  );

  function roundParticipants(round: number, match: number): Array<Contestant | null> {
    if (round === 1) {
      const order = firstRoundSlotOrder(size);
      return [contestants[order[match * 2] - 1] ?? null, contestants[order[match * 2 + 1] - 1] ?? null];
    }
    return [0, 1].map((offset) => {
      const winnerId = winners[matchKey(round - 1, match * 2 + offset)];
      return winnerId ? contestantById.get(winnerId) ?? null : null;
    });
  }

  function submissionParticipants(round: number, match: number): Array<Contestant | null> {
    if (round === 1) {
      const order = firstRoundSlotOrder(size);
      return [contestants[order[match * 2] - 1] ?? null, contestants[order[match * 2 + 1] - 1] ?? null];
    }
    return [0, 1].map((offset) => {
      const winnerId = submissionWinners[matchKey(round - 1, match * 2 + offset)];
      return winnerId ? contestantById.get(winnerId) ?? null : null;
    });
  }

  function updateWinnerMap(current: WinnerMap, round: number, match: number, contestant: Contestant) {
    if (!contestant.id) return current;
    const next: WinnerMap = { ...current, [matchKey(round, match)]: contestant.id };
    const rounds = Math.log2(size);
    const order = firstRoundSlotOrder(size);
    for (let currentRound = 1; currentRound <= rounds; currentRound++) {
      const matchCount = size / 2 ** currentRound;
      for (let currentMatch = 0; currentMatch < matchCount; currentMatch++) {
        const participantIds = currentRound === 1
          ? [contestants[order[currentMatch * 2] - 1]?.id, contestants[order[currentMatch * 2 + 1] - 1]?.id]
          : [next[matchKey(currentRound - 1, currentMatch * 2)], next[matchKey(currentRound - 1, currentMatch * 2 + 1)]];
        const key = matchKey(currentRound, currentMatch);
        if (next[key] && !participantIds.includes(next[key])) delete next[key];
      }
    }
    return next;
  }

  function selectSubmissionWinner(round: number, match: number, contestant: Contestant) {
    setSubmissionWinners((current) => updateWinnerMap(current, round, match, contestant));
    setSubmissionState("idle");
  }

  async function beginFillOut() {
    if (!session) { setAuthOpen(true); return; }
    if (!tournamentId) return;
    const { data } = await supabase.from("bracket_submissions").select("picks").eq("tournament_id", tournamentId).eq("user_id", session.user.id).maybeSingle();
    setSubmissionWinners((data?.picks as WinnerMap | null) ?? {});
    setFillMode(true);
    setSubmissionState(data ? "saved" : "idle");
  }

  async function submitFilledBracket() {
    if (!session || !tournamentId) { setAuthOpen(true); return; }
    const championId = submissionWinners[matchKey(Math.log2(size), 0)] ?? null;
    if (!championId) { window.alert("Complete the bracket and choose a champion before submitting."); return; }
    setSubmissionState("saving");
    const payload = { tournament_id: tournamentId, user_id: session.user.id, picks: submissionWinners, champion_id: championId, submitted_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    const { error } = await supabase.from("bracket_submissions").upsert(payload, { onConflict: "tournament_id,user_id" });
    setSubmissionState(error ? "error" : "saved");
    if (!error) await loadRecentSubmissions();
  }

  function selectWinner(round: number, match: number, contestant: Contestant) {
    if (!pickKey || !tournamentId || !contestant.id) return;
    const next = updateWinnerMap(latestWinnersRef.current, round, match, contestant);
    latestWinnersRef.current = next;
    setWinners(next);
    queueBracketPicks(tournamentId, pickKey, next);
  }

  function queueBracketPicks(id: string, key: string, picks: WinnerMap) {
    const rounds = Math.log2(size);
    const order = firstRoundSlotOrder(size);
    const updatedAt = new Date().toISOString();
    const rows: Array<{ tournament_id: string; round_number: number; match_number: number; contestant_one_id: string | null; contestant_two_id: string | null; winner_id: string | null; updated_at: string }> = [];
    // Build from the exact new pick snapshot, not the previous render.
    // Include null winners for invalidated downstream matchups.
    for (let round = 1; round <= rounds; round++) {
      const matchCount = size / 2 ** round;
      for (let match = 0; match < matchCount; match++) {
        const [one, two] = round === 1
          ? [contestants[order[match * 2] - 1]?.id, contestants[order[match * 2 + 1] - 1]?.id]
          : [picks[matchKey(round - 1, match * 2)], picks[matchKey(round - 1, match * 2 + 1)]];
        rows.push({
          tournament_id: id,
          round_number: round,
          match_number: match + 1,
          contestant_one_id: one ?? null,
          contestant_two_id: two ?? null,
          winner_id: picks[matchKey(round, match)] ?? null,
          updated_at: updatedAt,
        });
      }
    }
    void pickQueue.enqueue(key, async () => {
      const { error } = await supabase.from("matches").upsert(rows, { onConflict: "tournament_id,round_number,match_number" });
      if (error) throw error;
    });
  }

  function updateAppSettings(nextSettings: AppSettings) {
    setAppSettings(nextSettings);
    window.localStorage.setItem("fatbrackets:admin-settings", JSON.stringify(nextSettings));
  }

  const activeIsOwner = Boolean(session && activeTournament?.owner_id === session.user.id);

  async function authenticate() {
    setAuthMessage("");
    const result = authMode === "signup"
      ? await supabase.auth.signUp({ email, password })
      : await supabase.auth.signInWithPassword({ email, password });
    if (result.error) return setAuthMessage(result.error.message);
    if (authMode === "signup" && !result.data.session) return setAuthMessage("Check your email to confirm your account.");
    setAuthOpen(false);
  }

  return (
    <main className={view === "bracket" ? "liveBracketWorkspace" : undefined}>
      <AppHeader
        session={session}
        view={view}
        canGoBack={viewHistory.length > 0}
        onBack={goBack}
        onDashboard={() => { navigate("dashboard"); loadDashboard(); }}
        onExplore={() => navigate("explore")}
        onCompetitions={() => openCompetitions()}
        onAdmin={() => navigate("admin")}
        onProfile={() => { setProfileTab("profile"); navigate("profile"); }}
        onFavorites={() => { setProfileTab("favorites"); navigate("profile"); }}
        onCreateBracket={() => session ? afterPickSaves(() => newTournament()) : setAuthOpen(true)}
        onCreateCompetition={() => session ? openCompetitions(null,null,true) : setAuthOpen(true)}
        onSignOut={() => afterPickSaves(() => { void supabase.auth.signOut().then(() => navigate("explore")); })}
        profileName={profile?.display_name || [profile?.first_name, profile?.last_name].filter(Boolean).join(" ")}
        onSignIn={() => setAuthOpen(true)}
      />

      {view === "dashboard" && (
        <Dashboard
          loading={loading}
          session={session}
          tournaments={tournaments}
          onNew={session ? () => newTournament() : () => setAuthOpen(true)}
          onNewImage={session ? () => newTournament(true) : () => setAuthOpen(true)}
          onOpen={(item) => openTournament(item, "bracket")}
          onManage={(item) => openTournament(item, "manage")}
          onClone={cloneTournament}
          onOpenOriginal={openOriginalBracket}
          onCompetition={(item) => openCompetitions(null,item.id)}
        />
      )}

      {view === "explore" && (
        <Explore
          loading={exploreLoading}
          brackets={publicBrackets}
          onCompetitions={() => openCompetitions()}
          onOpenCompetition={(id) => openCompetitions(id)}
          onOpen={(item) => openTournament(item, "bracket")}
          onCreate={session ? newTournament : () => setAuthOpen(true)}
          onClone={cloneTournament}
          onOpenOriginal={openOriginalBracket}
          canClone={Boolean(session)}
          currentUserId={session?.user.id ?? null}
          favoriteIds={favoriteIds}
          onFavorite={toggleFavorite}
        />
      )}

      {view === "competitions" && (
        <CompetitionManager key={competitionVisit} userId={session?.user.id ?? null}
          initialId={competitionId} initialSource={competitionSource} initialCreate={competitionCreate} onDetailChange={setCompetitionId}
          renderCanvas={(props) => <CompetitionBracketCanvas {...props} settings={appSettings} />}
          onSignIn={() => setAuthOpen(true)} onOpenSource={openOriginalBracket} />
      )}

      {view === "builder" && (
        <Builder
          contestants={contestants}
          initialEntryMethod={builderImageStart ? "image" : "manual"}
          onImportImage={(names, nextSize, title) => {
            const order = firstRoundSlotOrder(nextSize);
            const slots = blankContestants(nextSize);
            order.forEach((slot, index) => {
              const name = names[index] ?? "";
              slots[slot - 1] = { ...slots[slot - 1], name, shortName: name, overallSeed: overallSeedForSlot(slot, nextSize) };
            });
            setTournamentName(current => current.trim() ? current : title);
            setSize(nextSize);
            setContestants(slots);
            setRegionNames(defaultRegionNames(nextSize));
            setWinners({});
            setSelectedSeed(null);
            setSaveState("idle");
          }}
          name={tournamentName}
          saveState={saveState}
          search={search}
          selectedSeed={selectedSeed}
          size={size}
          onBack={goBack}
          onBracket={openBracket}
          onChangeName={(value) => { setTournamentName(value); setSaveState("idle"); }}
          onChangeSize={changeSize}
          onRandomize={randomize}
          onImport={(entries) => {
            const nextSize = sizes.find((candidate) => candidate >= entries.length) ?? 64;
            setSize(nextSize);
            const ordered = [...entries].sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999));
            setContestants(blankContestants(nextSize).map((slot, index) => {
              const entry = ordered[index];
              return entry ? { ...slot, seed: entry.seed && entry.seed <= nextSize ? entry.seed : index + 1, name: entry.name, shortName: entry.name, details: entry.description ?? "", imageUrl: entry.imageUrl ?? "" } : slot;
            }).sort((a, b) => a.seed - b.seed));
            setRegionNames(defaultRegionNames(nextSize));
            setWinners({});
            setSelectedSeed(null);
            setSaveState("idle");
          }}
          tags={tags}
          visibility={visibility}
          regionNames={regionNames}
          onRegionNames={(names) => { setRegionNames(names); setSaveState("idle"); }}
          onTags={(nextTags) => { setTags(nextTags); setSaveState("idle"); }}
          onVisibility={(nextVisibility) => { setVisibility(nextVisibility); setSaveState("idle"); }}
          onSave={saveTournament}
          onSearch={setSearch}
          onSelectSeed={setSelectedSeed}
          onUpdateContestant={updateContestant}
          onUploadImage={uploadContestantImage}
        />
      )}

      {view === "manage" && activeIsOwner && (
        <ManageBracket
          contestants={contestants}
          name={tournamentName}
          saveState={saveState}
          size={size}
          regionNames={regionNames}
          tags={tags}
          visibility={visibility}
          seedingStyle={seedingStyle}
          selectedSeed={selectedSeed}
          onBack={goBack}
          onOpenBracket={openBracket}
          onCompetition={() => tournamentId && openCompetitions(null, tournamentId)}
          onSave={saveTournament}
          onName={(value) => { setTournamentName(value); setSaveState("idle"); }}
          onRegionNames={(names) => { setRegionNames(names); setSaveState("idle"); }}
          onTags={(nextTags) => { setTags(nextTags); setSaveState("idle"); }}
          onVisibility={(nextVisibility) => { setVisibility(nextVisibility); setSaveState("idle"); }}
          onSeedingStyle={changeSeedingStyle}
          onSelectSeed={setSelectedSeed}
          onUpdateContestant={updateContestant}
          onSwap={swapContestants}
          onToggleLock={toggleLock}
          onRandomizeAll={() => randomizeRange(1, size)}
          onRandomizeRegion={(regionIndex) => randomizeRange(regionIndex * 16 + 1, regionIndex * 16 + 16)}
          onUploadImage={uploadContestantImage}
          onCacheLegacyImages={cacheLegacyContestantImages}
          onMergeImport={(entries) => {
            setContestants((current) => mergeImportedEntries(current, entries));
            setWinners({});
            setSelectedSeed(null);
            setSaveState("idle");
          }}
          onDelete={() => tournamentId && deleteTournament(tournamentId)}
          clonedFromId={activeTournament?.cloned_from_id ?? null}
          clonedFromName={activeTournament?.cloned_from_name ?? null}
          onOpenOriginal={openOriginalBracket}
          theme={bracketTheme}
          settings={appSettings}
          currentUserId={session!.user.id}
          onThemeChange={(nextTheme: BracketTheme) => { setBracketTheme(nextTheme); setSaveState("idle"); }}
        />
      )}


      {view === "profile" && session && profile?.id === session.user.id && (
        <ProfilePage
          key={profile.id}
          profile={profile}
          loadError={profileLoadError}
          onReload={loadProfile}
          initialTab={profileTab}
          email={session.user.email || ""}
          createdBrackets={tournaments.slice(0, 6)}
          favoriteBrackets={profileTab === "favorites" ? favoriteBrackets : favoriteBrackets.slice(0, 6)}
          recentSubmissions={recentSubmissions}
          onSave={saveProfile}
          onUploadAvatar={uploadProfileAvatar}
          onOpen={(item) => openTournament(item, "bracket")}
          onRemix={cloneTournament}
        />
      )}

      {view === "public-profile" && publicProfile && (
        <PublicProfilePage viewerId={session?.user.id ?? null} profile={publicProfile} brackets={publicProfileBrackets} onOpen={(item) => openTournament(item, "bracket")} onRemix={cloneTournament} />
      )}

      {view === "admin" && (
        <AdminSettings
          settings={appSettings}
          onChange={updateAppSettings}
          onReset={() => updateAppSettings(defaultAppSettings)}
          onImageLibrary={session && imageAdminId === session.user.id ? () => navigate("image-library") : undefined}
        />
      )}

      {view === "image-library" && session && (
        <AdminImageLibrary key={session.user.id} onBack={() => navigate("admin")} onOpenBracket={async (id) => {
          const { data, error } = await supabase.from("tournaments")
            .select("id,owner_id,name,slug,bracket_size,status,visibility,tags,voting_enabled,updated_at,cloned_from_id,cloned_from_name,theme_json")
            .eq("id", id).single();
          if (error || !data) throw error || new Error("Bracket is no longer available.");
          await openTournament(data as Tournament, "bracket");
        }} />
      )}
      {view === "image-library" && !session && <div className="workspace"><p>Sign in as an Image Library administrator.</p></div>}

      {view === "bracket" && (
        <Bracket
          key={`${tournamentId}-${size}`}
          tournamentId={tournamentId}
          slug={activeTournament?.slug || ""}
          contestants={contestants}
          name={tournamentName}
          saveState={pickKey ? pickSaveStates[pickKey] ?? "saved" : "idle"}
          onRetrySave={() => { if (pickKey) void pickQueue.retry(pickKey); }}
          size={size}
          winners={fillMode ? submissionWinners : winners}
          regionNames={regionNames}
          seedingStyle={seedingStyle}
          settings={appSettings}
          theme={bracketTheme}
          editable={activeIsOwner || fillMode}
          participants={fillMode ? submissionParticipants : roundParticipants}
          onSave={submitFilledBracket}
          onClear={fillMode ? () => { setSubmissionWinners({}); setSubmissionState("idle"); } : clearBracket}
          onEdit={() => navigate("manage")}
          onWinner={fillMode ? selectSubmissionWinner : selectWinner}
          isOwner={activeIsOwner}
          fillMode={fillMode}
          submissionState={submissionState}
          onBeginFill={beginFillOut}
          onExitFill={() => { setFillMode(false); setSubmissionWinners({}); setSubmissionState("idle"); }}
          ownerProfile={activeOwnerProfile}
          onOpenOwnerProfile={() => activeTournament && openUserProfile(activeTournament.owner_id)}
        />
      )}

      {authOpen && (
        <AuthModal
          email={email}
          message={authMessage}
          mode={authMode}
          password={password}
          onAuth={authenticate}
          onClose={() => setAuthOpen(false)}
          onEmail={setEmail}
          onMode={() => setAuthMode(authMode === "login" ? "signup" : "login")}
          onPassword={setPassword}
        />
      )}
    </main>
  );
}

function AppHeader({ session, profileName, view, canGoBack, onBack, onDashboard, onExplore, onCompetitions, onAdmin, onProfile, onFavorites, onCreateBracket, onCreateCompetition, onSignIn, onSignOut }: { session: Session | null; profileName: string; view: View; canGoBack: boolean; onBack: () => void; onDashboard: () => void; onExplore: () => void; onCompetitions: () => void; onAdmin: () => void; onProfile: () => void; onFavorites: () => void; onCreateBracket: () => void; onCreateCompetition: () => void; onSignIn: () => void; onSignOut: () => void }) {
  const [menu,setMenu] = useState<"create"|"account"|null>(null);
  const menuRef=useRef<HTMLDivElement>(null);
  useEffect(() => { setMenu(null); },[view,session?.user.id]);
  useEffect(() => {
    const close=(event:PointerEvent)=>{if(!menuRef.current?.contains(event.target as Node))setMenu(null);};
    const escape=(event:KeyboardEvent)=>{if(event.key==="Escape")setMenu(null);};
    document.addEventListener("pointerdown",close); document.addEventListener("keydown",escape);
    return ()=>{document.removeEventListener("pointerdown",close); document.removeEventListener("keydown",escape);};
  },[]);
  const action=(fn:()=>void)=>{setMenu(null);fn();};
  return <header className="appHeader streamlinedHeader">
    <button className="appBackButton" onClick={onBack} disabled={!canGoBack} aria-label="Go back">←</button>
    <button className="brand brandButton" onClick={onExplore}><i>///</i>Fat<span>Brackets</span></button>
    <nav aria-label="Main navigation"><button className={view === "explore" ? "active" : ""} onClick={onExplore}>Explore</button><button className={["dashboard","builder","manage"].includes(view) ? "active" : ""} onClick={onDashboard}>My Brackets</button><button className={view === "competitions" ? "active" : ""} onClick={onCompetitions}>Competitions</button></nav>
    <div className="headerAccount streamlinedAccount" ref={menuRef}>
      <div className="headerMenuAnchor"><button className="headerCreate" onClick={()=>setMenu(menu==="create"?null:"create")} aria-expanded={menu==="create"}>＋ Create</button>{menu==="create"&&<div className="headerDropdown"><button onClick={()=>action(onCreateBracket)}>Create bracket</button><button onClick={()=>action(onCreateCompetition)}>Launch competition</button></div>}</div>
      {session?<div className="headerMenuAnchor"><button className="profileNameButton headerProfile" onClick={()=>setMenu(menu==="account"?null:"account")} aria-expanded={menu==="account"} aria-label="Account menu">{profileName||"Account"} <span>▾</span></button>{menu==="account"&&<div className="headerDropdown"><button onClick={()=>action(onProfile)}>Profile</button><button onClick={()=>action(onFavorites)}>Favorites</button><button onClick={()=>action(onAdmin)}>Admin settings</button><button onClick={()=>action(onSignOut)}>Sign out</button></div>}</div>:<button className="profileNameButton" onClick={onSignIn}>Sign in</button>}
    </div>
  </header>;
}

function Dashboard({ loading, session, tournaments, onNew, onNewImage, onOpen, onManage, onClone, onOpenOriginal, onCompetition }: {
  loading: boolean; session: Session | null; tournaments: Tournament[]; onNew: () => void; onNewImage: () => void; onOpen: (item: Tournament) => void; onManage: (item: Tournament) => void; onClone: (item: Tournament) => void; onOpenOriginal: (id: string) => void; onCompetition: (item: Tournament) => void;
}) {
  return <div className="workspace dashboard">
    <div className="dashboardCollectionHeader"><div><h1>My Brackets</h1><p>{session ? `${tournaments.length} saved bracket${tournaments.length===1?"":"s"}` : "Create, save and manage your brackets."}</p></div><div className="dashboardCollectionActions"><button className="compSecondary" onClick={onNewImage}>Import bracket image</button><button className="compPrimary" onClick={onNew}>＋ Create bracket</button></div></div>
    {!session ? <EmptyState title="Sign in to build your first bracket" text="Your brackets will stay synced across devices." button="Sign in" onClick={onNew} />
      : loading ? <div className="loadingState">Loading your brackets…</div>
      : tournaments.length === 0 ? <EmptyState title="No brackets yet" text="Create your first bracket and start seeding the field." button="Create Bracket" onClick={onNew} />
      : <div className="tournamentGrid">{tournaments.map((item) => <article className="tournamentCard" key={item.id}>
          <BracketCardPreview id={item.id} size={item.bracket_size} order={firstRoundSlotOrder(item.bracket_size)} updatedAt={item.updated_at} viewerId={session?.user.id ?? null} onOpen={()=>onOpen(item)} />
          <div className="cardMeta"><span className={`statusPill ${item.status}`}>{item.status}</span><span>{item.visibility === "public" ? "Public" : "Private"} · {item.bracket_size} entries</span></div>
          <h3>{item.name}</h3>
          {item.cloned_from_id && <button className="cloneLineage" onClick={() => onOpenOriginal(item.cloned_from_id as string)}>Remixed from {item.cloned_from_name || "original bracket"} ↗</button>}
          <p>Updated {new Date(item.updated_at).toLocaleDateString()}</p>
          <div className="galleryCardLinks"><button className="cloneTextButton" onClick={() => onClone(item)}>Remix</button><button className="cloneTextButton" onClick={()=>onCompetition(item)}>Launch competition ↗</button></div><div className="cardActions adminCardActions"><button className="manageButton" onClick={() => onManage(item)}>Manage</button><button onClick={() => onOpen(item)}>Open Bracket</button></div>
        </article>)}</div>}
  </div>;
}

function Explore({ loading, brackets, onOpen, onCreate, onClone, onOpenOriginal, canClone, currentUserId, favoriteIds, onFavorite, onCompetitions, onOpenCompetition }: { loading: boolean; brackets: Tournament[]; onOpen: (item: Tournament) => void; onCreate: () => void; onClone: (item: Tournament) => void; onOpenOriginal: (id: string) => void; canClone: boolean; currentUserId: string | null; favoriteIds: string[]; onFavorite: (item: Tournament) => void; onCompetitions: () => void; onOpenCompetition: (id: string) => void }) {
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const categories = [
    { icon: "♫", title: "Music", text: "Songs, albums, artists and eras." },
    { icon: "▣", title: "Movies & TV", text: "Characters, episodes and all-time favorites." },
    { icon: "★", title: "Sports", text: "Players, teams, moments and debates." },
    { icon: "♨", title: "Food", text: "Dishes, restaurants, snacks and flavors." },
    { icon: "◆", title: "Games", text: "Video games, board games and characters." },
    { icon: "☻", title: "Anything Goes", text: "Places, ideas—or pure chaos." },
  ];
  const visible = activeTag ? brackets.filter((item) => item.tags?.includes(activeTag)) : brackets;
  return <div className="workspace explorePage">
    <section className="exploreHero"><div><small>DISCOVER THE DEBATE</small><h1>Pick a side. Settle the debate.</h1><p>Join a live competition or discover a bracket worth sharing.</p></div><button onClick={onCreate}>＋ Create Bracket</button></section>
    <CompetitionDiscovery userId={currentUserId} onOpen={onOpenCompetition} onBrowse={onCompetitions} />
    <details className="exploreSection browseTagPanel"><summary><div><h2>Browse by tag</h2><p>Open tag filters to narrow the community gallery.</p></div><span>{activeTag || "All tags"}</span></summary><div className="browseTagBody">{activeTag && <button className="clearTagFilter" onClick={() => setActiveTag(null)}>Show all</button>}<div className="categoryGrid">{categories.map((category) => <button className={`categoryCard ${activeTag === category.title ? "active" : ""}`} key={category.title} onClick={() => setActiveTag(category.title)}><i>{category.icon}</i><div><h3>{category.title}</h3><p>{category.text}</p></div></button>)}</div></div></details>
    <section className="exploreSection"><div className="dashboardTop"><div><h2>{activeTag ? `${activeTag} brackets` : "Recently updated brackets"}</h2><p>Published brackets from the FatBrackets community.</p></div><span>{visible.length} available</span></div>
      {loading ? <div className="loadingState">Loading public brackets…</div>
        : visible.length === 0 ? <div className="exploreEmpty"><b>No brackets found here yet.</b><p>Create the first public bracket for this tag and claim the lane.</p><button onClick={onCreate}>Create the first contender</button></div>
        : <div className="tournamentGrid exploreGrid">{visible.map((item) => <article className={`tournamentCard exploreTournamentCard ${currentUserId === item.owner_id ? "ownedByMe" : "communityOwned"}`} key={item.id}><div className="ownershipRibbon">{currentUserId === item.owner_id ? "Your bracket" : "Community bracket"}</div><BracketCardPreview id={item.id} size={item.bracket_size} order={firstRoundSlotOrder(item.bracket_size)} updatedAt={item.updated_at} viewerId={currentUserId} onOpen={()=>onOpen(item)} /><div className="cardMeta"><span className={`statusPill ${item.status}`}>{item.status}</span><span>{item.bracket_size} entries</span></div><h3>{item.name}</h3>{item.cloned_from_id && <button className="cloneLineage" onClick={() => onOpenOriginal(item.cloned_from_id as string)}>Remixed from {item.cloned_from_name || "original bracket"} ↗</button>}<div className="tagRow">{(item.tags ?? []).slice(0,4).map((tag) => <span key={tag}>{tag}</span>)}</div><p>Updated {new Date(item.updated_at).toLocaleDateString()}</p><div className="cardActions exploreActions"><button onClick={() => onOpen(item)}>View Bracket</button><button onClick={() => onClone(item)}>{canClone ? "Remix" : "Sign in to remix"}</button><button className={`favoriteButton ${favoriteIds.includes(item.id) ? "active" : ""}`} onClick={() => onFavorite(item)}>{favoriteIds.includes(item.id) ? "★ Favorited" : "☆ Favorite"}</button></div></article>)}</div>}
    </section>
  </div>;
}

function TagSelector({ tags, onChange, compact = false }: { tags: string[]; onChange: (tags: string[]) => void; compact?: boolean }) {
  const [customTag, setCustomTag] = useState("");
  const primarySelected = tags.filter((tag) => primaryTags.includes(tag));
  const customTags = tags.filter((tag) => !primaryTags.includes(tag));
  function togglePrimary(tag: string) {
    let next = [...tags];
    if (tag === "Undefined") {
      next = next.includes("Undefined") ? next.filter((item) => item !== "Undefined") : [...next.filter((item) => !primaryTags.includes(item)), "Undefined"];
    } else if (next.includes(tag)) {
      next = next.filter((item) => item !== tag);
    } else {
      next = [...next.filter((item) => item !== "Undefined"), tag];
    }
    if (!next.some((item) => primaryTags.includes(item))) next = ["Undefined", ...next];
    onChange(Array.from(new Set(next)));
  }
  function addCustomTag() {
    const value = customTag.trim().replace(/\s+/g, " ");
    if (!value) return;
    if (!tags.some((tag) => tag.toLowerCase() === value.toLowerCase())) onChange([...tags, value]);
    setCustomTag("");
  }
  return <section className={`tagSelector ${compact ? "compact" : ""}`}>
    <div><b>Tags</b><small>Select at least one main tag. Undefined is the default.</small></div>
    <div className="primaryTagGrid">{primaryTags.map((tag) => <button type="button" className={primarySelected.includes(tag) ? "chosen" : ""} key={tag} onClick={() => togglePrimary(tag)}>{tag}</button>)}</div>
    <div className="customTagInput"><input value={customTag} maxLength={30} placeholder="Add a custom tag" onChange={(event) => setCustomTag(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addCustomTag(); } }} /><button type="button" onClick={addCustomTag}>Add</button></div>
    {customTags.length > 0 && <div className="tagRow editable">{customTags.map((tag) => ["Remixed", "Cloned"].includes(tag) ? <span className="lockedTag" key={tag}>{tag}</span> : <button type="button" key={tag} onClick={() => onChange(tags.filter((item) => item !== tag))}>{tag} ×</button>)}</div>}
  </section>;
}

function EmptyState({ title, text, button, onClick }: { title: string; text: string; button: string; onClick: () => void }) {
  return <section className="emptyState"><div>⌗</div><h3>{title}</h3><p>{text}</p><button onClick={onClick}>{button}</button></section>;
}

function Builder(props: {
  initialEntryMethod: EntryMethod; onImportImage: (names: string[], size: number, title: string) => void;
  contestants: Contestant[]; name: string; saveState: SaveState; search: string; selectedSeed: number | null; size: number;
  onBack: () => void; onBracket: () => void; onChangeName: (value: string) => void; onChangeSize: (value: number) => void;
  onRandomize: () => void; onImport: (entries: ImportedEntry[]) => void; tags: string[]; visibility: "private" | "public"; regionNames: string[];
  onRegionNames: (names: string[]) => void; onTags: (tags: string[]) => void; onVisibility: (visibility: "private" | "public") => void; onSave: () => void;
  onSearch: (value: string) => void; onSelectSeed: (seed: number | null) => void;
  onUpdateContestant: (seed: number, patch: Partial<Contestant>) => void;
  onUploadImage: (seed: number, source: ImageUploadPayload) => void | Promise<void>;
}) {
  const [entryMethod, setEntryMethod] = useState<EntryMethod>(props.initialEntryMethod);
  const [pastedList, setPastedList] = useState("");
  const [importMessage, setImportMessage] = useState("");
  const selected = props.contestants.find((item) => item.seed === props.selectedSeed);
  const complete = props.contestants.filter((item) => item.name.trim()).length;

  function parseDelimitedRows(raw: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let quoted = false;
    for (let index = 0; index < raw.length; index++) {
      const char = raw[index];
      if (char === '"') {
        if (quoted && raw[index + 1] === '"') { cell += '"'; index++; }
        else quoted = !quoted;
      } else if ((char === "," || char === "\t") && !quoted) {
        row.push(cell.trim()); cell = "";
      } else if ((char === "\n" || char === "\r") && !quoted) {
        if (char === "\r" && raw[index + 1] === "\n") index++;
        row.push(cell.trim()); cell = "";
        if (row.some(Boolean)) rows.push(row);
        row = [];
      } else cell += char;
    }
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    return rows;
  }

  function normalizeHeader(value: string) {
    return value.toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function editDistance(a: string, b: string) {
    const table = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
    for (let i = 0; i <= a.length; i++) table[i][0] = i;
    for (let j = 0; j <= b.length; j++) table[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      table[i][j] = Math.min(table[i - 1][j] + 1, table[i][j - 1] + 1, table[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    return table[a.length][b.length];
  }

  function headerField(value: string): "name" | "seed" | "description" | "imageUrl" | null {
    const normalized = normalizeHeader(value);
    const aliases = {
      name: ["name", "title", "song", "team", "player", "contestant", "entry", "choice", "item"],
      seed: ["seed", "rank", "ranking", "order", "position", "number", "seednumber"],
      description: ["description", "details", "detail", "subtitle", "summary", "bio", "notes", "album", "caption"],
      imageUrl: ["imageurl", "image", "photo", "photourl", "picture", "pictureurl", "cover", "coverurl", "art", "artwork", "url"],
    } as const;
    for (const [field, values] of Object.entries(aliases) as Array<[keyof typeof aliases, readonly string[]]>) {
      if (values.some((alias) => normalized === alias || (normalized.length >= 4 && editDistance(normalized, alias) <= 2))) return field;
    }
    return null;
  }

  const isImageValue = (value: string) => /^https?:\/\//i.test(value) && (/\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(value) || /image|photo|cover|artwork|coverartarchive|cdn/i.test(value));
  const isSeedValue = (value: string) => /^#?\d{1,3}$/.test(value.trim());

  function parseSmartImport(raw: string): ImportedEntry[] {
    const rows = parseDelimitedRows(raw).filter((row) => row.some((cell) => cell.trim()));
    if (!rows.length) return [];

    // A single comma-delimited row containing only ordinary text is a list of names.
    if (rows.length === 1 && rows[0].length > 1 && rows[0].every((cell) => !headerField(cell) && !isImageValue(cell) && !isSeedValue(cell))) {
      return rows[0].map((name) => ({ name: name.trim().replace(/^\d+[.)-]?\s*/, "") }));
    }

    const maxColumns = Math.max(...rows.map((row) => row.length));
    if (maxColumns === 1) return rows.map((row) => ({ name: row[0].trim().replace(/^\d+[.)-]?\s*/, "") }));

    const firstFields = rows[0].map(headerField);
    const hasHeader = firstFields.some(Boolean);
    const dataRows = hasHeader ? rows.slice(1) : rows;
    const mapping: Partial<Record<"name" | "seed" | "description" | "imageUrl", number>> = {};
    firstFields.forEach((field, index) => { if (field && mapping[field] === undefined) mapping[field] = index; });

    if (!hasHeader) {
      const columns = Array.from({ length: maxColumns }, (_, column) => dataRows.map((row) => (row[column] ?? "").trim()).filter(Boolean));
      const imageColumn = columns.findIndex((values) => values.length > 0 && values.filter(isImageValue).length / values.length >= 0.5);
      const seedColumn = columns.findIndex((values, index) => index !== imageColumn && values.length > 0 && values.filter(isSeedValue).length / values.length >= 0.75);
      if (imageColumn >= 0) mapping.imageUrl = imageColumn;
      if (seedColumn >= 0) mapping.seed = seedColumn;
      const available = columns.map((_, index) => index).filter((index) => index !== imageColumn && index !== seedColumn);
      const descriptionColumn = available.find((index) => {
        const values = columns[index];
        return values.length > 0 && values.reduce((sum, value) => sum + value.length, 0) / values.length > 42;
      });
      if (descriptionColumn !== undefined) mapping.description = descriptionColumn;
      const nameCandidates = available.filter((index) => index !== descriptionColumn);
      mapping.name = nameCandidates.sort((a, b) => {
        const avgA = columns[a].reduce((sum, value) => sum + value.length, 0) / Math.max(columns[a].length, 1);
        const avgB = columns[b].reduce((sum, value) => sum + value.length, 0) / Math.max(columns[b].length, 1);
        return avgA - avgB;
      })[0] ?? 0;
      if (mapping.description === undefined) {
        const extra = available.find((index) => index !== mapping.name);
        if (extra !== undefined) mapping.description = extra;
      }
    }

    if (mapping.name === undefined) {
      const candidate = Array.from({ length: maxColumns }, (_, index) => index).find((index) => index !== mapping.seed && index !== mapping.imageUrl && index !== mapping.description);
      mapping.name = candidate ?? 0;
    }

    const seen = new Set<string>();
    return dataRows.map((cells) => {
      const name = (cells[mapping.name ?? 0] ?? "").trim().replace(/^\d+[.)-]?\s*/, "");
      const rawSeed = mapping.seed === undefined ? "" : (cells[mapping.seed] ?? "");
      const seed = Number.parseInt(rawSeed.replace(/[^0-9]/g, ""), 10);
      return {
        name,
        seed: Number.isFinite(seed) ? seed : undefined,
        description: mapping.description === undefined ? undefined : (cells[mapping.description] ?? "").trim() || undefined,
        imageUrl: mapping.imageUrl === undefined ? undefined : (cells[mapping.imageUrl] ?? "").trim() || undefined,
      };
    }).filter((entry) => {
      const key = entry.name.toLowerCase();
      if (!entry.name || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function importText(raw: string) {
    const allEntries = parseSmartImport(raw);
    if (!allEntries.length) return setImportMessage("No bracket entries were found. Name is the only required field.");
    const entries = allEntries.slice(0, 64);
    props.onImport(entries);
    setImportMessage(allEntries.length > 64
      ? "64 entries imported. 128-entry brackets will be available with Premium."
      : `${entries.length} entries imported.`);
  }
  async function uploadFile(file?: File) {
    if (!file) return;
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (!extension || !["txt", "csv"].includes(extension)) return setImportMessage("Use a .txt or .csv file for now.");
    importText(await file.text());
  }
  return <>
    <div className="workspace">
      <div className="heading">
        <div><small>● BRACKET BUILDER</small><h1>Build your bracket</h1><p>{complete} of {props.size} entries added.</p></div>
        <div className="actions"><SaveLabel state={props.saveState} /><button className="secondaryAction" onClick={props.onSave}>Save changes</button><button onClick={props.onBracket}>Open bracket →</button></div>
      </div>
      <div className="grid">
        <section className="panel">
          <Title n="01" title="Bracket Setup" text="Name your bracket and choose the size of the field." />
          <label className="bracketNameLabel">Bracket Name<input autoFocus maxLength={80} placeholder="Enter a bracket name" value={props.name} onChange={(event) => props.onChangeName(event.target.value)} /></label>
          <TagSelector tags={props.tags} onChange={props.onTags} />
          <div className="visibilityChoice"><div><b>Bracket visibility</b><small>Private brackets stay in My Brackets. Public brackets can appear in Explore.</small></div><div><button className={props.visibility === "private" ? "chosen" : ""} onClick={() => props.onVisibility("private")}>Private</button><button className={props.visibility === "public" ? "chosen" : ""} onClick={() => props.onVisibility("public")}>Public</button></div></div>
          <label>Number of entries</label>
          <div className="sizes">{sizes.map((item) => <button className={props.size === item ? "chosen" : ""} onClick={() => props.onChangeSize(item)} key={item}><b>{item}</b><small>{Math.log2(item)} rounds</small></button>)}<button className="premiumSize" disabled title="Premium upgrade coming later"><b>{premiumSize}</b><small>Premium</small></button></div>
          {props.size >= 32 && <div className="regionSetup">
            <div><b>Region names</b><small>Each region contains 16 contestants.</small></div>
            <div className="regionNameGrid">{props.regionNames.map((region, index) => <label key={index}>Region {index + 1}<input value={region} maxLength={24} onChange={(event) => props.onRegionNames(props.regionNames.map((name, nameIndex) => nameIndex === index ? event.target.value : name))} /></label>)}</div>
          </div>}
          <label>How do you want to add entries?</label>
          <div className="methods imageImportMethods">
            <Method icon="✎" title="Enter manually" text="Build the field one seed at a time" active={entryMethod === "manual"} onClick={() => setEntryMethod("manual")} />
            <Method icon="≡" title="Paste a list" text="Paste names or smart comma-delimited rows" active={entryMethod === "paste"} onClick={() => setEntryMethod("paste")} />
            <Method icon="⇧" title="Upload a file" text="Import a TXT or CSV file" active={entryMethod === "upload"} onClick={() => setEntryMethod("upload")} />
            <Method icon="▧" title="Import bracket image" text="Drop or paste a screenshot" active={entryMethod === "image"} onClick={() => setEntryMethod("image")} />
          </div>
          {entryMethod === "paste" && <div className="importBox"><textarea placeholder={'Jordan\nLeBron\nKobe\nMagic'} value={pastedList} onChange={(event) => setPastedList(event.target.value)} /><button onClick={() => importText(pastedList)}>Import list</button></div>}
          {entryMethod === "upload" && <div className="importBox uploadBox"><input type="file" accept=".txt,.csv,text/plain,text/csv" onChange={(event) => uploadFile(event.target.files?.[0])} /><small>Name is required. Seed, description, and image URL are optional. Headers may be missing, misspelled, or out of order.</small></div>}
          {entryMethod === "image" && <BracketImageImporter onApply={props.onImportImage} hasEntries={complete > 0} />}
          {importMessage && entryMethod !== "image" && <p className="importMessage">{importMessage}</p>}
        </section>
        <section className="panel seedPanel">
          <div className="panelHeader"><Title n="02" title="Seed your field" text="Click any seed to edit its entry." /><button onClick={props.onRandomize}>↝ Randomize seeds</button></div>
          <div className="toolbar"><input placeholder="⌕  Search entries" value={props.search} onChange={(event) => props.onSearch(event.target.value)} /><span>{complete}/{props.size}</span></div>
          <div className="players">{props.contestants.filter((item) => item.name.toLowerCase().includes(props.search.toLowerCase())).map((item) => <Player key={item.seed} contestant={item} onClick={() => props.onSelectSeed(item.seed)} />)}</div>
        </section>
      </div>
    </div>
    {selected && <ContestantDrawer contestant={selected} onClose={() => props.onSelectSeed(null)} onUpdate={props.onUpdateContestant} onUpload={props.onUploadImage} />}
  </>;
}


function parseManageDelimitedRows(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < raw.length; index++) {
    const char = raw[index];
    if (char === '"') {
      if (quoted && raw[index + 1] === '"') { cell += '"'; index++; }
      else quoted = !quoted;
    } else if ((char === "," || char === "\t") && !quoted) {
      row.push(cell.trim()); cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && raw[index + 1] === "\n") index++;
      row.push(cell.trim()); cell = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function manageHeaderField(value: string): "name" | "seed" | "description" | "imageUrl" | null {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const aliases = {
    name: ["name", "title", "team", "player", "contestant", "entry", "choice", "item", "dad", "character"],
    seed: ["seed", "rank", "ranking", "order", "position", "number"],
    description: ["description", "details", "detail", "subtitle", "summary", "bio", "notes", "show", "series"],
    imageUrl: ["imageurl", "image", "photo", "photourl", "picture", "pictureurl", "cover", "coverurl", "art", "artwork", "url"],
  } as const;
  for (const [field, values] of Object.entries(aliases) as Array<[keyof typeof aliases, readonly string[]]>) {
    if (values.some((alias) => normalized === alias || normalized.includes(alias) || alias.includes(normalized))) return field;
  }
  return null;
}

function parseManageImport(raw: string): ImportedEntry[] {
  const rows = parseManageDelimitedRows(raw).filter((row) => row.some((cell) => cell.trim()));
  if (!rows.length) return [];
  const isUrl = (value: string) => /^https?:\/\//i.test(value.trim());
  const isSeed = (value: string) => /^#?\d{1,3}$/.test(value.trim());
  if (rows.length === 1 && rows[0].length > 1 && rows[0].every((cell) => !manageHeaderField(cell) && !isUrl(cell) && !isSeed(cell))) {
    return rows[0].map((name) => ({ name: name.trim() })).filter((entry) => entry.name);
  }
  const maxColumns = Math.max(...rows.map((row) => row.length));
  if (maxColumns === 1) return rows.map((row) => ({ name: row[0].trim().replace(/^\d+[.)-]?\s*/, "") })).filter((entry) => entry.name);
  const firstFields = rows[0].map(manageHeaderField);
  const hasHeader = firstFields.some(Boolean);
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const mapping: Partial<Record<"name" | "seed" | "description" | "imageUrl", number>> = {};
  firstFields.forEach((field, index) => { if (field && mapping[field] === undefined) mapping[field] = index; });
  if (!hasHeader) {
    const columns = Array.from({ length: maxColumns }, (_, column) => dataRows.map((row) => (row[column] ?? "").trim()).filter(Boolean));
    const imageColumn = columns.findIndex((values) => values.length && values.filter(isUrl).length / values.length >= 0.5);
    const seedColumn = columns.findIndex((values, index) => index !== imageColumn && values.length && values.filter(isSeed).length / values.length >= 0.75);
    if (imageColumn >= 0) mapping.imageUrl = imageColumn;
    if (seedColumn >= 0) mapping.seed = seedColumn;
    const available = columns.map((_, index) => index).filter((index) => index !== imageColumn && index !== seedColumn);
    mapping.name = available[0] ?? 0;
    if (available.length > 1) mapping.description = available[1];
  }
  if (mapping.name === undefined) mapping.name = Array.from({ length: maxColumns }, (_, index) => index).find((index) => index !== mapping.seed && index !== mapping.imageUrl && index !== mapping.description) ?? 0;
  const seen = new Set<string>();
  return dataRows.map((cells) => {
    const name = (cells[mapping.name ?? 0] ?? "").trim().replace(/^\d+[.)-]?\s*/, "");
    const seedText = mapping.seed === undefined ? "" : (cells[mapping.seed] ?? "");
    const seed = Number.parseInt(seedText.replace(/[^0-9]/g, ""), 10);
    return {
      name,
      seed: Number.isFinite(seed) ? seed : undefined,
      description: mapping.description === undefined ? undefined : (cells[mapping.description] ?? "").trim() || undefined,
      imageUrl: mapping.imageUrl === undefined ? undefined : (cells[mapping.imageUrl] ?? "").trim() || undefined,
    };
  }).filter((entry) => {
    const key = entry.name.toLowerCase();
    if (!entry.name || seen.has(key)) return false;
    seen.add(key); return true;
  });
}

function mergeImportedEntries(current: Contestant[], entries: ImportedEntry[]): Contestant[] {
  const next = current.map((item) => ({ ...item }));
  const usedSeeds = new Set<number>();
  const overwriteQueue = next.map((item) => item.seed);
  for (const entry of entries) {
    let targetIndex = -1;
    if (entry.seed && entry.seed >= 1 && entry.seed <= next.length) targetIndex = next.findIndex((item) => item.seed === entry.seed);
    if (targetIndex < 0) targetIndex = next.findIndex((item) => item.name.trim().toLowerCase() === entry.name.trim().toLowerCase());
    if (targetIndex < 0) targetIndex = next.findIndex((item) => !item.name.trim() && !usedSeeds.has(item.seed));
    if (targetIndex < 0) {
      const seed = overwriteQueue.find((candidate) => !usedSeeds.has(candidate));
      targetIndex = seed ? next.findIndex((item) => item.seed === seed) : -1;
    }
    if (targetIndex < 0) continue;
    const existing = next[targetIndex];
    usedSeeds.add(existing.seed);
    next[targetIndex] = {
      ...existing,
      name: entry.name || existing.name,
      shortName: entry.name || existing.shortName,
      details: entry.description !== undefined ? entry.description : existing.details,
      imageUrl: entry.imageUrl !== undefined ? entry.imageUrl : existing.imageUrl,
    };
  }
  return next;
}

function ManageImportPanel({ size, onImport }: { size: number; onImport: (entries: ImportedEntry[]) => void }) {
  const [mode, setMode] = useState<"upload" | "paste">("upload");
  const [text, setText] = useState("");
  const [message, setMessage] = useState("");
  function apply(raw: string) {
    const entries = parseManageImport(raw).slice(0, size);
    if (!entries.length) return setMessage("No entries found. Name is required; all other fields are optional.");
    onImport(entries);
    setMessage(`${entries.length} entr${entries.length === 1 ? "y" : "ies"} merged. Existing names or specified seeds were updated first.`);
  }
  async function upload(file?: File) {
    if (!file) return;
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (!extension || !["txt", "csv"].includes(extension)) return setMessage("Use a .txt or .csv file.");
    apply(await file.text());
  }
  return <section className="manageImportPanel">
    <div className="entryImportMode" role="tablist" aria-label="Entry import method">
      <button type="button" role="tab" aria-selected={mode === "upload"} className={mode === "upload" ? "active" : ""} onClick={() => { setMode("upload"); setMessage(""); }}>Upload file</button>
      <button type="button" role="tab" aria-selected={mode === "paste"} className={mode === "paste" ? "active" : ""} onClick={() => { setMode("paste"); setMessage(""); }}>Paste list</button>
    </div>
    {mode === "upload" ? <div className="entryUploadForm">
      <label><b>Choose a CSV or TXT file</b><small>The file is merged as soon as you select it.</small><input type="file" accept=".txt,.csv,text/plain,text/csv" onChange={(event) => upload(event.target.files?.[0])} /></label>
    </div> : <div className="entryPasteForm">
      <textarea placeholder="Paste names or comma-delimited rows…" value={text} onChange={(event) => setText(event.target.value)} />
      <button type="button" onClick={() => apply(text)}>Merge pasted list</button>
    </div>}
    {message && <small className="importMessage">{message}</small>}
  </section>;
}

function ManageBracket(props: {
  contestants: Contestant[]; name: string; saveState: SaveState; size: number; regionNames: string[]; tags: string[]; visibility: "private" | "public"; seedingStyle: SeedingStyle;
  selectedSeed: number | null; onBack: () => void; onOpenBracket: () => void; onCompetition: () => void; onSave: () => void;
  onName: (value: string) => void; onRegionNames: (names: string[]) => void; onTags: (tags: string[]) => void; onVisibility: (visibility: "private" | "public") => void; onSeedingStyle: (style: SeedingStyle) => void;
  onSelectSeed: (seed: number | null) => void; onUpdateContestant: (seed: number, patch: Partial<Contestant>) => void;
  onSwap: (fromSeed: number, toSeed: number) => void; onToggleLock: (seed: number) => void;
  onRandomizeAll: () => void; onRandomizeRegion: (index: number) => void; onUploadImage: (seed: number, source: ImageUploadPayload) => void | Promise<void>; onCacheLegacyImages: () => Promise<{ total: number; cached: number; failed: number }>; onMergeImport: (entries: ImportedEntry[]) => void; onDelete: () => void;
  clonedFromId: string | null; clonedFromName: string | null; onOpenOriginal: (id: string) => void;
  theme: BracketTheme; settings: AppSettings; currentUserId: string; onThemeChange: (theme: BracketTheme) => void;
}) {
  type ManageTab = "settings" | "entries" | "styler";
  const [activeTab, setActiveTab] = useState<ManageTab>("settings");
  const [importOpen,setImportOpen] = useState(false);
  useEffect(()=>{if(!importOpen)return;const escape=(e:KeyboardEvent)=>{if(e.key==="Escape")setImportOpen(false);};window.addEventListener("keydown",escape);return()=>window.removeEventListener("keydown",escape);},[importOpen]);
  const [entrySearch, setEntrySearch] = useState("");
  const [legacyCacheState, setLegacyCacheState] = useState<"idle" | "working">("idle");
  const [legacyCacheMessage, setLegacyCacheMessage] = useState("");
  const selected = props.contestants.find((item) => item.seed === props.selectedSeed);
  const [draggedSeed, setDraggedSeed] = useState<number | null>(null);
  const regionCount = props.size >= 32 ? props.size / 16 : 1;
  const names = regionCount === 1 ? ["Field"] : Array.from({ length: regionCount }, (_, index) => props.regionNames[index] || `Region ${index + 1}`);
  const legacyImageCount = props.contestants.filter((item) => item.name && isLegacyContestantImage(item)).length;

  return <div className="managePage">
    <div className="manageTopbar">
      <div><small>MANAGE BRACKET</small><input className="manageName" value={props.name} onChange={(event) => props.onName(event.target.value)} /></div>
      <div className="manageTopActions"><button className="secondaryAction" onClick={props.onSave}>Save changes</button><SaveLabel state={props.saveState} /><button className="secondaryAction" disabled={props.saveState !== "saved"} title={props.saveState !== "saved" ? "Save your changes first" : "Launch a competition from the saved field"} onClick={props.onCompetition}>Launch competition</button><button onClick={props.onOpenBracket}>Open bracket →</button></div>
    </div>
    {props.clonedFromId && <button className="manageCloneLineage" onClick={() => props.onOpenOriginal(props.clonedFromId as string)}>Remixed from {props.clonedFromName || "original bracket"} — view original ↗</button>}

    <nav className="manageTabs" aria-label="Manage bracket sections">
      <button className={activeTab === "settings" ? "active" : ""} onClick={() => setActiveTab("settings")}><span>01</span><b>Settings</b><small>Visibility, tags and ranking</small></button>
      <button className={activeTab === "entries" ? "active" : ""} onClick={() => setActiveTab("entries")}><span>02</span><b>Entries</b><small>Search, seed, edit and organize</small></button>
      <button className={activeTab === "styler" ? "active" : ""} onClick={() => setActiveTab("styler")}><span>03</span><b>Styler</b><small>Colors, cards, lines and shared styles</small></button>
    </nav>

    {activeTab === "settings" && <div className="manageTabPanel manageSettingsTab">
      <section className="manageSettingsCard manageIdentityCard">
        <div className="manageSectionHeading"><span>01</span><div><b>Bracket settings</b><small>Control where this bracket appears and how rankings are displayed.</small></div></div>
        <div className="manageFieldGrid manageSettingsTwoColumn">
          <div className="manageTagsField"><TagSelector tags={props.tags} onChange={props.onTags} compact /></div>
          <div className="manageSettingsRight"><div className="visibilityChoice compact"><div><b>Visibility</b><small>Only public brackets appear in Explore.</small></div><div><button className={props.visibility === "private" ? "chosen" : ""} onClick={() => props.onVisibility("private")}>Private</button><button className={props.visibility === "public" ? "chosen" : ""} onClick={() => props.onVisibility("public")}>Public</button></div></div>
          <div className="manageSettingSelects">

            <label className="managePlayMode"><span>Ranking display</span><select value={props.seedingStyle} onChange={(event) => props.onSeedingStyle(event.target.value as SeedingStyle)}><option value="seedless">Seedless — no ranking</option><option value="overall">Overall ranking</option>{props.size >= 32 && <option value="regional">Regional ranking</option>}</select></label>
          </div></div>
        </div>
      </section>

      <section className="dangerZone"><div><b>Delete bracket</b><p>Permanently removes the bracket, entries, matchups and votes.</p></div><button onClick={props.onDelete}>Delete bracket</button></section>
    </div>}

    {activeTab === "styler" && <div className="manageTabPanel manageStylerTab">
      <BracketDesigner
        theme={props.theme}
        settings={props.settings}
        bracketName={props.name}
        currentUserId={props.currentUserId}
        saveState={props.saveState}
        onThemeChange={props.onThemeChange}
        onSave={props.onSave}
      />
    </div>}

    {activeTab === "entries" && <div className="manageTabPanel manageEntriesTab">
      <div className="entrySearchBar"><span>⌕</span><input value={entrySearch} onChange={(event) => setEntrySearch(event.target.value)} placeholder="Search entries by name or details" /><small>{entrySearch ? `${props.contestants.filter((item) => `${item.name} ${item.details}`.toLowerCase().includes(entrySearch.toLowerCase())).length} matches` : `${props.contestants.filter((item) => item.name).length} filled entries`}</small>{entrySearch && <button onClick={() => setEntrySearch("")}>Clear</button>}</div>
      <div className="regionAdminToolbar">
        <div><small>ORGANIZE YOUR FIELD</small><b>{regionCount === 1 ? "Bracket Entries" : "Regions & Entries"}</b><p>Drag entries to reseed or move them. Lock favorites before randomizing.</p></div>
        <div className="regionAdminTools"><button className="secondaryAction" onClick={()=>setImportOpen(true)}>Import / merge entries</button>
          {legacyImageCount > 0 && <button className="secondaryAction cacheLegacyButton" disabled={legacyCacheState === "working"} onClick={async () => {
            setLegacyCacheState("working");
            setLegacyCacheMessage(`Caching ${legacyImageCount} legacy image${legacyImageCount === 1 ? "" : "s"}…`);
            const result = await props.onCacheLegacyImages();
            setLegacyCacheState("idle");
            if (!result.total) setLegacyCacheMessage("No legacy images need caching.");
            else if (!result.failed) setLegacyCacheMessage(`Cached ${result.cached} image${result.cached === 1 ? "" : "s"}. Save changes when ready.`);
            else setLegacyCacheMessage(`Cached ${result.cached} of ${result.total}. ${result.failed} could not be imported.`);
          }}>{legacyCacheState === "working" ? "Caching images…" : `Cache legacy images (${legacyImageCount})`}</button>}
          <button className="secondaryAction" onClick={props.onRandomizeAll}>↝ Randomize all unlocked</button>
          {legacyCacheMessage && <small className="legacyCacheMessage">{legacyCacheMessage}</small>}
        </div>
      </div>

      <div className={`regionAdminGrid regions-${regionCount}`}>
        {names.map((regionName, regionIndex) => {
          const start = regionIndex * 16;
          const regionEntries = props.contestants.slice(start, start + (regionCount === 1 ? props.size : 16));
          const normalizedSearch = entrySearch.trim().toLowerCase();
          const entries = normalizedSearch ? regionEntries.filter((item) => `${item.name} ${item.shortName} ${item.details}`.toLowerCase().includes(normalizedSearch)) : regionEntries;
          return <section className="regionAdmin" key={regionIndex}>
            <div className="regionAdminHeader">
              {regionCount > 1 ? <input value={regionName} onChange={(event) => props.onRegionNames(names.map((name, index) => index === regionIndex ? event.target.value : name))} /> : <h2>{regionName}</h2>}
              <button onClick={() => regionCount === 1 ? props.onRandomizeAll() : props.onRandomizeRegion(regionIndex)}>{regionCount === 1 ? "Randomize entries" : "Randomize region"}</button>
            </div>
            <div className="adminContestants">
              {entries.map((contestant) => <article
                className={`adminContestant ${contestant.locked ? "locked" : ""}`}
                draggable
                key={contestant.seed}
                onDragStart={() => setDraggedSeed(contestant.seed)}
                onDragEnd={() => setDraggedSeed(null)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => { event.preventDefault(); if (draggedSeed) props.onSwap(draggedSeed, contestant.seed); setDraggedSeed(null); }}
              >
                <button className={`adminCardMain ${props.seedingStyle === "seedless" ? "seedlessCard" : ""}`} onClick={() => props.onSelectSeed(contestant.seed)}>
                  <ContestantPhoto contestant={contestant} />
                  {props.seedingStyle !== "seedless" && <span className="adminSeed">{displayedSeed(contestant, props.size, props.seedingStyle)}</span>}
                  <span><b>{contestant.name || (props.seedingStyle === "seedless" ? "Empty entry" : `Seed ${displayedSeed(contestant, props.size, props.seedingStyle)}`)}</b><small>{contestant.details || "Add details and an image"}</small></span>
                </button>
                <button className="lockButton" title={contestant.locked ? "Unlock seed" : "Lock seed"} onClick={() => props.onToggleLock(contestant.seed)}>{contestant.locked ? "🔒" : "○"}</button>
              </article>)}
            </div>
          </section>;
        })}
      </div>
    </div>}
    {importOpen && <div className="entryImportOverlay" onClick={()=>setImportOpen(false)}><section role="dialog" aria-modal="true" aria-labelledby="entries-import-heading" className="entryImportDialog" onClick={e=>e.stopPropagation()}><div className="compSectionHeader"><div><h2 id="entries-import-heading">Import or merge entries</h2><p>Upload a CSV/TXT file or paste rows. Existing entries are updated by seed or matching name.</p></div><button className="compSecondary" onClick={()=>setImportOpen(false)}>Close</button></div><ManageImportPanel size={props.size} onImport={props.onMergeImport} /></section></div>}
    {selected && <ContestantDrawer contestant={selected} onClose={() => props.onSelectSeed(null)} onUpdate={props.onUpdateContestant} onUpload={props.onUploadImage} />}
  </div>;
}

type CropSource = { blob: Blob; url: string; label: string };

function ContestantDrawer({ contestant, onClose, onUpdate, onUpload }: {
  contestant: Contestant; onClose: () => void; onUpdate: (seed: number, patch: Partial<Contestant>) => void;
  onUpload: (seed: number, source: ImageUploadPayload) => void | Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [libraryImages, setLibraryImages] = useState<Array<{ id: string; label: string; public_url: string; usage_count: number }>>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryQuery, setLibraryQuery] = useState(contestant.name);
  const [cropSource, setCropSource] = useState<CropSource | null>(null);
  const [imageTask, setImageTask] = useState<"" | "pasting" | "capturing" | "fetching">("");

  useEffect(() => {
    let cancelled = false;
    const normalized = (libraryQuery || contestant.name).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    setLibraryImages([]);
    if (!normalized) {
      setLibraryLoading(false);
      return;
    }
    setLibraryLoading(true);
    const timer = window.setTimeout(async () => {
      const searchTerm = normalized.split(/\s+/).filter(Boolean).join("%");
      try {
        const { data, error } = await supabase.from("image_assets")
          .select("id,label,public_url,usage_count")
          .eq("hide_from_previews", false)
          .eq("deletion_pending", false)
          .ilike("normalized_name", `%${searchTerm}%`)
          .order("usage_count", { ascending: false })
          .limit(8);
        if (!cancelled) setLibraryImages(error ? [] : (data ?? []));
      } catch {
        if (!cancelled) setLibraryImages([]);
      } finally {
        if (!cancelled) setLibraryLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [libraryQuery, contestant.name]);

  useEffect(() => () => {
    if (cropSource) URL.revokeObjectURL(cropSource.url);
  }, [cropSource]);

  function openCropper(blob: Blob, label: string) {
    if (!blob.type.startsWith("image/")) {
      window.alert("Please choose an image file.");
      return;
    }
    setCropSource((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return { blob, label, url: URL.createObjectURL(blob) };
    });
  }

  function chooseFile(file?: File) {
    if (!file || !file.type.startsWith("image/")) return;
    openCropper(file, file.name || `${contestant.name || "entry"}.png`);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function pasteImageFromClipboard() {
    if (!(navigator.clipboard as Clipboard & { read?: () => Promise<ClipboardItem[]>; }).read) {
      window.alert("Clipboard image paste is not available in this browser.");
      return;
    }
    setImageTask("pasting");
    try {
      const items = await (navigator.clipboard as Clipboard & { read: () => Promise<ClipboardItem[]>; }).read();
      for (const item of items) {
        const type = item.types.find((value) => value.startsWith("image/"));
        if (!type) continue;
        const blob = await item.getType(type);
        openCropper(blob, `${contestant.name || "pasted-image"}.${type.split("/")[1] || "png"}`);
        return;
      }
      window.alert("No image was found in the clipboard.");
    } catch (error) {
      console.error(error);
      window.alert(error instanceof Error ? error.message : "Could not read from the clipboard.");
    } finally {
      setImageTask("");
    }
  }

  async function importFromUrl() {
    const candidate = window.prompt("Paste an image URL", contestant.imageUrl || "");
    if (!candidate?.trim()) return;
    setImageTask("fetching");
    try {
      const response = await fetch(candidate.trim());
      if (!response.ok) throw new Error(`Could not fetch image (${response.status}).`);
      const blob = await response.blob();
      if (!blob.type.startsWith("image/")) throw new Error("That URL did not return an image.");
      const pathname = (() => { try { return new URL(candidate.trim()).pathname; } catch { return "image"; } })();
      const label = pathname.split("/").pop() || `${contestant.name || "image"}.png`;
      openCropper(blob, label);
    } catch (error) {
      console.error(error);
      window.alert(error instanceof Error ? error.message : "Could not load the image URL.");
    } finally {
      setImageTask("");
    }
  }

  async function importCurrentImage() {
    if (!contestant.imageUrl) return;
    setImageTask("fetching");
    try {
      const blob = await fetchImageBlobForImport(contestant.imageUrl);
      const pathname = (() => { try { return new URL(contestant.imageUrl).pathname; } catch { return "image"; } })();
      const label = pathname.split("/").pop() || `${contestant.name || "image"}.jpg`;
      openCropper(blob, label);
    } catch (error) {
      console.error(error);
      window.alert(error instanceof Error ? error.message : "Could not import the current image.");
    } finally {
      setImageTask("");
    }
  }

  async function captureScreenGrab() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      window.alert("Screen capture is not available in this browser.");
      return;
    }
    setImageTask("capturing");
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      await new Promise<void>((resolve) => {
        video.onloadedmetadata = () => resolve();
      });
      await video.play();
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not capture this screen.");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Could not capture the screen.")), "image/png"));
      openCropper(blob, `${contestant.name || "screen-capture"}.png`);
    } catch (error) {
      if ((error as DOMException)?.name !== "NotAllowedError") {
        console.error(error);
        window.alert(error instanceof Error ? error.message : "Could not capture the screen.");
      }
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
      setImageTask("");
    }
  }

  async function useLibraryImage(image: { id: string; public_url: string }) {
    onUpdate(contestant.seed, { imageUrl: image.public_url, imageAssetId: image.id });
    await supabase.rpc("increment_image_asset_usage", { asset_id: image.id });
  }

  return <><button className="scrim" aria-label="Close editor" onClick={onClose} /><aside className="contestantDrawer">
    <div className="asideTitle"><div><small>SEED {contestant.seed}</small><h2>Edit entry</h2></div><button onClick={onClose}>×</button></div>
    <div className="imageChooser">
      <div className="photo uploadPhoto" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); chooseFile(event.dataTransfer.files?.[0]); }}>
        <i style={{ background: contestant.accentColor }}>{contestant.imageUrl ? <img src={contestant.imageUrl} alt="" /> : initials(contestant.name)}</i>
        <div className="imageUploadTools">
          <div className="imageToolIntro"><b>Entry image</b><small>Upload, paste, capture or reuse an image. Every method opens the crop editor before saving.</small></div>
          <div className="imageActionGrid">
            <button type="button" onClick={() => inputRef.current?.click()}>Upload file</button>
            <button type="button" onClick={pasteImageFromClipboard} disabled={imageTask !== ""}>{imageTask === "pasting" ? "Reading…" : "Paste image"}</button>
            <button type="button" onClick={importFromUrl} disabled={imageTask !== ""}>{imageTask === "fetching" ? "Loading…" : "Image URL"}</button>
            <button type="button" onClick={captureScreenGrab} disabled={imageTask !== ""}>{imageTask === "capturing" ? "Capturing…" : "Capture screen"}</button>
          </div>
          {isLegacyContestantImage(contestant) && <button type="button" className="importCurrentImageButton" onClick={importCurrentImage} disabled={imageTask !== ""}>{imageTask === "fetching" ? "Importing current image…" : "Import current image into FatBrackets"}</button>}
          <small className="imageActionHint">Images are cropped to a square, resized to 640×640 and compressed to WebP.</small>
          <input ref={inputRef} hidden type="file" accept="image/*" onChange={(event) => chooseFile(event.target.files?.[0])} />
        </div>
      </div>
      <section className="imageLibraryPanel">
        <div className="imageLibraryHeading"><div><b>FatBrackets images</b><small>Reuse an image already in the library.</small></div><input value={libraryQuery} onChange={(event) => setLibraryQuery(event.target.value)} placeholder="Search similar names" /></div>
        {libraryLoading ? <p className="imageLibraryEmpty">Searching…</p> : libraryImages.length ? <div className="imageLibraryGrid">{libraryImages.map((image) => <button type="button" key={image.id} onClick={() => useLibraryImage(image)} title={`Use ${image.label}`}><img src={image.public_url} alt={image.label} /><span>{image.label}<small>Used {image.usage_count}×</small></span></button>)}</div> : <p className="imageLibraryEmpty">No similar images yet. Uploading one will add it to the reusable library.</p>}
      </section>
    </div>
    <label>Entry name<input autoFocus value={contestant.name} onChange={(event) => { const value = event.target.value; onUpdate(contestant.seed, { name: value, shortName: contestant.shortName || value }); setLibraryQuery(value); }} /></label>
    <label>Short name<input value={contestant.shortName} onChange={(event) => onUpdate(contestant.seed, { shortName: event.target.value })} /><small>Used where bracket space is tight.</small></label>
    <label>Subtitle or details<input value={contestant.details} onChange={(event) => onUpdate(contestant.seed, { details: event.target.value })} /></label>
    <label>Image URL<input value={contestant.imageUrl} onChange={(event) => onUpdate(contestant.seed, { imageUrl: event.target.value, imageAssetId: null })} /></label>
    <div className="preview"><small>CARD PREVIEW</small><Player contestant={contestant} /></div>
    <div className="asideActions"><button onClick={() => onUpdate(contestant.seed, { name: "", shortName: "", details: "", imageUrl: "", imageAssetId: null })}>Clear seed</button><button onClick={onClose}>Done</button></div>
  </aside>
  {cropSource && <ImageCropEditor source={cropSource} onClose={() => setCropSource((current) => { if (current) URL.revokeObjectURL(current.url); return null; })} onSave={async (payload) => { await onUpload(contestant.seed, payload); setCropSource((current) => { if (current) URL.revokeObjectURL(current.url); return null; }); }} />}
  </>;
}

function ImageCropEditor({ source, onClose, onSave }: {
  source: CropSource;
  onClose: () => void;
  onSave: (payload: { processed: ProcessedImage; label: string }) => void | Promise<void>;
}) {
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState(1.15);
  const [cropScale, setCropScale] = useState(0.72);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragState, setDragState] = useState<{ pointerId: number; x: number; y: number; originX: number; originY: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [cropError, setCropError] = useState("");
  const [stageWidth, setStageWidth] = useState(420);
  const stageHeight = Math.round(stageWidth * 0.72);

  useEffect(() => {
    const update = () => setStageWidth(Math.max(280, Math.min(420, window.innerWidth - 96)));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const cropSize = Math.round(Math.min(stageWidth, stageHeight) * cropScale);
  const cropLeft = Math.round((stageWidth - cropSize) / 2);
  const cropTop = Math.round((stageHeight - cropSize) / 2);
  const baseScale = imageSize ? Math.max(cropSize / imageSize.width, cropSize / imageSize.height) : 1;
  const effectiveScale = baseScale * zoom;
  const drawWidth = (imageSize?.width || 1) * effectiveScale;
  const drawHeight = (imageSize?.height || 1) * effectiveScale;

  const clampOffset = useCallback((next: { x: number; y: number }, size = imageSize, scale = effectiveScale, crop = cropSize) => {
    if (!size) return next;
    const width = size.width * scale;
    const height = size.height * scale;
    const maxX = Math.max(0, (width - crop) / 2);
    const maxY = Math.max(0, (height - crop) / 2);
    return { x: Math.min(maxX, Math.max(-maxX, next.x)), y: Math.min(maxY, Math.max(-maxY, next.y)) };
  }, [cropSize, effectiveScale, imageSize]);

  useEffect(() => {
    setOffset((current) => clampOffset(current));
  }, [clampOffset, cropScale, imageSize, stageWidth, zoom]);

  const imageLeft = stageWidth / 2 + offset.x - drawWidth / 2;
  const imageTop = stageHeight / 2 + offset.y - drawHeight / 2;
  const previewSize = 108;
  const previewRatio = previewSize / cropSize;

  async function saveCrop() {
    if (!imageSize || saving) return;
    setCropError("");
    setSaving(true);
    try {
      const sourceX = Math.max(0, Math.min(imageSize.width, (cropLeft - imageLeft) / effectiveScale));
      const sourceY = Math.max(0, Math.min(imageSize.height, (cropTop - imageTop) / effectiveScale));
      const sourceSize = Math.max(1, Math.min(imageSize.width - sourceX, imageSize.height - sourceY, cropSize / effectiveScale));
      const processed = await processCroppedContestantImage(source.blob, { x: sourceX, y: sourceY, size: sourceSize });
      await onSave({ processed, label: source.label });
    } catch (error) {
      setCropError(messageFromError(error, "Could not save the cropped image."));
    } finally {
      setSaving(false);
    }
  }

  return <><button className="scrim" aria-label="Close crop editor" disabled={saving} onClick={onClose} /><aside className="contestantDrawer cropDrawer">
    <div className="asideTitle"><div><small>IMAGE CROP</small><h2>Preview, adjust and save</h2></div><button disabled={saving} onClick={onClose}>×</button></div>
    <div className="cropEditorLayout">
      <div className="cropStage" onPointerDown={(event) => { event.preventDefault(); setDragState({ pointerId: event.pointerId, x: event.clientX, y: event.clientY, originX: offset.x, originY: offset.y }); }} onPointerMove={(event) => { if (!dragState || dragState.pointerId !== event.pointerId) return; event.preventDefault(); setOffset(clampOffset({ x: dragState.originX + (event.clientX - dragState.x), y: dragState.originY + (event.clientY - dragState.y) })); }} onPointerUp={(event) => { if (dragState?.pointerId === event.pointerId) setDragState(null); }} onPointerCancel={() => setDragState(null)}>
        <img src={source.url} alt="Crop source" draggable={false} onLoad={(event) => { const target = event.currentTarget; setImageSize({ width: target.naturalWidth, height: target.naturalHeight }); setOffset({ x: 0, y: 0 }); }} style={{ left: imageLeft, top: imageTop, width: drawWidth, height: drawHeight }} />
        <div className="cropFrame" style={{ left: cropLeft, top: cropTop, width: cropSize, height: cropSize }} />
      </div>
      <div className="cropSidebar">
        <div className="cropPreviewCard">
          <small>FINAL CARD PREVIEW</small>
          <div className="cropPreviewWindow">
            <img src={source.url} alt="Cropped preview" draggable={false} style={{ left: (imageLeft - cropLeft) * previewRatio, top: (imageTop - cropTop) * previewRatio, width: drawWidth * previewRatio, height: drawHeight * previewRatio }} />
          </div>
        </div>
        <label className="cropControl">
          <span>Zoom image</span>
          <input type="range" min={1} max={2.6} step={0.01} value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
          <small>{Math.round(zoom * 100)}%</small>
        </label>
        <label className="cropControl">
          <span>Resize crop area</span>
          <input type="range" min={0.46} max={0.9} step={0.01} value={cropScale} onChange={(event) => setCropScale(Number(event.target.value))} />
          <small>{Math.round(cropScale * 100)}%</small>
        </label>
        <p className="cropHint">Drag the image beneath the square frame. Uploads, pasted images, image URLs and screen captures all use this same crop flow.</p>
      </div>
    </div>
    {cropError && <p role="alert" className="cropSaveError">{cropError}</p>}
    <div className="asideActions cropActions"><button disabled={saving} onClick={onClose}>Cancel</button><button onClick={saveCrop} disabled={saving || !imageSize}>{saving ? "Saving…" : "Use cropped image"}</button></div>
  </aside></>;
}

function ProfilePage({ profile, loadError, onReload, initialTab, email, createdBrackets, favoriteBrackets, recentSubmissions, onSave, onUploadAvatar, onOpen, onRemix }: { profile: UserProfile; loadError: string; onReload: () => Promise<void>; initialTab: "profile" | "favorites"; email: string; createdBrackets: Tournament[]; favoriteBrackets: Tournament[]; recentSubmissions: Array<BracketSubmission & { tournaments?: Tournament | Tournament[] | null }>; onSave: (profile: UserProfile) => Promise<UserProfile>; onUploadAvatar: (source: ImageUploadPayload) => Promise<string>; onOpen: (item: Tournament) => void; onRemix: (item: Tournament) => void }) {
  const [draft, setDraft] = useState(profile);
  const [saving, setSaving] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const previousProfile = useRef(profile);
  // Avatar persistence and session refreshes must not discard unsaved text edits.
  useEffect(() => {
    const previous = previousProfile.current;
    previousProfile.current = profile;
    setDraft(current => {
      const next = { ...current };
      (Object.keys(profile) as Array<keyof UserProfile>).forEach(key => {
        if (current[key] === previous[key]) next[key] = profile[key];
      });
      return next;
    });
  }, [profile]);
  const dirty = (Object.keys(profile) as Array<keyof UserProfile>).some(key => draft[key] !== profile[key]);
  const disabled = saving || avatarBusy || Boolean(loadError);
  function setField<K extends keyof UserProfile>(key: K, value: UserProfile[K]) {
    setDraft(current => ({ ...current, [key]: value }));
    setMessage(""); setFailed(false);
  }
  async function submit() {
    if (disabled) return;
    setSaving(true); setMessage(""); setFailed(false);
    try { const saved = await onSave(draft); setDraft(saved); setMessage("Profile saved."); }
    catch (error) { setFailed(true); setMessage(messageFromError(error, "Could not save profile.")); }
    finally { setSaving(false); }
  }
  if (initialTab === "favorites") return <div className="workspace profilePage"><div className="dashboardTop"><div><h1>Favorites</h1><p>Brackets you have saved from the community.</p></div></div><ProfileBracketShelf viewerId={profile.id} title="Favorite brackets" empty="Favorite community brackets from Explore to save them here." brackets={favoriteBrackets} onOpen={onOpen} onRemix={onRemix} /></div>;
  return <div className="workspace profilePage">
    <header className="profileHero"><ProfileAvatarEditor profile={draft} disabled={saving || Boolean(loadError)} onBusy={setAvatarBusy} onUploaded={url => { setDraft(current => ({...current, avatar_url: url})); setFailed(false); setMessage("Profile photo saved."); }} onUpload={onUploadAvatar} /><div><small>YOUR FATBRACKETS PROFILE</small><h1>{draft.display_name || `${draft.first_name} ${draft.last_name}`.trim() || "Build your profile"}</h1><p>{draft.bio || "Tell the community who you are and what kinds of brackets you love."}</p></div></header>
    {loadError && <div className="profileMessage profileError" role="alert">Could not load your profile: {loadError} <button type="button" disabled={reloading} onClick={async () => { setReloading(true); try { await onReload(); } finally { setReloading(false); } }}>{reloading ? "Retrying…" : "Retry"}</button></div>}
    <div className="profileLayout">
      <form className="profileEditor" onSubmit={event => { event.preventDefault(); void submit(); }}><div className="profileSectionHeading"><div><small>ABOUT YOU</small><h2>Profile details</h2></div><span>{email}</span></div>
        <fieldset disabled={disabled} className="profileFields">
          <div className="profileFormGrid"><label>First name<input value={draft.first_name} onChange={e => setField("first_name", e.target.value)} /></label><label>Last name<input value={draft.last_name} onChange={e => setField("last_name", e.target.value)} /></label><label>Display name<input value={draft.display_name} onChange={e => setField("display_name", e.target.value)} placeholder="Shown around FatBrackets" /></label><label>Location<input value={draft.location} onChange={e => setField("location", e.target.value)} placeholder="City, state or country" /></label></div>
          <label>Brief description<textarea rows={4} value={draft.bio} onChange={e => setField("bio", e.target.value)} placeholder="Favorite topics, rivalries, bracket philosophy…" /></label>
        </fieldset>
        <div className="profileSaveBar"><div aria-live="polite" className={failed ? "profileSaveError" : "profileSaveStatus"}>{message && <span>{message}</span>}{dirty && <span className="profileUnsaved">Unsaved profile details</span>}{!message && !dirty && !loadError && <span>All changes saved</span>}</div><button type="submit" disabled={disabled}>{saving ? "Saving…" : "Save profile"}</button></div>
      </form>
      <section className="profileStats" aria-label="Profile activity"><article><b>{createdBrackets.length}</b><span>Recent creations</span></article><article><b>{favoriteBrackets.length}</b><span>Favorites</span></article><article><b>{recentSubmissions.length}</b><span>Submitted picks</span></article></section>
    </div>
    <ProfileBracketShelf viewerId={profile.id} title="Recently created" empty="Create a bracket and it will appear here." brackets={createdBrackets} onOpen={onOpen} onRemix={onRemix} />
    <ProfileBracketShelf viewerId={profile.id} title="Favorite brackets" empty="Favorite community brackets from Explore to save them here." brackets={favoriteBrackets} onOpen={onOpen} onRemix={onRemix} />
    <SubmissionShelf viewerId={profile.id} submissions={recentSubmissions} onOpen={onOpen} />
  </div>;
}

function ProfileAvatarEditor({ profile, disabled, onBusy, onUploaded, onUpload }: { profile: UserProfile; disabled: boolean; onBusy: (busy: boolean) => void; onUploaded: (url: string) => void; onUpload: (source: ImageUploadPayload) => Promise<string> }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [cropSource, setCropSource] = useState<CropSource | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { onBusy(busy || Boolean(cropSource)); }, [busy, cropSource, onBusy]);
  useEffect(() => () => { if (cropSource) URL.revokeObjectURL(cropSource.url); }, [cropSource]);
  // Native Ctrl+V still works on local HTTP, where Clipboard.read is unavailable.
  useEffect(() => {
    function receivePaste(event: ClipboardEvent) {
      if (disabled || busy || cropSource) return;
      const image = Array.from(event.clipboardData?.files ?? []).find(file => file.type.startsWith("image/"));
      if (!image) return;
      event.preventDefault();
      setCropSource({ blob: image, label: image.name || "profile-paste.png", url: URL.createObjectURL(image) });
    }
    window.addEventListener("paste", receivePaste);
    return () => window.removeEventListener("paste", receivePaste);
  }, [disabled, busy, cropSource]);
  function open(blob: Blob, label: string) { if (!blob.type.startsWith("image/")) { window.alert("Please choose an image file."); return; } setCropSource({ blob, label, url: URL.createObjectURL(blob) }); }
  async function paste() { setBusy(true); try { const read = navigator.clipboard?.read; if (!read) throw new Error("Direct clipboard access is unavailable here. Copy an image and press Ctrl+V on your profile, or use Upload."); const items = await read.call(navigator.clipboard); for (const item of items) { const type = item.types.find((value) => value.startsWith("image/")); if (type) { open(await item.getType(type), "profile-paste.png"); return; } } throw new Error("No image was found in the clipboard."); } catch (error) { window.alert(error instanceof Error ? error.message : "Could not paste image."); } finally { setBusy(false); } }
  async function fromUrl() { const url = window.prompt("Paste an image URL"); if (!url) return; setBusy(true); try { const blob = await fetchImageBlobForImport(url.trim()); open(blob, "profile-url.png"); } catch (error) { window.alert(error instanceof Error ? error.message : "Could not load image."); } finally { setBusy(false); } }
  async function capture() { if (!navigator.mediaDevices?.getDisplayMedia) return window.alert("Screen capture requires a supported browser on HTTPS or localhost. You can take a screenshot and paste or upload it instead."); setBusy(true); let stream: MediaStream | null = null; try { stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }); const video = document.createElement("video"); video.srcObject = stream; await new Promise<void>((resolve) => { video.onloadedmetadata = () => resolve(); }); await video.play(); const canvas = document.createElement("canvas"); canvas.width = video.videoWidth; canvas.height = video.videoHeight; canvas.getContext("2d")?.drawImage(video, 0, 0); const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Capture failed.")), "image/png")); open(blob, "profile-capture.png"); } catch (error) { if ((error as DOMException)?.name !== "NotAllowedError") window.alert(error instanceof Error ? error.message : "Could not capture screen."); } finally { stream?.getTracks().forEach((track) => track.stop()); setBusy(false); } }
  return <div className="profileAvatarEditor"><div className="profileHeroAvatar">{profile.avatar_url ? <img src={profile.avatar_url} alt="Profile" /> : initials(profile.display_name || `${profile.first_name} ${profile.last_name}`)}</div><div className="profileAvatarActions"><button disabled={disabled || busy || Boolean(cropSource)} onClick={() => inputRef.current?.click()}>Upload</button><button onClick={paste} disabled={disabled || busy || Boolean(cropSource)}>Paste</button><button onClick={fromUrl} disabled={disabled || busy || Boolean(cropSource)}>URL</button><button onClick={capture} disabled={disabled || busy || Boolean(cropSource)}>Capture</button></div><input ref={inputRef} disabled={disabled || busy || Boolean(cropSource)} hidden type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) open(file, file.name); event.currentTarget.value = ""; }} />{cropSource && <ImageCropEditor source={cropSource} onClose={() => setCropSource(null)} onSave={async (payload) => { const url = await onUpload(payload); onUploaded(url); setCropSource(null); }} />}</div>;
}

function ProfileActivityCard({ bracket, viewerId, onOpen, onRemix, submittedAt }: { bracket: Tournament; viewerId: string | null; onOpen: (item: Tournament) => void; onRemix?: (item: Tournament) => void; submittedAt?: string }) {
  return <article className="tournamentCard">
    <BracketCardPreview id={bracket.id} size={bracket.bracket_size} order={firstRoundSlotOrder(bracket.bracket_size)} updatedAt={bracket.updated_at} viewerId={viewerId} onOpen={() => onOpen(bracket)} />
    <div className="cardMeta"><span>{bracket.bracket_size} entries</span>{submittedAt && <span>Submitted {new Date(submittedAt).toLocaleDateString()}</span>}</div>
    <h3>{bracket.name}</h3><div className="tagRow">{(bracket.tags ?? []).slice(0,4).map(tag => <span key={tag}>{tag}</span>)}</div>
    <div className="cardActions profileBracketActions"><button onClick={() => onOpen(bracket)}>Open Bracket</button>{onRemix && <button onClick={() => onRemix(bracket)}>Remix</button>}</div>
  </article>;
}
function SubmissionShelf({ submissions, viewerId, onOpen }: { submissions: Array<BracketSubmission & { tournaments?: Tournament | Tournament[] | null }>; viewerId: string | null; onOpen: (item: Tournament) => void }) {
  const rows = submissions.map(item => ({ item, bracket: Array.isArray(item.tournaments) ? item.tournaments[0] : item.tournaments })).filter(row => row.bracket) as Array<{ item: BracketSubmission; bracket: Tournament }>;
  return <section className="profileShelf"><div className="profileSectionHeading"><div><small>ACTIVITY</small><h2>Recently filled out</h2></div></div>{rows.length ? <div className="profileBracketGrid">{rows.map(({ item, bracket }) => <ProfileActivityCard key={item.id || bracket.id} bracket={bracket} viewerId={viewerId} onOpen={onOpen} submittedAt={item.submitted_at} />)}</div> : <p className="profileEmpty">Fill out a community bracket and it will appear here.</p>}</section>;
}
function PublicProfilePage({ profile, viewerId, brackets, onOpen, onRemix }: { profile: UserProfile; viewerId: string | null; brackets: Tournament[]; onOpen: (item: Tournament) => void; onRemix: (item: Tournament) => void }) {
  const name = profile.display_name || [profile.first_name, profile.last_name].filter(Boolean).join(" ") || "FatBrackets user";
  return <div className="workspace profilePage publicProfilePage"><header className="profileHero"><div className="profileHeroAvatar">{profile.avatar_url ? <img src={profile.avatar_url} alt={name} /> : initials(name)}</div><div><small>FATBRACKETS CREATOR</small><h1>{name}</h1><p>{profile.bio || "This creator has not added a description yet."}</p>{profile.location && <span className="profileLocation">⌖ {profile.location}</span>}</div></header><ProfileBracketShelf viewerId={viewerId} title="Public brackets" empty="This creator has no public brackets yet." brackets={brackets} onOpen={onOpen} onRemix={onRemix} /></div>;
}
function ProfileBracketShelf({ title, empty, brackets, viewerId, onOpen, onRemix }: { title: string; empty: string; brackets: Tournament[]; viewerId: string | null; onOpen: (item: Tournament) => void; onRemix: (item: Tournament) => void }) {
  return <section className="profileShelf"><div className="profileSectionHeading"><div><small>ACTIVITY</small><h2>{title}</h2></div></div>{brackets.length ? <div className="profileBracketGrid">{brackets.map(item => <ProfileActivityCard key={item.id} bracket={item} viewerId={viewerId} onOpen={onOpen} onRemix={onRemix} />)}</div> : <p className="profileEmpty">{empty}</p>}</section>;
}

function AdminSettings({ settings, onChange, onReset, onImageLibrary }: {
  settings: AppSettings;
  onChange: (settings: AppSettings) => void;
  onReset: () => void;
  onImageLibrary?: () => void;
}) {
  function set<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
    onChange({ ...settings, [key]: value });
  }
  return <div className="workspace bracketStudioPage behaviorOnlyPage">
    <header className="studioHero">
      <div><small>FATBRACKETS APP CONTROL</small><h1>Admin Settings</h1><p>Adjust canvas movement, zoom and interaction defaults for this browser.</p></div>
      <div className="imageLibraryAdminActions">{onImageLibrary && <button className="studioSaveButton" onClick={onImageLibrary}>Image Library</button>}<button className="secondaryStudioButton" onClick={onReset}>Reset behavior</button></div>
    </header>
    <div className="studioLayout behaviorOnlyLayout">
      <main className="studioControls">
        <StudioSection title="Canvas Motion" description="Control how the bracket responds to dragging and flicking." defaultOpen>
          <SettingSlider label="Friction" help="Higher friction stops the canvas faster." value={settings.frictionStrength} min={20} max={220} step={5} display={`${settings.frictionStrength}%`} onChange={(value) => set("frictionStrength", value)} />
          <SettingSlider label="Momentum sensitivity" help="Controls how strongly a flick carries into the glide." value={settings.momentumSensitivity} min={0.25} max={2} step={0.05} display={`${settings.momentumSensitivity.toFixed(2)}×`} onChange={(value) => set("momentumSensitivity", value)} />
        </StudioSection>
        <StudioSection title="Canvas Zoom" description="Set the starting zoom and user limits." defaultOpen>
          <SettingSlider label="Default zoom" help="Starting zoom before Fit or Center is used." value={settings.defaultZoom} min={0.3} max={1.2} step={0.01} display={`${Math.round(settings.defaultZoom * 100)}%`} onChange={(value) => set("defaultZoom", value)} />
          <SettingSlider label="Minimum zoom" help="How far users can zoom out." value={settings.minimumZoom} min={0.1} max={0.6} step={0.01} display={`${Math.round(settings.minimumZoom * 100)}%`} onChange={(value) => set("minimumZoom", Math.min(value, settings.maximumZoom - 0.05))} />
          <SettingSlider label="Maximum zoom" help="How far users can zoom in." value={settings.maximumZoom} min={0.7} max={2} step={0.01} display={`${Math.round(settings.maximumZoom * 100)}%`} onChange={(value) => set("maximumZoom", Math.max(value, settings.minimumZoom + 0.05))} />
          <SettingSlider label="Double-click / double-tap zoom" help="How much closer each double-click or double-tap moves the bracket." value={settings.doubleTapZoomPercent} min={5} max={100} step={5} display={`${settings.doubleTapZoomPercent}%`} onChange={(value) => set("doubleTapZoomPercent", value)} />
        </StudioSection>
        <StudioSection title="Matchup Interaction" description="Tune feedback without changing bracket logic." defaultOpen>
          <SettingSlider label="Matchup hover size" help="The scale applied when a user hovers over a matchup." value={settings.matchupHoverScale} min={1} max={1.18} step={0.01} display={`${Math.round((settings.matchupHoverScale - 1) * 100)}% larger`} onChange={(value) => set("matchupHoverScale", value)} />
        </StudioSection>
      </main>
    </div>
  </div>;
}

function BracketDesigner({ theme, settings, bracketName, currentUserId, saveState, onThemeChange, onSave }: {
  theme: BracketTheme;
  settings: AppSettings;
  bracketName: string;
  currentUserId: string;
  saveState: SaveState;
  onThemeChange: (theme: BracketTheme) => void;
  onSave: () => void;
}) {
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [previewSurface, setPreviewSurface] = useState<"dark" | "light">("dark");
  const [styleName, setStyleName] = useState("");
  const [sharedStyles, setSharedStyles] = useState<SharedBracketStyle[]>([]);
  const [stylesLoading, setStylesLoading] = useState(true);
  const [styleMessage, setStyleMessage] = useState("");
  const historyRef = useRef<BracketTheme[]>([theme]);
  const historyIndexRef = useRef(0);
  const applyingHistoryRef = useRef(false);
  const [, forceHistoryRender] = useState(0);

  const loadSharedStyles = useCallback(async () => {
    setStylesLoading(true);
    const { data, error } = await supabase.from("bracket_styles")
      .select("id,owner_id,name,theme_json,usage_count,created_at")
      .eq("is_public", true)
      .order("usage_count", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(30);
    if (!error) setSharedStyles((data ?? []) as SharedBracketStyle[]);
    setStylesLoading(false);
  }, []);

  useEffect(() => { loadSharedStyles(); }, [loadSharedStyles]);
  useEffect(() => {
    if (applyingHistoryRef.current) { applyingHistoryRef.current = false; return; }
    const current = historyRef.current[historyIndexRef.current];
    if (JSON.stringify(current) === JSON.stringify(theme)) return;
    historyRef.current = [...historyRef.current.slice(0, historyIndexRef.current + 1), theme].slice(-40);
    historyIndexRef.current = historyRef.current.length - 1;
    forceHistoryRender((value) => value + 1);
  }, [theme]);

  function applyTheme(nextTheme: BracketTheme) { onThemeChange({ ...defaultBracketTheme, ...nextTheme }); }
  function setTheme<K extends keyof BracketTheme>(key: K, value: BracketTheme[K]) { applyTheme({ ...theme, [key]: value }); }
  function choosePreset(preset: BracketTheme["preset"]) { applyTheme({ ...defaultBracketTheme, ...themePresets[preset], preset }); }
  function undo() { if (historyIndexRef.current <= 0) return; historyIndexRef.current -= 1; applyingHistoryRef.current = true; onThemeChange(historyRef.current[historyIndexRef.current]); forceHistoryRender((value) => value + 1); }
  function redo() { if (historyIndexRef.current >= historyRef.current.length - 1) return; historyIndexRef.current += 1; applyingHistoryRef.current = true; onThemeChange(historyRef.current[historyIndexRef.current]); forceHistoryRender((value) => value + 1); }
  function randomizeTheme() {
    const palette = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#06b6d4", "#3b82f6", "#8b5cf6", "#ec4899"];
    const dark = ["#0b1220", "#15102b", "#211714", "#10201c", "#111827"];
    const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];
    applyTheme({ ...theme, preset: "classic", canvasBackgroundColor: pick(dark), canvasGradientEnd: pick(dark), canvasPattern: pick(["grid", "dots", "crosshatch", "none"] as const), canvasTint: Math.floor(Math.random() * 31), connectorColor: pick(palette), cardBackground: pick(dark), cardHoverBackground: pick(dark), advancedRoundCardBackground: pick(dark), selectedCardBackground: pick(dark), cardBorderColor: pick(palette), cardBorderWidth: Math.floor(Math.random() * 4) + 1, cardRadius: Math.floor(Math.random() * 25) + 4, cardShadow: Math.floor(Math.random() * 75) + 20, imageShape: pick(["rounded", "circle", "square"] as const), imageFit: pick(["cover", "contain"] as const) });
  }
  async function saveSharedStyle() {
    const name = styleName.trim();
    if (!name) { setStyleMessage("Give the style a name first."); return; }
    setStyleMessage("Saving…");
    const { error } = await supabase.from("bracket_styles").insert({ owner_id: currentUserId, name, theme_json: theme, is_public: true });
    if (error) { setStyleMessage(error.message); return; }
    setStyleName(""); setStyleMessage("Style shared with FatBrackets users."); await loadSharedStyles();
  }
  async function applySharedStyle(style: SharedBracketStyle) {
    applyTheme(style.theme_json);
    await supabase.rpc("increment_bracket_style_usage", { style_id: style.id });
    setSharedStyles((items) => items.map((item) => item.id === style.id ? { ...item, usage_count: item.usage_count + 1 } : item));
  }
  async function deleteSharedStyle(style: SharedBracketStyle) {
    if (style.owner_id !== currentUserId) return;
    await supabase.from("bracket_styles").delete().eq("id", style.id).eq("owner_id", currentUserId);
    setSharedStyles((items) => items.filter((item) => item.id !== style.id));
  }

  const canUndo = historyIndexRef.current > 0;
  const canRedo = historyIndexRef.current < historyRef.current.length - 1;
  return <section className="manageDesignerShell">
    <header className="studioHero manageStudioHero designerCommandBar"><div className="designerCommandCopy"><small>BRACKET STYLER</small><h1>{bracketName || "New bracket"}</h1><p>Design settings belong to this bracket. Shared styles can be reused by anyone.</p></div><div className="designerCommandActions"><button type="button" disabled={!canUndo} onClick={undo}>↶ Undo</button><button type="button" disabled={!canRedo} onClick={redo}>↷ Redo</button><button type="button" className="secondaryStudioButton" onClick={() => choosePreset("classic")}>Reset design</button><button type="button" className="studioSaveButton" onClick={onSave}>Save changes</button><SaveLabel state={saveState} /></div></header>
    <div className="studioLayout">
      <main className="studioControls">
        <StudioSection title="Presets & shared styles" description="Start from a built-in look or one shared by the community." defaultOpen>
          <div className="presetGallery">{(["classic", "heavyweight", "neon", "minimal"] as BracketTheme["preset"][]).map((preset) => <button type="button" key={preset} className={theme.preset === preset ? "chosen" : ""} onClick={() => choosePreset(preset)}><i className={`presetSwatch preset-${preset}`}><span /><span /><span /></i><b>{{ classic: "Classic Tournament", heavyweight: "Heavyweight", neon: "Neon Arcade", minimal: "Minimal" }[preset]}</b></button>)}</div>
          <div className="customStyleBar"><input value={styleName} onChange={(event) => setStyleName(event.target.value)} placeholder="Name and share this style" /><button type="button" onClick={saveSharedStyle}>Share style</button><button type="button" className="secondaryStudioButton" onClick={randomizeTheme}>Surprise me</button></div>
          {styleMessage && <small className="styleMessage">{styleMessage}</small>}
          <div className="sharedStyleHeader"><b>Community styles</b><small>{stylesLoading ? "Loading…" : `${sharedStyles.length} available`}</small></div>
          {!stylesLoading && sharedStyles.length === 0 && <p className="emptySharedStyles">No shared styles yet. Yours can be the first.</p>}
          {sharedStyles.length > 0 && <div className="sharedStyleGrid">{sharedStyles.map((style) => <article key={style.id}><button type="button" className="sharedStyleApply" onClick={() => applySharedStyle(style)}><i style={{ background: `linear-gradient(135deg, ${style.theme_json.cardBackground}, ${style.theme_json.connectorColor})` }} /><span><b>{style.name}</b><small>Used {style.usage_count} times</small></span></button>{style.owner_id === currentUserId && <button type="button" className="sharedStyleDelete" onClick={() => deleteSharedStyle(style)} aria-label={`Delete ${style.name}`}>×</button>}</article>)}</div>}
        </StudioSection>
        <StudioSection title="Canvas" description="Set the color, pattern and atmosphere behind the bracket.">
          <div className="studioFieldGrid">
            <StudioColor label="Canvas color" value={theme.canvasBackgroundColor} onChange={(value) => setTheme("canvasBackgroundColor", value)} />
            <StudioColor label="Gradient color" value={theme.canvasGradientEnd} onChange={(value) => setTheme("canvasGradientEnd", value)} />
          </div>
          <label className="studioCompactField"><span>Background pattern</span><div className="segmentedControl patternChoices">{(["grid", "dots", "crosshatch", "none"] as const).map((value) => <button type="button" className={theme.canvasPattern === value ? "active" : ""} onClick={() => setTheme("canvasPattern", value)} key={value}>{value === "none" ? "None" : value}</button>)}</div></label>
          <SettingSlider label="Pattern tint" help="Lightens the pattern overlay without changing the canvas colors." value={theme.canvasTint} min={0} max={50} step={1} display={`${theme.canvasTint}%`} onChange={(value) => setTheme("canvasTint", value)} />
          <label className="studioToggleField"><span><b>Region axis bars</b><small>Show divider lines between bracket regions.</small></span><input type="checkbox" checked={theme.showRegionAxes} onChange={(event) => setTheme("showRegionAxes", event.target.checked)} /></label>
        </StudioSection>
        <StudioSection title="Bracket Lines" description="Make the paths subtle, loud, clean or proudly fat."><div className="studioFieldGrid"><StudioColor label="Line color" value={theme.connectorColor} onChange={(value) => setTheme("connectorColor", value)} /><label className="studioCompactField"><span>Line style</span><div className="segmentedControl">{(["solid", "dashed", "dotted"] as const).map((value) => <button type="button" className={theme.connectorStyle === value ? "active" : ""} onClick={() => setTheme("connectorStyle", value)} key={value}>{value}</button>)}</div></label></div><SettingSlider label="Line thickness" help="Controls the weight of every bracket connector." value={theme.connectorWidth} min={1} max={10} step={1} display={`${theme.connectorWidth}px`} onChange={(value) => setTheme("connectorWidth", value)} /></StudioSection>
        <StudioSection title="Matchup Cards" description="Style each card according to what is happening inside it."><div className="studioFieldGrid"><StudioColor label="Empty slot color" value={theme.advancedRoundCardBackground} onChange={(value) => setTheme("advancedRoundCardBackground", value)} /><StudioColor label="Filled slot color" value={theme.cardBackground} onChange={(value) => setTheme("cardBackground", value)} /><StudioColor label="Filled slot hover" value={theme.cardHoverBackground} onChange={(value) => setTheme("cardHoverBackground", value)} /><StudioColor label="Selected winner color" value={theme.selectedCardBackground} onChange={(value) => setTheme("selectedCardBackground", value)} /><StudioColor label="Border color" value={theme.cardBorderColor} onChange={(value) => setTheme("cardBorderColor", value)} /></div><SettingSlider label="Border width" help="Thickness of the matchup outline." value={theme.cardBorderWidth} min={0} max={6} step={1} display={`${theme.cardBorderWidth}px`} onChange={(value) => setTheme("cardBorderWidth", value)} /><SettingSlider label="Corner radius" help="Move from square cards to pill-like cards." value={theme.cardRadius} min={0} max={30} step={1} display={`${theme.cardRadius}px`} onChange={(value) => setTheme("cardRadius", value)} /><SettingSlider label="Shadow strength" help="Adds depth behind matchup cards." value={theme.cardShadow} min={0} max={100} step={5} display={`${theme.cardShadow}%`} onChange={(value) => setTheme("cardShadow", value)} /><div className="winnerMarkControls"><label className="studioCompactField"><span>Winner badge</span><div className="segmentedControl winnerMarkChoices">{(["star", "crown", "trophy", "bolt", "none"] as const).map((value) => <button type="button" className={theme.winnerMark === value ? "active" : ""} onClick={() => setTheme("winnerMark", value)} key={value}>{value === "star" ? "★ Star" : value === "crown" ? "♛ Crown" : value === "trophy" ? "🏆 Trophy" : value === "bolt" ? "⚡ Bolt" : "None"}</button>)}</div></label><StudioColor label="Winner badge color" value={theme.winnerMarkColor} onChange={(value) => setTheme("winnerMarkColor", value)} /></div></StudioSection>
        <StudioSection title="Images" description="Choose how contestant art sits inside every card."><div className="visualChoiceGrid">{(["rounded", "circle", "square"] as const).map((value) => <button type="button" className={theme.imageShape === value ? "chosen" : ""} onClick={() => setTheme("imageShape", value)} key={value}><i className={`shapeDemo ${value}`} /><b>{value}</b></button>)}</div><label className="studioCompactField"><span>Image fit</span><div className="segmentedControl"><button type="button" className={theme.imageFit === "cover" ? "active" : ""} onClick={() => setTheme("imageFit", "cover")}>Cover</button><button type="button" className={theme.imageFit === "contain" ? "active" : ""} onClick={() => setTheme("imageFit", "contain")}>Contain</button></div></label></StudioSection>
      </main>
      <aside className="studioPreviewColumn"><div className="previewToolbar"><div className="segmentedControl"><button type="button" className={previewDevice === "desktop" ? "active" : ""} onClick={() => setPreviewDevice("desktop")}>Desktop</button><button type="button" className={previewDevice === "mobile" ? "active" : ""} onClick={() => setPreviewDevice("mobile")}>Mobile</button></div><button type="button" className="surfaceToggle" onClick={() => setPreviewSurface(previewSurface === "dark" ? "light" : "dark")}>{previewSurface === "dark" ? "Light surround" : "Dark surround"}</button></div><BracketStudioPreview theme={theme} settings={settings} device={previewDevice} surface={previewSurface} /></aside>
    </div>
  </section>;
}

function StudioSection({ title, description, defaultOpen = false, children }: { title: string; description: string; defaultOpen?: boolean; children: ReactNode }) {
  return <details className="studioSection" open={defaultOpen}><summary><span><b>{title}</b><small>{description}</small></span><i>+</i></summary><div className="studioSectionBody">{children}</div></details>;
}

function StudioColor({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="studioColorField"><span>{label}</span><div><input type="color" value={value} onInput={(event) => onChange((event.target as HTMLInputElement).value)} onChange={(event) => onChange(event.target.value)} /><code>{value.toUpperCase()}</code></div></label>;
}

function BracketStudioPreview({ theme, settings, device, surface }: { theme: BracketTheme; settings: AppSettings; device: "desktop" | "mobile"; surface: "dark" | "light" }) {
  const style = {
    "--studio-canvas": theme.canvasBackgroundColor,
    "--studio-gradient": theme.canvasGradientEnd,
    "--studio-line": theme.connectorColor,
    "--studio-line-width": `${theme.connectorWidth}px`,
    "--studio-card": theme.cardBackground,
    "--studio-card-hover": theme.cardHoverBackground,
    "--studio-empty-card": theme.advancedRoundCardBackground,
    "--studio-selected-card": theme.selectedCardBackground,
    "--studio-winner-mark": theme.winnerMarkColor,
    "--studio-border": theme.cardBorderColor,
    "--studio-border-width": `${theme.cardBorderWidth}px`,
    "--studio-radius": `${theme.cardRadius}px`,
    "--studio-shadow": `${theme.cardShadow / 100}`,
  } as CSSProperties;
  return <div className={`studioPreviewShell ${surface} ${device}`}><div className={`studioMiniBracket pattern-${theme.canvasPattern} image-${theme.imageShape}`} style={{ ...style, "--studio-tint": theme.canvasTint / 100 } as CSSProperties}>
    <div className="miniRound miniRoundOne"><MiniMatchup first="Blue Moon" second="Golden Hour" selected /><MiniMatchup first="Electric Love" second="Midnight Rain" /></div>
    <svg className={`miniConnectors ${theme.connectorStyle}`} viewBox="0 0 420 430" preserveAspectRatio="none"><path d="M146 90 H205 V195 H274" /><path d="M146 250 H205 V195" /></svg>
    <div className="miniRound miniFinal"><MiniMatchup first="Blue Moon" second={null} /></div>
    <div className={`miniChampion mark-${theme.winnerMark}`}><span>{theme.winnerMark === "star" ? "★" : theme.winnerMark === "crown" ? "♛" : theme.winnerMark === "trophy" ? "🏆" : theme.winnerMark === "bolt" ? "⚡" : ""}</span><b>Blue Moon</b><small>Champion</small></div>
  </div></div>;
}

function MiniMatchup({ first, second, selected = false }: { first: string | null; second: string | null; selected?: boolean }) {
  const slot = (name: string | null, seed: string) => name
    ? <div className={selected && seed === "1" ? "selected" : ""}><i>{name.slice(0, 1)}</i><span><b>{name}</b><small>{seed}</small></span></div>
    : <div className="empty"><i>?</i><span><b>Winner TBD</b><small>—</small></span></div>;
  return <div className="miniMatchup">{slot(first, "1")}{slot(second, "8")}</div>;
}

function SettingSlider({ label, help, value, min, max, step, display, onChange }: { label: string; help: string; value: number; min: number; max: number; step: number; display: string; onChange: (value: number) => void }) {
  return <label className="settingRow"><div><b>{label}</b><small>{help}</small></div><input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} /><output>{display}</output></label>;
}

function CompetitionBracketCanvas({id,name,size,entries,order,winners,highlights,canSelect,onSelect,settings}: CompetitionCanvasProps & {settings:AppSettings}) {
  const contestants=useMemo(()=>entries.map(e=>({id:String(e.seed),seed:e.seed,name:e.name,shortName:e.name,details:e.details??"",imageUrl:e.image_url??"",accentColor:colors[(e.seed-1)%colors.length],overallSeed:overallSeedForSlot(e.seed,size)})),[entries,size]);
  const bySeed=useMemo(()=>new Map(contestants.map(e=>[e.seed,e])),[contestants]);
  const toWinnerMap=(map:Record<string,number>)=>Object.fromEntries(Object.entries(map).map(([k,v])=>[k,String(v)]));
  function participants(r:number,m:number) {
    const pair=r===1?[order[2*m],order[2*m+1]]:[winners[matchKey(r-1,m*2)],winners[matchKey(r-1,m*2+1)]];
    return pair.map(seed=>bySeed.get(seed)??null);
  }
  return <Bracket key={id} tournamentId={null} slug="" name={name} contestants={contestants} size={size} winners={toWinnerMap(winners)} highlightWinners={highlights?toWinnerMap(highlights):undefined}
    regionNames={defaultRegionNames(size)} seedingStyle="seedless" settings={settings} theme={defaultBracketTheme}
    editable={Boolean(canSelect)} participants={participants} canSelectMatch={canSelect} embedded
    onWinner={(r,m,e)=>onSelect?.(r,m,e.seed)} saveState="idle" submissionState="idle" onSave={()=>{}} onClear={()=>{}} onEdit={()=>{}} isOwner={false} fillMode={false} onBeginFill={()=>{}} onExitFill={()=>{}} ownerProfile={null} onOpenOwnerProfile={()=>{}} />;
}

function readableInk(hex: string, tint = 0) {
  const value = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : "14223b";
  const blend = Math.max(0, Math.min(1, tint / 100));
  const rgb = [0, 2, 4].map(i => {
    const v = (parseInt(value.slice(i, i + 2), 16) * (1 - blend) + 255 * blend) / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  });
  return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2] > .179 ? "#101827" : "#ffffff";
}

function Bracket({ tournamentId, slug, contestants, name, saveState, size, winners, regionNames, seedingStyle, settings, theme, editable, participants, onSave, onClear, onEdit, onWinner, isOwner, fillMode, submissionState, onBeginFill, onExitFill, ownerProfile, onOpenOwnerProfile, embedded = false, canSelectMatch, highlightWinners, onRetrySave }: {
  tournamentId: string | null; slug: string; contestants: Contestant[]; name: string; saveState: SaveState; size: number; winners: WinnerMap; regionNames: string[]; seedingStyle: SeedingStyle; settings: AppSettings; theme: BracketTheme; editable: boolean;
  participants: (round: number, match: number) => Array<Contestant | null>; onSave: () => void; onClear: () => void; onEdit: () => void; onRetrySave?: () => void;
  onWinner: (round: number, match: number, contestant: Contestant) => void; isOwner: boolean; fillMode: boolean; submissionState: SaveState; onBeginFill: () => void; onExitFill: () => void; ownerProfile: UserProfile | null; onOpenOwnerProfile: () => void; embedded?: boolean; canSelectMatch?: (round:number,match:number)=>boolean; highlightWinners?: WinnerMap;
}) {
  const [layout, setLayout] = useState<"canvas" | "matchup" | "regional">(() => {
    try {
      const saved = localStorage.getItem("fatbrackets:bracket-view");
      return !embedded && (saved === "matchup" || saved === "regional") ? saved : "canvas";
    } catch { return "canvas"; }
  });
  const matchupLayout = !embedded && layout === "matchup";
  const regionalLayout = !embedded && layout === "regional";
  const fixedLayout = matchupLayout || regionalLayout;
  // Keep focus outside the individual views, which mount/unmount on switching.
  const matchupFocusRef = useRef<MatchFocus | undefined>(undefined);
  const regionalStageRef = useRef(0);
  const regionalEntryRef = useRef<MatchFocus | undefined>(undefined);
  const canvasLastPickRef = useRef<MatchFocus | undefined>(undefined);
  const canvasHandoffRef = useRef<{type: "match"; focus: MatchFocus} | {type: "stage"; stage: number} | null>(null);
  const rememberMatchup = useCallback((focus: MatchFocus) => { matchupFocusRef.current = focus; }, []);
  const rememberRegion = useCallback((stage: number) => { regionalStageRef.current = stage; }, []);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef({
    active: false,
    pointerId: 0,
    x: 0,
    y: 0,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    velocityX: 0,
    velocityY: 0,
  });
  const momentumFrameRef = useRef<number | null>(null);
  const panRef = useRef({ x: 0, y: 0 });
  const scaleRef = useRef(settings.defaultZoom);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef({
    active: false,
    startDistance: 0,
    startScale: settings.defaultZoom,
    worldX: 0,
    worldY: 0,
  });
  const tapRef = useRef({ lastTime: 0, x: 0, y: 0 });
  const suppressDoubleClickUntilRef = useRef(0);
  const [scale, setScale] = useState(settings.defaultZoom);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [selectedRegion, setSelectedRegion] = useState("full");
  const [shareOpen, setShareOpen] = useState(false);
  const [nextMatchupMode, setNextMatchupMode] = useState(() => {
    if (typeof window === "undefined") return false;
    return !embedded && window.localStorage.getItem(nextMatchupModeKey) === "true";
  });
  useEffect(() => {
    setNextMatchupMode(!embedded && window.localStorage.getItem(nextMatchupModeKey) === "true");
  }, [tournamentId,embedded]);
  const rounds = Math.log2(size);
  const sideRounds = rounds - 1;
  const firstRoundMatchesPerSide = size / 4;
  const cardWidth = 280;
  const matchupHeight = 164;
  const roundGap = 355;
  const rowGap = size >= 64 ? 198 : size >= 32 ? 210 : 226;
  const canvasWidth = 330 + sideRounds * roundGap * 2;
  const canvasHeight = Math.max(560, firstRoundMatchesPerSide * rowGap + 80);
  const centerX = canvasWidth / 2;
  const centerY = canvasHeight / 2;
  const championId = winners[matchKey(rounds, 0)];
  const champion = contestants.find((item) => item.id === championId);
  const finalists = participants(rounds, 0);
  const regionCount = size >= 32 ? size / 16 : 0;
  const regionsPerSide = regionCount / 2;
  const regionRound = size >= 32 ? 4 : 0;
  const effectiveRegionNames = regionCount ? Array.from({ length: regionCount }, (_, index) => regionNames[index]?.trim() || `Region ${index + 1}`) : [];

  const clampPan = useCallback((nextPan: { x: number; y: number }, nextScale = scaleRef.current) => {
    const viewport = viewportRef.current;
    if (!viewport) return nextPan;
    const scaledWidth = canvasWidth * nextScale;
    const scaledHeight = canvasHeight * nextScale;
    const visibleX = Math.min(150, viewport.clientWidth * 0.34, scaledWidth * 0.34);
    const visibleY = Math.min(120, viewport.clientHeight * 0.34, scaledHeight * 0.34);
    const minX = visibleX - scaledWidth;
    const maxX = viewport.clientWidth - visibleX;
    const minY = visibleY - scaledHeight;
    const maxY = viewport.clientHeight - visibleY;
    return {
      x: Math.min(maxX, Math.max(minX, nextPan.x)),
      y: Math.min(maxY, Math.max(minY, nextPan.y)),
    };
  }, [canvasHeight, canvasWidth]);

  const updatePan = useCallback((nextPan: { x: number; y: number }, nextScale = scaleRef.current) => {
    const bounded = clampPan(nextPan, nextScale);
    panRef.current = bounded;
    setPan(bounded);
  }, [clampPan]);

  const updateScale = useCallback((nextScale: number) => {
    scaleRef.current = nextScale;
    setScale(nextScale);
  }, []);

  const stopMomentum = useCallback(() => {
    if (momentumFrameRef.current !== null) {
      cancelAnimationFrame(momentumFrameRef.current);
      momentumFrameRef.current = null;
    }
  }, []);

  const startMomentum = useCallback((velocityX: number, velocityY: number) => {
    stopMomentum();
    let vx = velocityX * settings.momentumSensitivity;
    let vy = velocityY * settings.momentumSensitivity;
    let previousTime = performance.now();

    const glide = (time: number) => {
      const elapsed = Math.min(32, time - previousTime);
      previousTime = time;
      const frameFactor = elapsed / 16.667;
      const frictionRetention = Math.max(0.72, Math.min(0.98, 1 - settings.frictionStrength / 1000));
      const friction = Math.pow(frictionRetention, frameFactor);
      vx *= friction;
      vy *= friction;

      if (Math.hypot(vx, vy) < 0.018) {
        momentumFrameRef.current = null;
        return;
      }

      updatePan({
        x: panRef.current.x + vx * elapsed,
        y: panRef.current.y + vy * elapsed,
      });
      momentumFrameRef.current = requestAnimationFrame(glide);
    };

    if (Math.hypot(vx, vy) >= 0.018) momentumFrameRef.current = requestAnimationFrame(glide);
  }, [settings.frictionStrength, settings.momentumSensitivity, stopMomentum, updatePan]);

  const matchCenters = useMemo(() => {
    const values = new Map<string, { x: number; y: number }>();
    for (const side of ["left", "right"] as const) {
      const matchOffset = side === "left" ? 0 : firstRoundMatchesPerSide;
      for (let index = 0; index < firstRoundMatchesPerSide; index++) {
        const match = matchOffset + index;
        const x = side === "left" ? centerX - sideRounds * roundGap : centerX + sideRounds * roundGap;
        const y = 70 + matchupHeight / 2 + index * rowGap;
        values.set(`${side}-1-${match}`, { x, y });
      }
      for (let round = 2; round <= sideRounds; round++) {
        const count = size / 2 ** (round + 1);
        const roundOffset = side === "left" ? 0 : count;
        for (let localMatch = 0; localMatch < count; localMatch++) {
          const match = roundOffset + localMatch;
          const previousOffset = side === "left" ? 0 : count * 2;
          const childOne = values.get(`${side}-${round - 1}-${previousOffset + localMatch * 2}`);
          const childTwo = values.get(`${side}-${round - 1}-${previousOffset + localMatch * 2 + 1}`);
          const x = side === "left"
            ? centerX - (sideRounds - round + 1) * roundGap
            : centerX + (sideRounds - round + 1) * roundGap;
          values.set(`${side}-${round}-${match}`, { x, y: ((childOne?.y ?? centerY) + (childTwo?.y ?? centerY)) / 2 });
        }
      }
    }
    return values;
  }, [centerX, centerY, firstRoundMatchesPerSide, rowGap, roundGap, sideRounds, size]);

  const fitCanvas = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const padding = 12;
    const nextScale = Math.min(settings.maximumZoom, Math.max(settings.minimumZoom, Math.min((viewport.clientWidth - padding) / canvasWidth, (viewport.clientHeight - padding) / canvasHeight)));
    updateScale(nextScale);
    stopMomentum();
    updatePan({
      x: (viewport.clientWidth - canvasWidth * nextScale) / 2,
      y: (viewport.clientHeight - canvasHeight * nextScale) / 2,
    });
  }, [canvasHeight, canvasWidth, settings.maximumZoom, settings.minimumZoom, stopMomentum, updatePan, updateScale]);

  const fitBounds = useCallback((bounds: { minX: number; minY: number; maxX: number; maxY: number }) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const padding = 18;
    const width = bounds.maxX - bounds.minX;
    const height = bounds.maxY - bounds.minY;
    const nextScale = Math.min(settings.maximumZoom, Math.max(settings.minimumZoom, Math.min((viewport.clientWidth - padding * 2) / width, (viewport.clientHeight - padding * 2) / height)));
    updateScale(nextScale);
    stopMomentum();
    updatePan({
      x: (viewport.clientWidth - width * nextScale) / 2 - bounds.minX * nextScale,
      y: (viewport.clientHeight - height * nextScale) / 2 - bounds.minY * nextScale,
    });
  }, [settings.maximumZoom, settings.minimumZoom, stopMomentum, updatePan, updateScale]);

  const getRegionBounds = useCallback((regionIndex: number) => {
    const side = regionIndex < regionsPerSide ? "left" : "right";
    const sideRegion = regionIndex % regionsPerSide;
    const firstRoundStart = (side === "left" ? 0 : firstRoundMatchesPerSide) + sideRegion * 8;
    const points: Array<{ x: number; y: number }> = [];
    for (let round = 1; round <= regionRound; round++) {
      const matchesInRegion = 2 ** (regionRound - round);
      const sideRoundCount = size / 2 ** (round + 1);
      const sideOffset = side === "left" ? 0 : sideRoundCount;
      const localStart = sideRegion * matchesInRegion;
      for (let local = 0; local < matchesInRegion; local++) {
        const point = matchCenters.get(`${side}-${round}-${sideOffset + localStart + local}`);
        if (point) points.push(point);
      }
    }
    if (!points.length) return null;
    const minX = Math.min(...points.map((point) => point.x)) - cardWidth / 2 - 26;
    const maxX = Math.max(...points.map((point) => point.x)) + cardWidth / 2 + 26;
    const minY = Math.min(...points.map((point) => point.y)) - matchupHeight / 2 - 58;
    const maxY = Math.max(...points.map((point) => point.y)) + matchupHeight / 2 + 26;
    return { minX, minY, maxX, maxY, firstRoundStart };
  }, [cardWidth, firstRoundMatchesPerSide, matchCenters, matchupHeight, regionRound, regionsPerSide, size]);

  const setNextMode = useCallback((enabled: boolean) => {
    setNextMatchupMode(enabled);
    if (!embedded) window.localStorage.setItem(nextMatchupModeKey, String(enabled));
  }, [embedded]);

  const leaveNextMatchupMode = useCallback(() => {
    if (nextMatchupMode) setNextMode(false);
  }, [nextMatchupMode, setNextMode]);

  const fitRegion = useCallback((regionIndex: number) => {
    const bounds = getRegionBounds(regionIndex);
    if (!bounds) return;
    leaveNextMatchupMode();
    setSelectedRegion(String(regionIndex));
    fitBounds(bounds);
  }, [fitBounds, getRegionBounds, leaveNextMatchupMode]);

  const finalStageLabel = size === 128 ? "Final Eight" : size === 64 ? "Final Four" : "Championship";
  const finalStageBounds = useMemo(() => {
    const points = [{x: centerX, y: centerY - 215}, {x: centerX, y: centerY + 215}];
    for (let round = regionRound + 1; regionCount && round < rounds; round++) {
      const count = size / 2 ** round;
      for (let match = 0; match < count; match++) {
        const point = matchCenters.get(`${match < count / 2 ? "left" : "right"}-${round}-${match}`);
        if (point) points.push({x: point.x, y: point.y - matchupHeight / 2}, {x: point.x, y: point.y + matchupHeight / 2});
      }
    }
    return {
      minX: Math.min(...points.map(p => p.x)) - Math.max(cardWidth / 2, 170) - 26,
      maxX: Math.max(...points.map(p => p.x)) + Math.max(cardWidth / 2, 170) + 26,
      minY: Math.min(...points.map(p => p.y)) - 38,
      maxY: Math.max(...points.map(p => p.y)) + 38,
    };
  }, [centerX, centerY, cardWidth, matchCenters, matchupHeight, regionCount, regionRound, rounds, size]);

  const fitFinalStage = useCallback((preserveNextMode = false) => {
    if (!preserveNextMode) leaveNextMatchupMode();
    setSelectedRegion("final-stage");
    fitBounds(finalStageBounds);
  }, [finalStageBounds, fitBounds, leaveNextMatchupMode]);

  const nextMatchup = useMemo(() => {
    for (let round = 1; round <= rounds; round++) {
      const count = size / 2 ** round;
      const sideCount = round === rounds ? count : count / 2;
      const candidates: Array<{ round: number; match: number; seed: number; side: "left" | "right" | "center"; y: number }> = [];

      for (let match = 0; match < count; match++) {
        const options = participants(round, match);
        if (!options[0] || !options[1] || winners[matchKey(round, match)]) continue;

        const side = round === rounds ? "center" : match < sideCount ? "left" : "right";
        const center = side === "center" ? { y: centerY } : matchCenters.get(`${side}-${round}-${match}`);
        candidates.push({
          round,
          match,
          seed: Math.min(displayedSeed(options[0], size, seedingStyle), displayedSeed(options[1], size, seedingStyle)),
          side,
          y: center?.y ?? centerY,
        });
      }

      if (candidates.length) {
        return candidates.sort((a, b) => {
          const sideOrder = { left: 0, right: 1, center: 2 } as const;
          return sideOrder[a.side] - sideOrder[b.side] || a.y - b.y || a.seed - b.seed || a.match - b.match;
        })[0];
      }
    }
    return null;
  }, [centerY, matchCenters, participants, rounds, seedingStyle, size, winners]);

  const getNextMatchupCenter = useCallback(() => {
    if (!nextMatchup) return null;
    if (nextMatchup.round === rounds) return { x: centerX, y: centerY };
    return matchCenters.get(`${nextMatchup.side}-${nextMatchup.round}-${nextMatchup.match}`) ?? null;
  }, [centerX, centerY, matchCenters, nextMatchup, rounds]);

  const focusNextMatchup = useCallback(() => {
    if (!nextMatchup) {
      fitFinalStage(true);
      return;
    }
    if (nextMatchup.round === rounds) {
      fitBounds({ minX: centerX - 360, minY: centerY - 330, maxX: centerX + 360, maxY: centerY + 330 });
      return;
    }

    const current = getNextMatchupCenter();
    if (!current || nextMatchup.side === "center") return;
    const points = [current];

    const sameRoundCount = size / 2 ** nextMatchup.round;
    const sideCount = sameRoundCount / 2;
    const sideStart = nextMatchup.side === "left" ? 0 : sideCount;
    const localMatch = nextMatchup.match - sideStart;
    if (localMatch > 0) {
      const above = matchCenters.get(`${nextMatchup.side}-${nextMatchup.round}-${nextMatchup.match - 1}`);
      if (above) points.push(above);
    } else {
      // Preserve the same amount of vertical context for the top matchup.
      points.push({ x: current.x, y: current.y - rowGap });
    }

    if (nextMatchup.round < sideRounds) {
      const parentCount = size / 2 ** (nextMatchup.round + 2);
      const parentOffset = nextMatchup.side === "left" ? 0 : parentCount;
      const parentMatch = parentOffset + Math.floor(localMatch / 2);
      const parent = matchCenters.get(`${nextMatchup.side}-${nextMatchup.round + 1}-${parentMatch}`);
      if (parent) points.push(parent);
    } else {
      points.push({ x: centerX, y: nextMatchup.side === "left" ? centerY - 160 : centerY + 160 });
    }

    const minX = Math.min(...points.map((point) => point.x)) - cardWidth / 2 - 42;
    const maxX = Math.max(...points.map((point) => point.x)) + cardWidth / 2 + 42;
    const minY = Math.min(...points.map((point) => point.y)) - matchupHeight / 2 - 42;
    const maxY = Math.max(...points.map((point) => point.y)) + matchupHeight / 2 + 42;
    setSelectedRegion("next");
    fitBounds({ minX, minY, maxX, maxY });
  }, [cardWidth, centerX, centerY, fitBounds, fitFinalStage, getNextMatchupCenter, matchCenters, matchupHeight, nextMatchup, rounds, rowGap, sideRounds, size]);

  const centerForMatch = useCallback((focus: MatchFocus) => {
    if (focus.round === rounds) return {x: centerX, y: centerY};
    const count = size / 2 ** focus.round;
    return matchCenters.get(`${focus.match < count / 2 ? "left" : "right"}-${focus.round}-${focus.match}`);
  }, [centerX, centerY, matchCenters, rounds, size]);

  const focusCanvasMatch = useCallback((focus: MatchFocus) => {
    const viewport = viewportRef.current;
    const center = centerForMatch(focus);
    if (!viewport || !center) return;
    // Keep both cards visible on a narrow screen, and honor the admin zoom limit.
    const final = focus.round === rounds;
    const nextScale = Math.max(settings.minimumZoom, Math.min(
      1.75, settings.maximumZoom,
      (viewport.clientWidth - 36) / (final ? Math.max(340, cardWidth) : cardWidth),
      (viewport.clientHeight - 36) / (final ? 428 : matchupHeight),
    ));
    stopMomentum();
    updateScale(nextScale);
    updatePan({x: viewport.clientWidth / 2 - center.x * nextScale, y: viewport.clientHeight / 2 - center.y * nextScale}, nextScale);
    setSelectedRegion(regionCount ? focus.round > 4 ? "final-stage" : String(stageForMatch(size, focus)) : "full");
  }, [cardWidth, centerForMatch, matchupHeight, regionCount, rounds, settings.maximumZoom, settings.minimumZoom, size, stopMomentum, updatePan, updateScale]);

  const focusCanvasStage = useCallback((stage: number) => {
    if (!regionCount) { setSelectedRegion("full"); fitCanvas(); }
    else if (stage === regionCount) { setSelectedRegion("final-stage"); fitBounds(finalStageBounds); }
    else {
      const bounds = getRegionBounds(stage);
      if (bounds) { setSelectedRegion(String(stage)); fitBounds(bounds); }
    }
  }, [finalStageBounds, fitBounds, fitCanvas, getRegionBounds, regionCount]);

  function matchFromCanvas(): MatchFocus {
    const viewport = viewportRef.current;
    if (!viewport) return canvasLastPickRef.current ?? {round: 1, match: 0};
    const {x, y} = panRef.current;
    const zoom = scaleRef.current;
    const recent = canvasLastPickRef.current;
    if (recent) {
      const center = centerForMatch(recent);
      if (center && center.x * zoom + x >= 0 && center.x * zoom + x <= viewport.clientWidth &&
          center.y * zoom + y >= 0 && center.y * zoom + y <= viewport.clientHeight) return recent;
    }
    if (nextMatchupMode && nextMatchup) return {round: nextMatchup.round, match: nextMatchup.match};
    // When zoomed out to the entire bracket, there is no specific local focus.
    if (x >= -1 && y >= -1 && x + canvasWidth * zoom <= viewport.clientWidth + 1 &&
        y + canvasHeight * zoom <= viewport.clientHeight + 1 && nextMatchup) {
      return {round: nextMatchup.round, match: nextMatchup.match};
    }
    const worldX = (viewport.clientWidth / 2 - x) / zoom;
    const worldY = (viewport.clientHeight / 2 - y) / zoom;
    let best: MatchFocus = {round: 1, match: 0};
    let distance = Infinity;
    for (let round = 1; round <= rounds; round++) {
      for (let match = 0; match < size / 2 ** round; match++) {
        const center = centerForMatch({round,match});
        if (!center) continue;
        const d = Math.hypot(center.x - worldX, center.y - worldY);
        if (d < distance) { best = {round,match}; distance = d; }
      }
    }
    return best;
  }

  function changeLayout(next: "canvas" | "matchup" | "regional") {
    if (next === layout) return;
    stopMomentum();
    if (layout === "canvas") {
      const focus = matchFromCanvas();
      if (next === "matchup") matchupFocusRef.current = focus;
      else {
        regionalStageRef.current = stageForMatch(size, focus);
        regionalEntryRef.current = focus;
      }
    } else if (layout === "matchup") {
      const focus = matchupFocusRef.current ?? {round: 1, match: 0};
      if (next === "regional") {
        regionalStageRef.current = stageForMatch(size, focus);
        regionalEntryRef.current = focus;
      } else {
        canvasLastPickRef.current = undefined;
        canvasHandoffRef.current = {type: "match", focus};
      }
    } else {
      const stage = regionalStageRef.current;
      if (next === "matchup") {
        matchupFocusRef.current = firstStageMatch(size, stage, ({round,match}) =>
          participants(round,match).some(entry => entry?.id && entry.id === winners[matchKey(round,match)]));
      } else {
        canvasLastPickRef.current = undefined;
        canvasHandoffRef.current = {type: "stage", stage};
      }
    }
    // A deliberate view handoff wins over automatic Next Matchup following.
    if (next === "canvas") setNextMode(false);
    setLayout(next);
    try { localStorage.setItem("fatbrackets:bracket-view", next); } catch { /* private storage may be unavailable */ }
  }

  const regionSeparatorYs = useMemo(() => {
    if (regionCount <= 2) return [];
    const bounds = Array.from({ length: regionsPerSide }, (_, index) => getRegionBounds(index)).filter((value): value is NonNullable<ReturnType<typeof getRegionBounds>> => Boolean(value)).sort((a, b) => a.minY - b.minY);
    return bounds.slice(0, -1).map((boundsItem, index) => (boundsItem.maxY + bounds[index + 1].minY) / 2);
  }, [getRegionBounds, regionCount, regionsPerSide]);

  useLayoutEffect(() => {
    if (fixedLayout) { stopMomentum(); return; }
    const viewport = viewportRef.current;
    if (!viewport) return;
    const handoff = canvasHandoffRef.current;
    canvasHandoffRef.current = null;
    if (handoff?.type === "match") focusCanvasMatch(handoff.focus);
    else if (handoff?.type === "stage") focusCanvasStage(handoff.stage);
    else fitCanvas();
    let width = viewport.clientWidth;
    let height = viewport.clientHeight;
    const observer = new ResizeObserver(() => {
      const nextWidth = viewport.clientWidth;
      const nextHeight = viewport.clientHeight;
      if (width === nextWidth && height === nextHeight) return;
      if (handoff) {
        // Preserve the world point under the viewport center on resize.
        updatePan({x: panRef.current.x + (nextWidth - width) / 2, y: panRef.current.y + (nextHeight - height) / 2});
      } else fitCanvas();
      width = nextWidth;
      height = nextHeight;
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [fitCanvas, fixedLayout, focusCanvasMatch, focusCanvasStage, stopMomentum, updatePan]);

  const winnersSignature = JSON.stringify(winners);
  useEffect(() => {
    if (!nextMatchupMode || fixedLayout) return;
    const timer = window.setTimeout(() => focusNextMatchup(), 80);
    return () => window.clearTimeout(timer);
  }, [focusNextMatchup, nextMatchupMode, winnersSignature, fixedLayout]);

  useEffect(() => () => stopMomentum(), [stopMomentum]);
  useEffect(() => { scaleRef.current = scale; }, [scale]);

  function toggleNextMatchupMode() {
    const enabled = !nextMatchupMode;
    setNextMode(enabled);
    if (enabled) window.setTimeout(() => focusNextMatchup(), 0);
    else if (selectedRegion === "next") setSelectedRegion("full");
  }

  function selectMatchupWinner(round: number, match: number, contestant: Contestant) {
    if (canSelectMatch && !canSelectMatch(round,match)) return;
    const isCurrentNextMatchup = nextMatchup?.round === round && nextMatchup?.match === match;
    if (nextMatchupMode && !isCurrentNextMatchup) setNextMode(false);
    canvasLastPickRef.current = {round, match};
    onWinner(round, match, contestant);
  }

  function zoomBy(amount: number, originX?: number, originY?: number) {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    const pointX = originX ?? rect.left + rect.width / 2;
    const pointY = originY ?? rect.top + rect.height / 2;
    const localX = pointX - rect.left;
    const localY = pointY - rect.top;
    const nextScale = Math.min(settings.maximumZoom, Math.max(settings.minimumZoom, scale + amount));
    const worldX = (localX - pan.x) / scale;
    const worldY = (localY - pan.y) / scale;
    stopMomentum();
    const nextPan = clampPan({ x: localX - worldX * nextScale, y: localY - worldY * nextScale }, nextScale);
    updateScale(nextScale);
    updatePan(nextPan, nextScale);
  }

  function zoomInAtPoint(clientX: number, clientY: number) {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const currentScale = scaleRef.current;
    const nextScale = Math.min(settings.maximumZoom, currentScale * (1 + settings.doubleTapZoomPercent / 100));
    if (nextScale <= currentScale) return;
    const worldX = (localX - panRef.current.x) / currentScale;
    const worldY = (localY - panRef.current.y) / currentScale;
    stopMomentum();
    const nextPan = clampPan({
      x: localX - worldX * nextScale,
      y: localY - worldY * nextScale,
    }, nextScale);
    updateScale(nextScale);
    updatePan(nextPan, nextScale);
  }

  function pointerPair() {
    return Array.from(pointersRef.current.entries()).slice(0, 2);
  }

  function beginPinch() {
    const viewport = viewportRef.current;
    const pair = pointerPair();
    if (!viewport || pair.length < 2) return;
    const [, first] = pair[0];
    const [, second] = pair[1];
    const rect = viewport.getBoundingClientRect();
    const midpointX = (first.x + second.x) / 2 - rect.left;
    const midpointY = (first.y + second.y) / 2 - rect.top;
    const currentScale = scaleRef.current;
    pinchRef.current = {
      active: true,
      startDistance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y)),
      startScale: currentScale,
      worldX: (midpointX - panRef.current.x) / currentScale,
      worldY: (midpointY - panRef.current.y) / currentScale,
    };
    dragRef.current.active = false;
    stopMomentum();
    viewport.classList.add("dragging");
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button, select, input, textarea, .viewportControls")) return;
    event.preventDefault();
    stopMomentum();
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);

    if (pointersRef.current.size >= 2) {
      beginPinch();
      return;
    }

    const now = performance.now();
    dragRef.current = {
      active: true,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startX: panRef.current.x,
      startY: panRef.current.y,
      lastX: event.clientX,
      lastY: event.clientY,
      lastTime: now,
      velocityX: 0,
      velocityY: 0,
    };
    event.currentTarget.classList.add("dragging");
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pinchRef.current.active && pointersRef.current.size >= 2) {
      event.preventDefault();
      const viewport = viewportRef.current;
      const pair = pointerPair();
      if (!viewport || pair.length < 2) return;
      const [, first] = pair[0];
      const [, second] = pair[1];
      const rect = viewport.getBoundingClientRect();
      const midpointX = (first.x + second.x) / 2 - rect.left;
      const midpointY = (first.y + second.y) / 2 - rect.top;
      const distance = Math.max(1, Math.hypot(second.x - first.x, second.y - first.y));
      const nextScale = Math.min(
        settings.maximumZoom,
        Math.max(settings.minimumZoom, pinchRef.current.startScale * (distance / pinchRef.current.startDistance)),
      );
      const nextPan = clampPan({
        x: midpointX - pinchRef.current.worldX * nextScale,
        y: midpointY - pinchRef.current.worldY * nextScale,
      }, nextScale);
      updateScale(nextScale);
      updatePan(nextPan, nextScale);
        return;
    }

    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== event.pointerId) return;
    const now = performance.now();
    const elapsed = Math.max(1, now - drag.lastTime);
    const instantVelocityX = (event.clientX - drag.lastX) / elapsed;
    const instantVelocityY = (event.clientY - drag.lastY) / elapsed;
    drag.velocityX = drag.velocityX * 0.68 + instantVelocityX * 0.32;
    drag.velocityY = drag.velocityY * 0.68 + instantVelocityY * 0.32;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    drag.lastTime = now;
    const dragDistance = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
    if (nextMatchupMode && dragDistance > 50) setNextMode(false);
    const nextPan = clampPan({ x: drag.startX + event.clientX - drag.x, y: drag.startY + event.clientY - drag.y });
    updatePan(nextPan);
  }

  function stopDragging(event: ReactPointerEvent<HTMLDivElement>) {
    const wasPinching = pinchRef.current.active;
    const drag = dragRef.current;
    pointersRef.current.delete(event.pointerId);

    if (wasPinching) {
      pinchRef.current.active = false;
      drag.active = false;
      if (pointersRef.current.size === 1) {
        const [remainingId, remaining] = Array.from(pointersRef.current.entries())[0];
        const now = performance.now();
        dragRef.current = {
          active: true,
          pointerId: remainingId,
          x: remaining.x,
          y: remaining.y,
          startX: panRef.current.x,
          startY: panRef.current.y,
          lastX: remaining.x,
          lastY: remaining.y,
          lastTime: now,
          velocityX: 0,
          velocityY: 0,
        };
      } else {
        event.currentTarget.classList.remove("dragging");
      }
      return;
    }

    if (!drag.active || drag.pointerId !== event.pointerId) return;
    drag.active = false;
    event.currentTarget.classList.remove("dragging");

    const movement = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
    if (event.pointerType === "touch" && movement < 12) {
      const now = performance.now();
      const previousTap = tapRef.current;
      const closeToPreviousTap = Math.hypot(event.clientX - previousTap.x, event.clientY - previousTap.y) < 32;
      if (now - previousTap.lastTime < 350 && closeToPreviousTap) {
        tapRef.current = { lastTime: 0, x: 0, y: 0 };
        suppressDoubleClickUntilRef.current = Date.now() + 500;
        zoomInAtPoint(event.clientX, event.clientY);
        return;
      }
      tapRef.current = { lastTime: now, x: event.clientX, y: event.clientY };
    }

    const idleFor = performance.now() - drag.lastTime;
    if (movement >= 12 && idleFor < 90) startMomentum(drag.velocityX, drag.velocityY);
  }

  function connectorPath(from: { x: number; y: number }, to: { x: number; y: number }, side: "left" | "right") {
    const startX = side === "left" ? from.x + cardWidth / 2 : from.x - cardWidth / 2;
    const endX = side === "left" ? to.x - cardWidth / 2 : to.x + cardWidth / 2;
    const bendX = (startX + endX) / 2;
    return `M ${startX} ${from.y} H ${bendX} V ${to.y} H ${endX}`;
  }

  const roundLabel = (round: number) => round === sideRounds ? "Semifinal" : round === 1 ? `Round of ${size}` : `Round of ${size / 2 ** (round - 1)}`;
  const finalistY = [centerY - 160, centerY + 160];

  return <div className={`bracketPage canvasPage ${fixedLayout ? "fixedMatchupPage" : ""} ${embedded?"embeddedCompetitionCanvas":""} theme-${theme.preset} image-${theme.imageShape}`} style={{ "--matchup-hover-scale": settings.matchupHoverScale, "--theme-gradient": theme.canvasGradientEnd, "--connector-color": theme.connectorColor, "--connector-width": `${theme.connectorWidth}px`, "--connector-dash": theme.connectorStyle === "dashed" ? "12 9" : theme.connectorStyle === "dotted" ? "2 8" : "none", "--card-bg": theme.cardBackground, "--advanced-card-bg": theme.advancedRoundCardBackground, "--card-hover-bg": theme.cardHoverBackground, "--winner-mark-color": theme.winnerMarkColor, "--card-border": theme.cardBorderColor, "--card-border-width": `${theme.cardBorderWidth}px`, "--card-radius": `${theme.cardRadius}px`, "--card-shadow-alpha": theme.cardShadow / 100, "--image-fit": theme.imageFit } as CSSProperties}>
    {!embedded && <div className="bracketHeading canvasHeading bracketWorkspaceHeading">
      <div className="canvasTitle">
        <h1 title={name}>{name}</h1>
        <div className="bracketByline"><p>{matchupLayout ? "Choose a winner or navigate between matchups." : regionalLayout ? "Navigate regions and choose winners in the fixed bracket." : "Drag to move. Scroll or pinch to zoom. Double-click or double-tap to zoom toward that point."}</p>{ownerProfile && <button className="ownerProfileLink" onClick={onOpenOwnerProfile}>by {ownerProfile.display_name || [ownerProfile.first_name, ownerProfile.last_name].filter(Boolean).join(" ") || "creator"}</button>}</div>
      </div>
      <div className={`bracketToolRail${isOwner && !fillMode ? " ownerAutoSave" : ""}`} aria-label="Bracket controls">
        <div className="bracketModeGroup" role="group" aria-label="Bracket view">
          <button type="button" aria-pressed={!fixedLayout} onClick={() => changeLayout("canvas")}>Canvas</button>
          <button type="button" aria-pressed={regionalLayout} onClick={() => changeLayout("regional")}>Regional</button>
          <button type="button" aria-pressed={matchupLayout} onClick={() => changeLayout("matchup")}>Matchup</button>
        </div>
        {isOwner && !fillMode && <div className="bracketAutoStatus"><span className="bracketToolStatus" role="status"><SaveLabel state={saveState}/></span>{saveState === "error" && <button type="button" className="bracketRetryButton" onClick={onRetrySave}>Retry</button>}</div>}
        <div className="bracketToolGroup" role="group" aria-label="Bracket actions">
          <button type="button" className="bracketToolButton" onClick={() => setShareOpen(true)}>{fillMode ? "Share picks" : "Share"}</button>
          {isOwner && <button type="button" className="bracketToolButton" onClick={onEdit}>Edit bracket</button>}
          {isOwner && <button type="button" className="bracketToolButton bracketToolDanger" onClick={onClear}>Clear</button>}
          {fillMode && <><button type="button" className="bracketToolButton" onClick={onExitFill}>Exit picks</button><button type="button" className="bracketToolButton bracketToolDanger" onClick={onClear}>Clear picks</button></>}
        </div>
        {fillMode ? <div className="bracketToolSave">
          <button type="button" className="bracketToolButton bracketToolPrimary" onClick={onSave}>Submit picks</button>
          <span className="bracketToolStatus" role="status"><SaveLabel state={submissionState}/></span>
        </div> : !isOwner && <div className="bracketToolSave">
          <button type="button" className="bracketToolButton bracketToolPrimary" onClick={onBeginFill}>Fill out bracket</button>
          <span className="bracketToolStatus">View only</span>
        </div>}
      </div>
    </div>}
    {matchupLayout ? <MatchupView key={`${tournamentId}-${fillMode ? "fill" : "bracket"}-${editable}`}
      size={size} winners={winners} participants={participants} editable={editable} regions={effectiveRegionNames}
      initialFocus={matchupFocusRef.current} onFocusChange={rememberMatchup}
      seedLabel={(item) => seedingStyle === "seedless" ? null : displayedSeed(item, size, seedingStyle)}
      onWinner={onWinner} pattern={theme.canvasPattern} canvas={theme.canvasBackgroundColor} gradient={theme.canvasGradientEnd} tint={theme.canvasTint}
      selectedColor={theme.selectedCardBackground} selectedText={readableInk(theme.selectedCardBackground)} cardText={readableInk(theme.cardBackground)}
      emptyText={readableInk(theme.advancedRoundCardBackground)} surfaceText={readableInk(theme.canvasBackgroundColor, theme.canvasTint)} hoverText={readableInk(theme.cardHoverBackground)}
      winnerMark={{ star: "★", crown: "♛", trophy: "🏆", bolt: "⚡", none: "" }[theme.winnerMark]}
    /> : regionalLayout ? <RegionalView key={`${tournamentId}-${fillMode ? "fill" : "bracket"}-${editable}`}
      size={size} names={effectiveRegionNames} winners={winners} participants={participants} editable={editable}
      initialStage={regionalStageRef.current} initialFocus={regionalEntryRef.current} onStageChange={rememberRegion}
      seedLabel={(item) => seedingStyle === "seedless" ? null : displayedSeed(item, size, seedingStyle)}
      onWinner={onWinner} pattern={theme.canvasPattern} canvas={theme.canvasBackgroundColor} gradient={theme.canvasGradientEnd} tint={theme.canvasTint}
      selectedColor={theme.selectedCardBackground} selectedText={readableInk(theme.selectedCardBackground)} cardText={readableInk(theme.cardBackground)}
      emptyText={readableInk(theme.advancedRoundCardBackground)} surfaceText={readableInk(theme.canvasBackgroundColor, theme.canvasTint)} hoverText={readableInk(theme.cardHoverBackground)}
      winnerMark={{ star: "★", crown: "♛", trophy: "🏆", bolt: "⚡", none: "" }[theme.winnerMark]}
    /> : <div
      className={`bracketViewport pattern-${theme.canvasPattern}`}
      style={{ "--canvas-bg": theme.canvasBackgroundColor, "--canvas-tint": theme.canvasTint / 100 } as CSSProperties}
      ref={viewportRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stopDragging}
      onPointerCancel={stopDragging}
      onDoubleClick={(event) => {
        if (Date.now() < suppressDoubleClickUntilRef.current) return;
        if ((event.target as HTMLElement).closest("button, select, .viewportControls")) return;
        zoomInAtPoint(event.clientX, event.clientY);
      }}
      onWheel={(event) => { event.preventDefault(); zoomBy(event.deltaY > 0 ? -0.07 : 0.07, event.clientX, event.clientY); }}
    >
      {(embedded ? regionCount > 0 : true) && <div className={`canvasOverlayNav${!embedded ? " canvasNextOnly" : ""}`}>
        {embedded && regionCount > 0 && <select className="regionSelect" aria-label="Choose region" value={selectedRegion === "next" ? "next" : selectedRegion} onChange={(event) => {
          const value = event.target.value;
          if (value === "full") { leaveNextMatchupMode(); setSelectedRegion(value); fitCanvas(); }
          else if (value === "next") { setNextMode(true); focusNextMatchup(); }
          else if (value === "final-stage") fitFinalStage();
          else fitRegion(Number(value));
        }}>
          <option value="full">All</option>
          {!embedded&&<option value="next">Next matchup</option>}
          {effectiveRegionNames.map((region, index) => <option value={index} key={index}>{region}</option>)}
          <option value="final-stage">{finalStageLabel}</option>
        </select>}
        {!embedded&&<button
          className={`nextMatchupButton ${nextMatchupMode ? "active" : ""}`}
          onClick={toggleNextMatchupMode}
          aria-pressed={nextMatchupMode}
          title={nextMatchupMode ? "Turn off automatic next-matchup focus" : "Turn on automatic next-matchup focus"}
        >
          {nextMatchup ? `${nextMatchupMode ? "Following" : "Next"}: Round ${nextMatchup.round}, Seed ${nextMatchup.seed}` : nextMatchupMode ? "Following: Complete" : "Bracket complete"}
        </button>}
      </div>}
      <div className="viewportControls" aria-label="Bracket canvas controls">
        <button onClick={() => zoomBy(-0.1)} aria-label="Zoom out">−</button>
        <span>{Math.round(scale * 100)}%</span>
        <button onClick={() => zoomBy(0.1)} aria-label="Zoom in">＋</button>
        <button onClick={fitCanvas}>Center</button>
      </div>
      <div className="bracketCanvas" style={{ width: canvasWidth, height: canvasHeight, transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}>
        {theme.showRegionAxes && regionCount > 0 && <div className="regionAxes" aria-hidden="true"><i className="regionAxis vertical" style={{ left: centerX }} />{regionSeparatorYs.map((axisY, index) => <i className="regionAxis horizontal" style={{ top: axisY }} key={index} />)}</div>}
        <svg className="bracketConnectors" width={canvasWidth} height={canvasHeight} aria-hidden="true">
          {(["left", "right"] as const).flatMap((side) => {
            const paths: ReactNode[] = [];
            for (let round = 1; round < sideRounds; round++) {
              const currentCount = size / 2 ** (round + 2);
              const currentOffset = side === "left" ? 0 : currentCount;
              const childOffset = side === "left" ? 0 : currentCount * 2;
              for (let match = 0; match < currentCount; match++) {
                const parent = matchCenters.get(`${side}-${round + 1}-${currentOffset + match}`);
                const childOne = matchCenters.get(`${side}-${round}-${childOffset + match * 2}`);
                const childTwo = matchCenters.get(`${side}-${round}-${childOffset + match * 2 + 1}`);
                if (parent && childOne) paths.push(<path key={`${side}-${round}-${match}-a`} d={connectorPath(childOne, parent, side)} />);
                if (parent && childTwo) paths.push(<path key={`${side}-${round}-${match}-b`} d={connectorPath(childTwo, parent, side)} />);
              }
            }
            const semifinal = matchCenters.get(`${side}-${sideRounds}-${side === "left" ? 0 : 1}`);
            if (semifinal) {
              const target = { x: centerX, y: side === "left" ? finalistY[0] : finalistY[1] };
              paths.push(<path key={`${side}-finalist`} d={connectorPath(semifinal, target, side)} />);
            }
            return paths;
          })}
          <path d={`M ${centerX} ${finalistY[0] + 54} V ${centerY - 62}`} />
          <path d={`M ${centerX} ${finalistY[1] - 54} V ${centerY + 62}`} />
        </svg>

        {regionCount > 0 && effectiveRegionNames.map((region, regionIndex) => {
          const bounds = getRegionBounds(regionIndex);
          if (!bounds) return null;
          const side = regionIndex < regionsPerSide ? "left" : "right";
          return <div
            className={`regionWatermark ${side} ${selectedRegion === String(regionIndex) ? "active" : ""}`}
            key={regionIndex}
            style={{ left: (bounds.minX + bounds.maxX) / 2, top: (bounds.minY + bounds.maxY) / 2 }}
            aria-hidden="true"
          >
            <span>{region}</span>
          </div>;
        })}

        {(["left", "right"] as const).flatMap((side) => Array.from({ length: sideRounds }, (_, roundIndex) => {
          const round = roundIndex + 1;
          const count = size / 2 ** (round + 1);
          const offset = side === "left" ? 0 : count;
          const x = side === "left" ? centerX - (sideRounds - round + 1) * roundGap : centerX + (sideRounds - round + 1) * roundGap;
          return <section className={`canvasRound ${side}`} key={`${side}-${round}`} style={{ left: x - cardWidth / 2 }}>
            <h2>{roundLabel(round)}</h2>
            {Array.from({ length: count }, (_, localMatch) => {
              const match = offset + localMatch;
              const center = matchCenters.get(`${side}-${round}-${match}`) ?? { x, y: centerY };
              return <MatchupCard
                key={match}
                top={center.y - matchupHeight / 2}
                width={cardWidth}
                options={participants(round, match)}
                winnerId={(highlightWinners??winners)[matchKey(round, match)]}
                seedLabel={(item) => seedingStyle === "seedless" ? null : displayedSeed(item, size, seedingStyle)}
                editable={editable && (!canSelectMatch || canSelectMatch(round,match))}
                onWinner={(item) => selectMatchupWinner(round, match, item)}
              />;
            })}
          </section>;
        }))}

        <div className="finalStage" style={{ left: centerX - cardWidth / 2, top: finalistY[0] - 54 }}>
          <h2>Finalist</h2>
          <FinalistCard editable={editable && (!canSelectMatch || canSelectMatch(rounds,0))} seedLabel={(item) => seedingStyle === "seedless" ? null : displayedSeed(item, size, seedingStyle)} contestant={finalists[0]} selected={(highlightWinners??winners)[matchKey(rounds,0)] === finalists[0]?.id} onClick={() => finalists[0] && selectMatchupWinner(rounds, 0, finalists[0])} />
        </div>
        <div className="finalStage bottom" style={{ left: centerX - cardWidth / 2, top: finalistY[1] - 54 }}>
          <FinalistCard editable={editable && (!canSelectMatch || canSelectMatch(rounds,0))} seedLabel={(item) => seedingStyle === "seedless" ? null : displayedSeed(item, size, seedingStyle)} contestant={finalists[1]} selected={(highlightWinners??winners)[matchKey(rounds,0)] === finalists[1]?.id} onClick={() => finalists[1] && selectMatchupWinner(rounds, 0, finalists[1])} />
          <h2>Finalist</h2>
        </div>
        <ChampionCard seedLabel={(item) => seedingStyle === "seedless" ? null : displayedSeed(item, size, seedingStyle)} contestant={champion} left={centerX - 170} top={centerY - 82} winnerMark={theme.winnerMark} />
      </div>
    </div>}
    {!embedded && shareOpen && <BracketShareModal
      name={name}
      creator={ownerProfile?.display_name || [ownerProfile?.first_name, ownerProfile?.last_name].filter(Boolean).join(" ") || "FatBrackets user"}
      slug={slug}
      tournamentId={tournamentId}
      contestants={contestants}
      winners={winners}
      size={size}
      theme={theme}
      seedingStyle={seedingStyle}
      initialLayout={size > 32 ? "spotlight" : "bracket"}
      onClose={() => setShareOpen(false)}
    />}
  </div>;
}

function BracketShareModal({ name, creator, slug, tournamentId, contestants, winners, size, theme, seedingStyle, initialLayout, onClose }: {
  name: string; creator: string; slug: string; tournamentId: string | null; contestants: Contestant[]; winners: WinnerMap; size: number; theme: BracketTheme; seedingStyle: SeedingStyle; initialLayout: ShareLayout; onClose: () => void;
}) {
  const savedPrefs = (() => { try { return JSON.parse(window.localStorage.getItem("fatbrackets:share-preferences") || "{}"); } catch { return {}; } })() as Partial<{ layout: ShareLayout; format: ShareFormat; showImages: boolean; showSeeds: boolean; showCreator: boolean }>;
  const [layout, setLayout] = useState<ShareLayout>(savedPrefs.layout || initialLayout);
  const [format, setFormat] = useState<ShareFormat>(savedPrefs.format || "social");
  const [showImages, setShowImages] = useState(savedPrefs.showImages ?? true);
  const [showSeeds, setShowSeeds] = useState(savedPrefs.showSeeds ?? (seedingStyle !== "seedless"));
  const [showCreator, setShowCreator] = useState(savedPrefs.showCreator ?? true);
  const [previewUrl, setPreviewUrl] = useState("");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const link = shareUrl(slug, tournamentId);

  const generation = useRef(0);
  const regenerate = useCallback(async () => {
    const currentGeneration = ++generation.current;
    setWorking(true); setMessage(""); setBlob(null); setPreviewUrl("");
    try {
      const filtered = showImages ? await filterSocialPreviewImages(contestants) : { entries: contestants, unavailable: false };
      const next = await createBracketShareImage({ name, creator, contestants: filtered.entries, winners, size, theme, layout, format, showImages, showSeeds, showCreator, seedingStyle });
      if (generation.current !== currentGeneration) return;
      setBlob(next);
      setPreviewUrl(URL.createObjectURL(next));
      if (filtered.unavailable) setMessage("Image visibility could not be verified. This preview contains no entry photos.");
    } catch (error) {
      if (generation.current !== currentGeneration) return;
      console.error(error); setMessage(error instanceof Error ? error.message : "Could not create share image.");
    } finally { if (generation.current === currentGeneration) setWorking(false); }
  }, [name, creator, contestants, winners, size, theme, layout, format, showImages, showSeeds, showCreator, seedingStyle]);

  useEffect(() => { void regenerate(); return () => { generation.current++; }; }, [regenerate]);
  useEffect(() => {
    window.localStorage.setItem("fatbrackets:share-preferences", JSON.stringify({ layout, format, showImages, showSeeds, showCreator }));
  }, [layout, format, showImages, showSeeds, showCreator]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  async function nativeShare() {
    try {
      const file = blob ? new File([blob], `${(slug || "fatbrackets").replace(/[^a-z0-9-]+/gi,"-")}.png`, { type: "image/png" }) : null;
      if (navigator.share) {
        const shareData: ShareData = { title: name, text: `Check out ${name} on FatBrackets`, url: link };
        if (file && navigator.canShare?.({ files: [file] })) shareData.files = [file];
        await navigator.share(shareData); return;
      }
      await navigator.clipboard.writeText(link); setMessage("Link copied.");
    } catch (error) { if ((error as DOMException)?.name !== "AbortError") setMessage("Could not open the share menu."); }
  }

  async function copyLink() { await navigator.clipboard.writeText(link); setMessage("Link copied."); }
  async function copyImage() {
    if (!blob || typeof ClipboardItem === "undefined") return setMessage("Image copy is not supported in this browser.");
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); setMessage("Image copied."); }
    catch { setMessage("Could not copy the image. Try Download Image instead."); }
  }
  function downloadImage() {
    if (!blob) return; const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=`${(slug || name || "fatbrackets").replace(/[^a-z0-9-]+/gi,"-")}-${format}.png`; a.click(); window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  return <><button className="scrim shareScrim" aria-label="Close share dialog" onClick={onClose} /><aside className="shareBracketModal">
    <div className="shareModalHeader"><div><small>SHARE BRACKET</small><h2>{name}</h2><p>Create a social image and link straight back to this bracket.</p></div><button className="shareClose" onClick={onClose}>×</button></div>
    <div className="shareModalBody">
      <div className={`sharePreview ${format}`}>{working && <span className="sharePreviewLoading">Building preview…</span>}{previewUrl && <img src={previewUrl} alt={`Share preview for ${name}`} />}</div>
      <div className="shareControls">
        <div><small>LAYOUT</small><div className="shareSegment"><button className={layout === "bracket" ? "active" : ""} onClick={() => setLayout("bracket")}>Bracket</button><button className={layout === "spotlight" ? "active" : ""} onClick={() => setLayout("spotlight")}>Spotlight</button></div></div>
        <div><small>FORMAT</small><div className="shareSegment"><button className={format === "social" ? "active" : ""} onClick={() => setFormat("social")}>Social 1200×630</button><button className={format === "square" ? "active" : ""} onClick={() => setFormat("square")}>Square 1080</button></div></div>
        <div className="shareToggleGrid">
          <label className="shareCheck"><input type="checkbox" checked={showImages} onChange={(event) => setShowImages(event.target.checked)} /> Show entry images</label>
          {seedingStyle !== "seedless" && <label className="shareCheck"><input type="checkbox" checked={showSeeds} onChange={(event) => setShowSeeds(event.target.checked)} /> Show seeds</label>}
          <label className="shareCheck"><input type="checkbox" checked={showCreator} onChange={(event) => setShowCreator(event.target.checked)} /> Show creator</label>
        </div>
        <button className="shareFullSize" onClick={() => { if (previewUrl) window.open(previewUrl, "_blank", "noopener,noreferrer"); }} disabled={working || !previewUrl}>Open full-size preview</button>
        <div className="shareActionStack"><button className="sharePrimary" onClick={nativeShare} disabled={working}>Share…</button><button onClick={copyLink}>Copy Link</button><button onClick={copyImage} disabled={working || !blob}>Copy Image</button><button onClick={downloadImage} disabled={working || !blob}>Download Image</button></div>
        <div className="shareLinkPreview"><small>PUBLIC LINK</small><code>{link}</code></div>
        {message && <p className="shareMessage">{message}</p>}
      </div>
    </div>
  </aside></>;
}

function MatchupCard({ options, winnerId, seedLabel, editable, onWinner, top, width }: {
  options: Array<Contestant | null>; winnerId?: string; seedLabel: (item: Contestant) => number | null; editable: boolean; onWinner: (item: Contestant) => void; top: number; width: number;
}) {
  return <div className="canvasMatchup" style={{ top, width }}>
    {options.map((item, slot) => item ? <button disabled={!editable} className={`${winnerId === item.id ? "winner" : ""} ${!editable ? "readOnly" : ""} ${seedLabel(item) === null ? "seedlessCard" : ""}`} key={item.id ?? item.seed} onClick={() => editable && onWinner(item)}>
      <ContestantPhoto contestant={item} />
      {seedLabel(item) !== null && <span className="seedBadge">{seedLabel(item)}</span>}
      <span className="contestantCopy"><b>{item.shortName || item.name}</b><small>{item.details || (editable ? "Click to advance" : "View contestant")}</small></span>
      <em>{winnerId === item.id ? "✓" : "›"}</em>
    </button> : <div className="canvasTbd" key={slot}><span>?</span><div><b>Winner TBD</b><small>Complete the previous matchup</small></div></div>)}
  </div>;
}

function FinalistCard({ contestant, selected, seedLabel, editable, onClick }: { contestant: Contestant | null; selected: boolean; seedLabel: (item: Contestant) => number | null; editable: boolean; onClick: () => void }) {
  return contestant ? <button disabled={!editable} className={`finalistCard ${selected ? "winner" : ""} ${!editable ? "readOnly" : ""} ${seedLabel(contestant) === null ? "seedlessCard" : ""}`} onClick={() => editable && onClick()}>
    <ContestantPhoto contestant={contestant} />
    {seedLabel(contestant) !== null && <span className="seedBadge">{seedLabel(contestant)}</span>}
    <span className="contestantCopy"><b>{contestant.name}</b><small>{contestant.details || "Choose as champion"}</small></span>
    <em>{selected ? "✓" : "›"}</em>
  </button> : <div className="finalistCard canvasTbd"><span>?</span><div><b>Finalist TBD</b><small>Complete the semifinal</small></div></div>;
}

function ChampionCard({ contestant, left, top, seedLabel, winnerMark }: { contestant?: Contestant; left: number; top: number; seedLabel: (item: Contestant) => number | null; winnerMark: BracketTheme["winnerMark"] }) {
  const mark = winnerMark === "star" ? "★" : winnerMark === "crown" ? "♛" : winnerMark === "trophy" ? "🏆" : winnerMark === "bolt" ? "⚡" : "";
  return <section className={`centerChampion ${contestant ? "ready" : ""}`} style={{ left, top }}>
    {winnerMark !== "none" && <div className={`championCrown mark-${winnerMark}`}>{mark}</div>}
    {contestant ? <>
      <ContestantPhoto contestant={contestant} large />
      <small>FATBRACKETS CHAMPION</small>
      <h2>{contestant.name}</h2>
      {seedLabel(contestant) !== null && <p>Seed #{seedLabel(contestant)}</p>}
    </> : <><div className="emptyChampion">?</div><small>AWAITING A WINNER</small><h2>Your champion</h2><p>Choose the winner of the final.</p></>}
  </section>;
}

function ContestantPhoto({ contestant, large = false }: { contestant: Contestant; large?: boolean }) {
  return <i className={large ? "contestantPhoto large" : "contestantPhoto"} style={{ background: contestant.accentColor }}>
    {contestant.imageUrl ? <img src={contestant.imageUrl} alt={`${contestant.name}`} /> : initials(contestant.name)}
  </i>;
}

function SaveLabel({ state }: { state: SaveState }) {
  return <span className={`saveStatus ${state}`}>{state === "saving" ? "● Saving…" : state === "saved" ? "● Saved" : state === "error" ? "● Save failed" : "● Unsaved changes"}</span>;
}

function AuthModal(props: { email: string; password: string; message: string; mode: "login" | "signup"; onAuth: () => void; onClose: () => void; onEmail: (value: string) => void; onPassword: (value: string) => void; onMode: () => void }) {
  return <><button className="scrim authScrim" aria-label="Close sign in" onClick={props.onClose} /><section className="authModal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
    <button className="authClose" onClick={props.onClose}>×</button><small>FATBRACKETS ACCOUNT</small><h2 id="auth-title">{props.mode === "login" ? "Welcome back" : "Create your account"}</h2><p>Sign in to save brackets and manage them from any device.</p>
    <label>Email<input type="email" value={props.email} onChange={(event) => props.onEmail(event.target.value)} /></label>
    <label>Password<input type="password" value={props.password} onChange={(event) => props.onPassword(event.target.value)} /></label>
    {props.message && <div className="authMessage">{props.message}</div>}
    <button className="authSubmit" onClick={props.onAuth}>{props.mode === "login" ? "Sign in" : "Create account"}</button>
    <button className="authSwitch" onClick={props.onMode}>{props.mode === "login" ? "New here? Create an account" : "Already have an account? Sign in"}</button>
  </section></>;
}

function Title({ n, title, text }: { n: string; title: string; text: string }) {
  return <div className="title"><b>{n}</b><div><h2>{title}</h2><p>{text}</p></div></div>;
}
function Method({ icon, title, text, active = false, onClick }: { icon: string; title: string; text: string; active?: boolean; onClick: () => void }) {
  return <button type="button" className={active ? "chosen" : ""} onClick={onClick}><i>{icon}</i><b>{title}</b><small>{text}</small></button>;
}
function Player({ contestant, onClick }: { contestant: Contestant; onClick?: () => void }) {
  return <button className={`player ${!contestant.name ? "emptyPlayer" : ""}`} onClick={onClick}><span>{contestant.seed}</span><i style={{ background: contestant.name ? contestant.accentColor : "#e8ecf2" }}>{contestant.imageUrl ? <img src={contestant.imageUrl} alt="" /> : initials(contestant.name)}</i><b>{contestant.name || `Add seed ${contestant.seed}`}<small>{contestant.details || (contestant.name ? "No details yet" : "Click to add entry")}</small></b><em>•••</em></button>;
}
