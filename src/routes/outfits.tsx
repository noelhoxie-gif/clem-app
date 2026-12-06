import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, useEffect, useRef } from "react";
import { PageShell } from "@/components/vesti/PageShell";
import { geminiFetch } from "@/lib/api/ai";
import { useCloset, closet, type Item, type Category, type DaySlot } from "@/lib/vesti/store";
import { addDays, daysBetween, formatDay } from "@/lib/vesti/itinerary";
import { useProfile, type UserProfile } from "@/lib/vesti/profile";
import { matchOccasion, type OccasionMatch } from "@/lib/vesti/occasion";
import { buildOutfits, explainLook, proposeLooks, stylingRationale, type Outfit, type LookOptions, lookIsCoherent, lookKeys } from "@/lib/vesti/looks";
import { currentLookOptions } from "@/lib/vesti/look-context";
import { lookFeedback } from "@/lib/vesti/look-feedback";
import { NotForMeSheet } from "@/components/vesti/NotForMeSheet";
import { TryOnRow, type TryOnEntry } from "@/components/vesti/TryOnRow";
import { cachedRender, renderLookOnMe, useTryOnConsent, useTryOnPhoto } from "@/lib/vesti/look-tryon";
import { applyPairings, lookTryKey, tryOnGate, TRYON_MAX_PIECES } from "@/lib/vesti/tryon-core";
import { hasAiConsent } from "@/lib/vesti/ai-consent";
import { backfillAttributes } from "@/lib/vesti/attributes-ai";
import { toast } from "sonner";
import { packForTempC } from "@/lib/vesti/weather";
import {
  buildPersonalizedShopQuery,
  dynamicShopItem,
  lookFingerprint,
  lookPieces,
  pairingReasons,
  pickPairings,
  pickQueryAngle,
  rotateSeedFromFingerprint,
  SHOP_CATALOG,
  type ShopItem,
} from "@/lib/vesti/suggestions";
import { searchProducts } from "@/lib/api/wishlist.functions";
import { heartedLooks, outfitSignature, useHeartedLooks } from "@/lib/vesti/hearted-looks";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import {
  ArrowUpRight,
  BookmarkPlus,
  Check,
  FolderPlus,
  Heart,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  X,
} from "lucide-react";

type AiOutfit = Outfit & { rationale?: string };

function buildProfileContext(profile: UserProfile): string {
  const lines: string[] = [];
  if (profile.styleIdentities.length) lines.push(`Style: ${profile.styleIdentities.join(", ")}`);
  if (profile.colors.length) lines.push(`Preferred colors: ${profile.colors.join(", ")}`);
  if (profile.avoidColors) lines.push(`Avoid colors: ${profile.avoidColors}`);
  if (profile.budget.length) lines.push(`Budget sensibility: ${profile.budget.join(", ")}`);
  if (profile.bodyShape) lines.push(`Body shape: ${profile.bodyShape}`);
  if (profile.occasions.length) lines.push(`Typical occasions: ${profile.occasions.join(", ")}`);
  if (profile.brands.length) lines.push(`Loves these brands: ${profile.brands.join(", ")}`);
  if (profile.boldness) lines.push(`Style boldness: ${profile.boldness}/5`);
  if (profile.frustration) lines.push(`Styling frustration: ${profile.frustration}`);
  return lines.length ? `\nAbout this person:\n${lines.map((l) => `- ${l}`).join("\n")}` : "";
}

function dayOfWeekContext(date = new Date()): { dayName: string; isWeekend: boolean; guidance: string } {
  const dayName = date.toLocaleDateString("en-US", { weekday: "long" });
  const isWeekend = date.getDay() === 0 || date.getDay() === 6;
  return {
    dayName,
    isWeekend,
    guidance: isWeekend
      ? "Weekend energy — lean playful, expressive, and fun while staying polished. Favor color, texture, statement accessories, and easier silhouettes when they still fit the occasion."
      : "Weekday energy — lean more polished and formal. Prefer tailored pieces, quieter color stories, and work-ready footwear unless the occasion clearly calls for casual.",
  };
}

async function callGeminiStylist(
  scenario: string,
  location: string,
  timeOfYear: string,
  items: Item[],
  extraContext?: string,
  weather?: WeatherData | null,
  profile?: UserProfile | null,
  favorites?: Item[],
  lookOptions: LookOptions = {},
): Promise<{ answer: string; outfits: AiOutfit[] } | null> {
  // The engine proposes looks that already follow the pairing rules; the model chooses and explains.
  const candidates = proposeLooks(items, { ...lookOptions, count: 14 });
  if (candidates.length === 0) return null;
  const describe = (item?: Item) =>
    item ? `${item.color ? `${item.color} ` : ""}${item.name}${item.brand ? ` (${item.brand})` : ""}` : null;
  const candidateList = candidates.map((o, index) => ({
    index,
    occasion: o.title,
    dressiness: o.formality ?? null,
    top: describe(o.top),
    bottom: describe(o.bottom),
    outer: describe(o.outer),
    shoes: describe(o.shoes),
    accessory: describe(o.accessory),
  }));
  const favoritesContext = favorites && favorites.length > 0
    ? `\nFavorite pieces the user loves (prefer candidates that include these where they fit the occasion naturally):\n${favorites.map((i) => `- ${i.name}${i.brand ? ` by ${i.brand}` : ""} (${i.category}${i.color ? `, ${i.color}` : ""})`).join("\n")}`
    : "";
  const day = dayOfWeekContext();
  const weatherLine = weather
    ? `\nCurrent local weather: ${weather.tempF}°F (${weather.tempC}°C), ${weather.condition}. Factor this in when the occasion is today or near-term in a similar climate.`
    : "";
  const prompt = `You are Clem, an elegant personal wardrobe stylist with a quiet luxury aesthetic.

The user is styling for: "${scenario}"
Target location: "${location}"
Time of year or date: "${timeOfYear}"
Today is ${day.dayName} (${day.isWeekend ? "weekend" : "weekday"}). ${day.guidance}
Infer the expected climate and season for that location at that time.${weatherLine}${profile ? buildProfileContext(profile) : ""}${favoritesContext}${extraContext ? `\nAdditional context from user: "${extraContext}"` : ""}

Below are looks already assembled from the user's own closet. Each one follows the styling rules (no sporty with dressy, one layer at a time, matching formality). "dressiness" runs from 1 (loungewear) to 5 (formal).
${JSON.stringify(candidateList)}

Choose up to 3 of these looks that best suit the occasion, the climate and the person. Prefer variety between the three. Do not invent pieces or change a look.

Return ONLY valid JSON:
{
  "answer": "Clem's warm 1-2 sentence response about what you found in their closet for this occasion",
  "picks": [
    {
      "index": <the number of a look above>,
      "title": "Evocative look name (2-4 words)",
      "vibe": "One-line aesthetic description",
      "rationale": "1-2 sentences on why these pieces work together for this occasion and climate"
    }
  ]
}`;
  try {
    const res = await geminiFetch("gemini-3.1-flash-lite", {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.7, maxOutputTokens: 2048, responseMimeType: "application/json" },
    });
    if (!res.ok) return null;
    const json = await res.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const raw = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    const parsed = JSON.parse(raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim()) as {
      answer?: string;
      picks?: Array<{ index?: number; title?: string; vibe?: string; rationale?: string }>;
    };
    const used = new Set<number>();
    const outfits: AiOutfit[] = [];
    for (const pick of parsed.picks ?? []) {
      const base = typeof pick.index === "number" ? candidates[pick.index] : undefined;
      // Only looks the engine proposed are shown, so an invented or repeated index is dropped.
      if (!base || used.has(pick.index!) || !lookIsCoherent(base)) continue;
      used.add(pick.index!);
      outfits.push({
        ...base,
        title: pick.title?.trim() || base.title,
        vibe: pick.vibe?.trim() || base.vibe,
        rationale: pick.rationale,
      });
      if (outfits.length === 3) break;
    }
    return { answer: parsed.answer ?? "", outfits };
  } catch {
    return null;
  }
}

const EXAMPLE_PROMPTS = [
  "Lisbon in July",
  "October wedding",
  "Fall capsule",
  "Weekend in Paris",
];

interface WeatherData {
  tempC: number;
  tempF: number;
  condition: string;
}

const WMO: Record<number, string> = {
  0: "clear skies", 1: "mostly clear", 2: "partly cloudy", 3: "overcast",
  45: "foggy", 48: "foggy",
  51: "light drizzle", 53: "drizzle", 55: "heavy drizzle",
  61: "light rain", 63: "rain", 65: "heavy rain",
  71: "light snow", 73: "snow", 75: "heavy snow",
  80: "rain showers", 81: "rain showers", 82: "heavy showers",
  95: "thunderstorms",
};

async function fetchWeather(): Promise<WeatherData | null> {
  try {
    const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 6000 }),
    );
    const { latitude: lat, longitude: lon } = pos.coords;
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&temperature_unit=celsius`,
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number };
    };
    const tempC = json.current?.temperature_2m;
    const code = json.current?.weather_code ?? 0;
    if (tempC === undefined) return null;
    return {
      tempC: Math.round(tempC),
      tempF: Math.round(tempC * 9 / 5 + 32),
      condition: WMO[code] ?? "variable conditions",
    };
  } catch {
    return null;
  }
}

type Slot = "outer" | "top" | "bottom" | "shoes" | "accessory";
const SLOT_TO_CATEGORY: Record<Slot, Category> = {
  outer: "Outerwear",
  top: "Tops",
  bottom: "Bottoms",
  shoes: "Shoes",
  accessory: "Accessories",
};

export const Route = createFileRoute("/outfits")({
  head: () => ({
    meta: [
      { title: "Looks — Clem" },
      {
        name: "description",
        content:
          "A sandbox for styling outfits from your closet — mix, remix, and save looks for trips, events, and ideas.",
      },
    ],
  }),
  component: OutfitsPage,
});

/** The look's pieces by slot, as the try-on rules read them. */
function slotsOf(o: Outfit) {
  return { outer: o.outer, top: o.top, bottom: o.bottom, shoes: o.shoes, accessory: o.accessory };
}

/** A suggested pairing described the way a closet piece is, for the try-on render. */
function shopPieceAsItem(s: ShopItem): Item {
  return {
    id: s.id,
    name: s.name,
    brand: s.brand,
    color: s.palette[0],
    category: s.category,
    season: s.season,
    image: s.image,
    createdAt: 0,
  } as Item;
}

function ClothingLookGrid({
  o,
  onSlotClick,
}: {
  o: Outfit;
  onSlotClick?: (slot: Slot) => void;
}) {
  const pieces = [
    ["outer", o.outer],
    ["top", o.top],
    ["bottom", o.bottom],
    ["shoes", o.shoes],
    ["accessory", o.accessory],
  ].filter((entry): entry is [Slot, Item] => Boolean(entry[1]));

  return (
    <div className="grid w-full grid-cols-1 gap-px rounded-2xl bg-border/40 overflow-hidden border border-border/30">
      {pieces.map(([slot, item]) => (
        <button
          key={`${slot}-${item.id}`}
          type="button"
          onClick={() => onSlotClick?.(slot)}
          className="h-40 min-h-0 bg-white p-3 overflow-hidden transition hover:bg-card active:scale-[0.99]"
          aria-label={`Swap ${item.name}`}
        >
          <img
            src={item.image}
            alt={item.name}
            loading="lazy"
            className="h-full w-full object-contain mix-blend-multiply"
          />
        </button>
      ))}
    </div>
  );
}

type ChatStep = 0 | 1 | 2 | 3;

function OutfitsPage() {
  const { items: allItems, folders } = useCloset();
  const { profile } = useProfile();
  const { looks: likedLooks } = useHeartedLooks();
  const items = useMemo(() => allItems.filter((i) => (i.status ?? "active") === "active"), [allItems]);
  const [seed, setSeed] = useState(0);
  // Taste and behaviour signals are read when looks are (re)built, not on every heart tap,
  // so hearting a look never reshuffles the ones on screen.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lookOptions = useMemo(() => currentLookOptions(items), [items, profile, seed]);

  // Once the user has agreed to AI features, describe any pieces that only have a word-rule guess.
  useEffect(() => {
    if (hasAiConsent()) void backfillAttributes(items);
  }, [items]);
  const [carouselApi, setCarouselApi] = useState<CarouselApi>();
  const [activeSlide, setActiveSlide] = useState(0);
  const [slideCount, setSlideCount] = useState(0);
  const [savePick, setSavePick] = useState<{ pieces: Item[]; title: string } | null>(null);
  // A trip with dates asks which day and part of the day the look is for.
  const [saveTrip, setSaveTrip] = useState<string | null>(null);
  const [saveDate, setSaveDate] = useState<string | null>(null);
  const [saveSlot, setSaveSlot] = useState<DaySlot>("day");
  const saveTripObj = saveTrip ? folders.find((f) => f.id === saveTrip) ?? null : null;
  const saveDays = useMemo(() => {
    if (!saveTripObj?.startDate || !saveTripObj.endDate) return [];
    const count = Math.min(Math.max(daysBetween(saveTripObj.startDate, saveTripObj.endDate) + 1, 0), 60);
    return Array.from({ length: count }, (_, i) => addDays(saveTripObj.startDate!, i));
  }, [saveTripObj]);
  // The look whose "Not for me" reasons are being asked for.
  const [rejecting, setRejecting] = useState<Outfit | null>(null);
  // "See it on me" renders, keyed by the look's fingerprint.
  const [tryOns, setTryOns] = useState<Record<string, TryOnEntry>>({});
  // Suggested pairings the user added to a look, to be drawn on them with the rest of it.
  const [extrasByLook, setExtrasByLook] = useState<Record<string, ShopItem[]>>({});
  const tryOnPhoto = useTryOnPhoto();
  const tryOnConsented = useTryOnConsent();
  const tryOnState = tryOnGate({ hasPhoto: !!tryOnPhoto, consented: tryOnConsented });

  const toggleExtra = (fp: string, item: ShopItem) =>
    setExtrasByLook((prev) => {
      const current = prev[fp] ?? [];
      const has = current.some((x) => x.id === item.id);
      return { ...prev, [fp]: has ? current.filter((x) => x.id !== item.id) : [...current, item] };
    });

  const runTryOn = async (fp: string, look: Outfit, extras: ShopItem[]) => {
    if (!tryOnPhoto) return;
    const key = lookTryKey(fp, extras.map((e) => e.id));
    // A suggestion for a filled slot takes that piece's place; an accessory is simply added.
    const all = applyPairings(slotsOf(look), extras.map(shopPieceAsItem)).pieces;
    if (all.length > TRYON_MAX_PIECES) {
      setTryOns((s) => ({ ...s, [key]: { status: "error", view: "pieces", error: `A try-on takes up to ${TRYON_MAX_PIECES} pieces. Remove one to add this.` } }));
      return;
    }
    const hit = cachedRender(all.map((p) => p.id), tryOnPhoto);
    if (hit) {
      setTryOns((s) => ({ ...s, [key]: { status: "ready", view: "me", url: hit } }));
      return;
    }
    setTryOns((s) => ({ ...s, [key]: { status: "loading", view: "pieces" } }));
    try {
      const url = await renderLookOnMe(all, tryOnPhoto);
      setTryOns((s) => ({ ...s, [key]: { status: "ready", view: "me", url } }));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't draw this look. Try again.";
      setTryOns((s) => ({ ...s, [key]: { status: "error", view: "pieces", error: message } }));
    }
  };
  const [savedToFolderId, setSavedToFolderId] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState("");
  const [overrides, setOverrides] = useState<Record<number, Partial<Record<Slot, Item>>>>({});
  const [picker, setPicker] = useState<{ lookIndex: number; slot: Slot } | null>(null);
  const [lookPairingsCache, setLookPairingsCache] = useState<Record<string, ShopItem[]>>({});
  const [pairingsLoadingKey, setPairingsLoadingKey] = useState<string | null>(null);
  const pairingsAttemptedRef = useRef(new Set<string>());
  const [aiLoading, setAiLoading] = useState(false);
  const [aiOutfits, setAiOutfits] = useState<AiOutfit[]>([]);
  const [chatHistory, setChatHistory] = useState<Array<{ role: "user" | "clem"; text: string }>>([]);
  const [refineDraft, setRefineDraft] = useState("");

  // Conversational styling state
  const [chatStep, setChatStep] = useState<ChatStep>(0);
  const [draft, setDraft] = useState("");
  const [scenarioAns, setScenarioAns] = useState("");
  const [locationAns, setLocationAns] = useState("");
  const [timeOfYearAns, setTimeOfYearAns] = useState("");
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const pairingDayKey = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const pairingPrefs = useMemo(
    () => ({
      shopFor: profile.shopFor,
      colors: profile.colors,
      brands: profile.brands,
      styles: profile.styleIdentities,
      avoidColors: profile.avoidColors,
    }),
    [profile],
  );

  // Fetch weather on mount (quietly no-ops if geolocation is denied)
  useEffect(() => {
    fetchWeather().then((w) => { if (w) setWeather(w); }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!carouselApi) return;
    const update = () => {
      setActiveSlide(carouselApi.selectedScrollSnap());
      setSlideCount(carouselApi.scrollSnapList().length);
    };
    update();
    carouselApi.on("select", update);
    carouselApi.on("reInit", update);
    return () => {
      carouselApi.off("select", update);
      carouselApi.off("reInit", update);
    };
  }, [carouselApi]);

  useEffect(() => {
    carouselApi?.scrollTo(0);
  }, [carouselApi, seed, aiOutfits]);

  const submitted = chatStep === 3 ? scenarioAns : "";

  const resetChat = () => {
    setChatStep(0);
    setDraft("");
    setScenarioAns("");
    setLocationAns("");
    setTimeOfYearAns("");
    setAiLoading(false);
    setAiOutfits([]);
    setChatHistory([]);
    setRefineDraft("");
    setOverrides({});
  };
  const answerQ1 = (val: string) => {
    const v = val.trim();
    if (!v) return;
    setScenarioAns(v);
    setDraft("");
    setChatStep(1);
  };
  const answerQ2 = (val: string) => {
    const v = val.trim();
    if (!v) return;
    setLocationAns(v);
    setDraft("");
    setChatStep(2);
  };
  const answerQ3 = (val: string) => {
    const v = val.trim();
    if (!v) return;
    setTimeOfYearAns(v);
    setDraft("");
    setChatStep(3);
    setAiLoading(true);
    setAiOutfits([]);
    setOverrides({});
    callGeminiStylist(scenarioAns, locationAns, v, items, undefined, weather, profile, items.filter((i) => i.favorite), lookOptions)
      .then((result) => {
        if (result) {
          setChatHistory([{ role: "clem", text: result.answer }]);
          setAiOutfits(result.outfits);
        }
        setAiLoading(false);
      })
      .catch(() => setAiLoading(false));
  };

  const refine = (text: string) => {
    const t = text.trim();
    if (!t || aiLoading) return;
    setRefineDraft("");
    setChatHistory((prev) => [...prev, { role: "user", text: t }]);
    setAiLoading(true);
    setOverrides({});
    const extraContext = chatHistory
      .map((m) => `${m.role === "user" ? "User" : "Clem"}: ${m.text}`)
      .concat(`User: ${t}`)
      .join("\n");
    callGeminiStylist(scenarioAns, locationAns, timeOfYearAns, items, extraContext, weather, profile, items.filter((i) => i.favorite), lookOptions)
      .then((result) => {
        if (result) {
          setChatHistory((prev) => [...prev, { role: "clem", text: result.answer }]);
          setAiOutfits(result.outfits);
        }
        setAiLoading(false);
      })
      .catch(() => setAiLoading(false));
  };

  const weatherPack = useMemo(
    () => (weather ? packForTempC(weather.tempC) : undefined),
    [weather],
  );
  // Looks already shown by earlier reshuffles, so the next one is genuinely new.
  const shownLooksRef = useRef<Set<string>>(new Set());
  const avoidRef = useRef<{ seed: number; keys: Set<string> }>({ seed: -1, keys: new Set() });
  const baseOutfits = useMemo(
    () => buildOutfits(items, seed, weatherPack, avoidRef.current.seed === seed ? avoidRef.current.keys : undefined, lookOptions),
    [items, seed, weatherPack, lookOptions],
  );
  const sourceOutfits = aiOutfits.length > 0 ? aiOutfits : baseOutfits;
  const outfits = useMemo(
    () =>
      sourceOutfits.map((o, i) => {
        const ov = overrides[i];
        if (!ov) return o;
        return { ...o, ...ov };
      }),
    [sourceOutfits, overrides],
  );
  const activeLook = outfits[activeSlide];
  const activeLookFp = activeLook ? lookFingerprint(activeLook) : "";
  const activePairingsKey =
    activeLookFp && activeLookFp !== "empty" ? `${activeLookFp}:${pairingDayKey}` : "";
  const activeLookRef = useRef(activeLook);
  activeLookRef.current = activeLook;

  // Look-scoped live search: fetch when the active carousel look (fingerprint) changes.
  // Cache by fingerprint + day so remixing the same pieces does not spam the API.
  useEffect(() => {
    if (!activePairingsKey || activeLookFp === "empty") return;
    if (pairingsAttemptedRef.current.has(activePairingsKey)) return;

    let alive = true;
    const handle = window.setTimeout(() => {
      const look = activeLookRef.current;
      if (!look || !alive) return;

      const query = buildPersonalizedShopQuery(look, profile, {
        occasion: scenarioAns || undefined,
        angle: pickQueryAngle(activeLookFp, pairingDayKey),
        pack: weatherPack,
        taste: lookOptions.taste,
      });
      if (!query) return;

      pairingsAttemptedRef.current.add(activePairingsKey);
      setPairingsLoadingKey(activePairingsKey);
      searchProducts({ data: { query, temperature: 0.45, imageLimit: 8 } })
        .then((products) => {
          if (!alive) return;
          const mapped = products
            .map((product, index) => dynamicShopItem(product, index))
            .filter((item): item is ShopItem => item !== null)
            .slice(0, 8);
          setLookPairingsCache((prev) => ({ ...prev, [activePairingsKey]: mapped }));
        })
        .catch(() => {
          // Empty pool → SHOP_CATALOG fallback via pickPairings
          if (alive) {
            setLookPairingsCache((prev) => ({ ...prev, [activePairingsKey]: [] }));
          }
        })
        .finally(() => {
          if (!alive) {
            // Superseded mid-flight — allow a retry for this key
            pairingsAttemptedRef.current.delete(activePairingsKey);
            return;
          }
          setPairingsLoadingKey((key) => (key === activePairingsKey ? null : key));
        });
    }, 280);

    return () => {
      alive = false;
      clearTimeout(handle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLookFp, activePairingsKey, pairingDayKey, profile, scenarioAns]);

  const chatStyled = aiOutfits.length > 0;
  const dayContext = useMemo(() => dayOfWeekContext(), []);
  const occasion: OccasionMatch | null = useMemo(
    () =>
      submitted.trim() && !chatStyled
        ? matchOccasion(submitted, items, { location: locationAns, timeOfYear: timeOfYearAns })
        : null,
    [submitted, items, chatStyled, locationAns, timeOfYearAns],
  );

  const swapSlot = (lookIndex: number, slot: Slot, item: Item) => {
    setOverrides((prev) => ({
      ...prev,
      [lookIndex]: { ...prev[lookIndex], [slot]: item },
    }));
    setPicker(null);
  };

  const reshuffle = () => {
    setOverrides({});
    if (chatStyled) {
      // Keep chat context; rotate algorithmic fallback only when not chat-styled.
      // For chat looks, reshuffle asks Clem again with the same brief.
      setAiLoading(true);
      callGeminiStylist(
        scenarioAns,
        locationAns,
        timeOfYearAns,
        items,
        `Reshuffle — give me a fresh set of outfits with different pieces if possible. Do not repeat these looks: ${
          outfits
            .map((o) => [o.outer, o.top, o.bottom, o.shoes, o.accessory].filter(Boolean).map((p) => p!.name).join(" + "))
            .join("; ")
        }.`,
        weather,
        profile,
        items.filter((i) => i.favorite),
        lookOptions,
      )
        .then((result) => {
          if (result?.outfits.length) {
            setAiOutfits(result.outfits);
            setChatHistory((prev) => [...prev, { role: "clem", text: result.answer || "Here are a few fresh options." }]);
          }
          setAiLoading(false);
        })
        .catch(() => setAiLoading(false));
      return;
    }
    // Remember what is on screen, then ask for looks that haven't been shown yet.
    const shown = shownLooksRef.current;
    for (const o of baseOutfits) for (const key of lookKeys(o)) shown.add(key);
    const nextSeed = seed + 1;
    let avoid = new Set(shown);
    const candidates = buildOutfits(items, nextSeed, weatherPack, avoid, currentLookOptions(items));
    if (!candidates.some((o) => !avoid.has(lookKeys(o)[0]))) {
      // Every combination has been shown. Start over, but still move off the current looks.
      toast("That's every look your closet can make right now. Add more pieces for more variety.");
      shown.clear();
      avoid = new Set(baseOutfits.flatMap(lookKeys));
      for (const key of avoid) shown.add(key);
    }
    avoidRef.current = { seed: nextSeed, keys: avoid };
    setSeed(nextSeed);
  };

  const saveLookToFolder = (folderId: string) => {
    if (!savePick) return;
    const folder = folders.find((f) => f.id === folderId);
    // A trip with dates: choose the day first.
    if (folder?.startDate && folder.endDate) {
      setSaveTrip(folderId);
      setSaveDate(null);
      return;
    }
    closet.addItemsToFolder(folderId, savePick.pieces.map((p) => p.id));
    setSavedToFolderId(folderId);
    setTimeout(() => {
      setSavePick(null);
      setSavedToFolderId(null);
    }, 900);
  };

  const closeSave = () => {
    setSavePick(null);
    setSavedToFolderId(null);
    setSaveTrip(null);
    setSaveDate(null);
  };

  const saveLookToDay = () => {
    if (!savePick || !saveTrip || !saveDate) return;
    closet.addLookToDay(saveTrip, saveDate, saveSlot, savePick.pieces.map((p) => p.id));
    const name = saveTripObj?.name ?? "your trip";
    toast(`Added to ${name}: ${formatDay(saveDate)}, ${saveSlot === "night" ? "evening" : "daytime"}`);
    setSavedToFolderId(saveTrip);
    setTimeout(closeSave, 900);
  };

  const saveLookToTripOnly = () => {
    if (!savePick || !saveTrip) return;
    closet.addItemsToFolder(saveTrip, savePick.pieces.map((p) => p.id));
    setSavedToFolderId(saveTrip);
    setTimeout(closeSave, 900);
  };

  const createAndSave = () => {
    const name = newFolderName.trim();
    if (!name || !savePick) return;
    const folder = closet.createFolder(name);
    closet.addItemsToFolder(folder.id, savePick.pieces.map((p) => p.id));
    setNewFolderName("");
    setSavedToFolderId(folder.id);
    setTimeout(() => {
      setSavePick(null);
      setSavedToFolderId(null);
    }, 900);
  };

  const pickerOptions = useMemo(() => {
    if (!picker) return [];
    return items.filter((i) => i.category === SLOT_TO_CATEGORY[picker.slot]);
  }, [picker, items]);

  return (
    <PageShell title="Looks">
      <section className="px-6 pt-6">
        <div className="flex justify-between items-end mb-2">
          <div>
            <p className="text-[10px] uppercase tracking-[0.22em] text-mint mb-1">Sandbox</p>
            <h1 className="font-serif text-3xl leading-none tracking-[0.06em] uppercase">
              Play with looks
            </h1>
          </div>
          <button
            type="button"
            onClick={reshuffle}
            className="text-xs border border-border px-3 py-1.5 rounded-full bg-card flex items-center gap-1.5 active:scale-95 transition"
          >
            <RefreshCw className="size-3" strokeWidth={1.75} /> Reshuffle
          </button>
        </div>
        <p className="text-xs text-muted-foreground mb-4 max-w-[32ch]">
          Mix, remix, and save outfits for what&rsquo;s next — a trip, an event, an idea. Tap any
          piece to swap it.
        </p>

        {/* Conversational styling — iMessage-style thread with Clem */}
        <div className="mb-4 rounded-2xl border border-border bg-card p-4">
          <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
            <span>{dayContext.dayName} · {dayContext.isWeekend ? "weekend" : "weekday"}</span>
            {weather && <span>{weather.tempF}°F · {weather.condition}</span>}
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex justify-start">
              <div className="max-w-[78%] rounded-2xl rounded-bl-md bg-mint-soft/50 text-foreground px-3.5 py-2 text-sm leading-snug">
                What are you styling for?
              </div>
            </div>

            {chatStep >= 1 && (
              <div className="flex justify-end">
                <div className="max-w-[78%] rounded-2xl rounded-br-md bg-mauve text-cream px-3.5 py-2 text-sm leading-snug">
                  {scenarioAns}
                </div>
              </div>
            )}

            {chatStep >= 1 && (
              <div className="flex justify-start">
                <div className="max-w-[78%] rounded-2xl rounded-bl-md bg-mint-soft/50 text-foreground px-3.5 py-2 text-sm leading-snug">
                  Where will you be wearing it?
                </div>
              </div>
            )}

            {chatStep >= 2 && (
              <div className="flex justify-end">
                <div className="max-w-[78%] rounded-2xl rounded-br-md bg-mauve text-cream px-3.5 py-2 text-sm leading-snug">
                  {locationAns}
                </div>
              </div>
            )}

            {chatStep >= 2 && (
              <div className="flex justify-start">
                <div className="max-w-[78%] rounded-2xl rounded-bl-md bg-mint-soft/50 text-foreground px-3.5 py-2 text-sm leading-snug">
                  What time of year or date is this for?
                </div>
              </div>
            )}

            {chatStep >= 3 && (
              <div className="flex justify-end">
                <div className="max-w-[78%] rounded-2xl rounded-br-md bg-mauve text-cream px-3.5 py-2 text-sm leading-snug">
                  {timeOfYearAns}
                </div>
              </div>
            )}

            {chatStep >= 3 && chatHistory.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-sm leading-snug ${msg.role === "user" ? "rounded-br-md bg-mauve text-cream" : "rounded-bl-md bg-mint-soft/50 text-foreground"}`}>
                  {msg.text}
                </div>
              </div>
            ))}

            {chatStep >= 3 && aiLoading && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-md bg-mint-soft/50 px-4 py-3 flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-foreground/40 animate-bounce" style={{ animationDelay: "0ms" }} />
                  <span className="size-1.5 rounded-full bg-foreground/40 animate-bounce" style={{ animationDelay: "150ms" }} />
                  <span className="size-1.5 rounded-full bg-foreground/40 animate-bounce" style={{ animationDelay: "300ms" }} />
                </div>
              </div>
            )}
          </div>

          <div className="mt-3 pt-3 border-t border-border/60">
            {chatStep === 0 && (
              <>
                <form onSubmit={(e) => { e.preventDefault(); answerQ1(draft); }} className="relative">
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="iMessage Clem…"
                    className="w-full bg-background border border-border rounded-full pl-4 pr-3 py-2.5 text-sm placeholder:text-muted-foreground/70 focus:outline-none focus:border-foreground/30"
                  />
                </form>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {EXAMPLE_PROMPTS.map((p) => (
                    <button key={p} type="button" onClick={() => answerQ1(p)}
                      className="text-[10px] uppercase tracking-[0.18em] px-2.5 py-1 rounded-full border border-border text-muted-foreground hover:text-foreground hover:border-foreground/30 transition">
                      {p}
                    </button>
                  ))}
                </div>
              </>
            )}

            {chatStep === 1 && (
              <>
                <form onSubmit={(e) => { e.preventDefault(); if (draft.trim()) answerQ2(draft.trim()); }} className="relative mb-2">
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="City or destination…"
                    className="w-full bg-background border border-border rounded-full pl-4 pr-3 py-2.5 text-sm placeholder:text-muted-foreground/70 focus:outline-none focus:border-foreground/30"
                  />
                </form>
              </>
            )}

            {chatStep === 2 && (
              <>
                <form onSubmit={(e) => { e.preventDefault(); if (draft.trim()) answerQ3(draft.trim()); }} className="relative mb-2">
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Month, season, or exact date…"
                    className="w-full bg-background border border-border rounded-full pl-4 pr-3 py-2.5 text-sm placeholder:text-muted-foreground/70 focus:outline-none focus:border-foreground/30"
                  />
                </form>
                <div className="flex flex-wrap gap-1.5">
                  {["Spring", "Summer", "Fall", "Winter"].map((season) => (
                    <button key={season} type="button" onClick={() => answerQ3(season)}
                      className="text-[11px] tracking-[0.04em] px-3 py-1.5 rounded-full border border-mauve/40 text-foreground bg-mauve/5 hover:bg-mauve/15 transition">
                      {season}
                    </button>
                  ))}
                </div>
              </>
            )}

            {chatStep === 3 && (
              <>
                <form onSubmit={(e) => { e.preventDefault(); refine(refineDraft); }} className="flex gap-2 mb-2">
                  <input
                    type="text"
                    value={refineDraft}
                    onChange={(e) => setRefineDraft(e.target.value)}
                    disabled={aiLoading}
                    placeholder="Add more context…"
                    className="flex-1 bg-background border border-border rounded-full pl-4 pr-3 py-2 text-sm placeholder:text-muted-foreground/70 focus:outline-none focus:border-foreground/30 disabled:opacity-50"
                  />
                  <button type="submit" disabled={!refineDraft.trim() || aiLoading}
                    className="rounded-full bg-foreground text-background px-4 text-xs font-medium active:scale-95 transition disabled:opacity-30">
                    Send
                  </button>
                </form>
                <button type="button" onClick={resetChat}
                  className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 transition">
                  <X className="size-3" strokeWidth={1.5} /> Start over
                </button>
              </>
            )}
          </div>
        </div>




        {occasion && chatHistory.length === 0 && !aiLoading && (
          <div className="mb-8 animate-rise border border-mint-soft/60 bg-mint-soft/20 rounded-2xl p-5">
            <p className="text-[10px] uppercase tracking-[0.22em] text-mint mb-2">
              {occasion.intent}
            </p>
            <p className="font-serif text-lg leading-snug mb-4 tracking-[0.02em]">
              {occasion.answer}
            </p>
            {occasion.results.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {occasion.results.map((it) => (
                  <div key={it.id}>
                    <div className="aspect-[4/5] bg-card overflow-hidden rounded-sm">
                      <img
                        src={it.image}
                        alt={it.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <p className="text-[10px] mt-1 truncate text-foreground/80">{it.name}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {outfits.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground">
            <Sparkles className="size-7 mx-auto mb-3 opacity-50" strokeWidth={1.5} />
            <p className="font-serif text-xl mb-1 tracking-[0.04em] uppercase">
              Add some pieces first
            </p>
            <p className="text-xs">Looks appear once your closet has a few items.</p>
          </div>
        ) : (
          <div className="pb-10">
            {outfits.length < 5 && (
              <p className="px-8 pb-4 text-xs text-muted-foreground">
                Add a few more pieces, with colours, to see more looks.
              </p>
            )}
            <Carousel
              setApi={setCarouselApi}
              opts={{ align: "start", loop: false }}
              className="touch-pan-y"
            >
              <CarouselContent>
            {outfits.slice(0, 3).map((o, i) => {
              const pieces = [o.outer, o.top, o.bottom, o.shoes, o.accessory].filter(
                Boolean,
              ) as Item[];
              const remixed = Boolean(overrides[i]);
              const liked = likedLooks.some(
                (look) => look.signature === outfitSignature(o),
              );
              // Chat looks carry Clem's own note; the rest are explained from how they were built.
              const aiRationale = "rationale" in o ? (o as AiOutfit).rationale : undefined;
              const rationale = aiRationale || explainLook(o, { pack: weatherPack, signals: lookOptions.signals, prefs: lookOptions.prefs });
              return (
                <CarouselItem
                  key={`${chatStyled ? "chat" : "seed"}-${o.title}-${seed}-${i}`}
                  aria-label={`Look ${i + 1} of ${Math.min(3, outfits.length)}`}
                >
                <article className="animate-rise px-0.5">
                  {(() => {
                    const fp = lookFingerprint(o);
                    const entry = tryOns[lookTryKey(fp, (extrasByLook[fp] ?? []).map((e) => e.id))];
                    return entry?.view === "me" && entry.url ? (
                      <img
                        src={entry.url}
                        alt={`${o.title}, drawn on you`}
                        className="w-full rounded-sm bg-cream"
                      />
                    ) : (
                      <ClothingLookGrid
                        o={o}
                        onSlotClick={(slot) => setPicker({ lookIndex: i, slot })}
                      />
                    );
                  })()}
                  {pieces.length > 0 && (() => {
                    const fpX = lookFingerprint(o);
                    const extrasX = extrasByLook[fpX] ?? [];
                    const tk = lookTryKey(fpX, extrasX.map((e) => e.id));
                    return (
                      <>
                        {extrasX.length > 0 && (
                          <div className="mt-3 text-[10px] italic text-ink/60 space-y-0.5">
                            {applyPairings(slotsOf(o), extrasX.map(shopPieceAsItem)).changes.map((c) => (
                              <p key={c.item.id}>
                                {(() => {
                                  const replaces = [c.replaced?.name, c.dropped?.name].filter(Boolean);
                                  return replaces.length
                                    ? `${c.item.name} in place of ${replaces.join(" and ")}`
                                    : `Added ${c.item.name}`;
                                })()}
                              </p>
                            ))}
                          </div>
                        )}
                        <TryOnRow
                          gate={tryOnState}
                          entry={tryOns[tk]}
                          onRender={() => void runTryOn(fpX, o, extrasX)}
                          onView={(view) =>
                            setTryOns((s) => ({ ...s, [tk]: { ...s[tk], view } }))
                          }
                        />
                      </>
                    );
                  })()}

                  <div className="mt-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[9px] uppercase tracking-[0.22em] text-mint">
                        Look {String(i + 1).padStart(2, "0")}
                        {chatStyled ? " · styled for you" : ""}
                        {remixed ? " · remixed" : ""}
                      </p>
                      <p className="font-serif text-base leading-tight tracking-[0.04em] uppercase truncate">{o.title}</p>
                    </div>
                    {pieces.length > 0 && (
                      <div className="flex gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => heartedLooks.toggle(o)}
                          className={`size-9 grid place-items-center border transition active:scale-90 ${
                            liked
                              ? "border-mauve bg-mauve text-cream"
                              : "border-ink/25 text-ink/70 hover:border-mauve hover:text-mauve"
                          }`}
                          aria-label={liked ? "Remove outfit from favorites" : "Heart this outfit"}
                          aria-pressed={liked}
                        >
                          <Heart className={`size-4 ${liked ? "fill-current" : ""}`} strokeWidth={1.5} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejecting(o)}
                          className="size-9 grid place-items-center border border-ink/25 text-ink/70 hover:border-ink hover:text-ink transition active:scale-90"
                          aria-label="Not for me. Show different looks"
                          title="Not for me"
                        >
                          <X className="size-4" strokeWidth={1.5} />
                        </button>
                        <button type="button" onClick={() => {
                          setSaveTrip(null);
                          setSavePick({ pieces, title: o.title });
                        }}
                          className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.18em] border border-ink/25 text-ink/70 px-3 py-2 hover:bg-ink hover:text-cream transition active:scale-95">
                          <BookmarkPlus className="size-3" strokeWidth={1.5} /> Save
                        </button>
                        <button type="button" onClick={() => setPicker({ lookIndex: i, slot: "top" })}
                          className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.18em] border border-ink/25 text-ink/70 px-3 py-2 hover:bg-ink hover:text-cream transition active:scale-95">
                          <Shuffle className="size-3" strokeWidth={1.5} /> Remix
                        </button>
                      </div>
                    )}
                  </div>

                  {rationale && (
                    <div className="mt-2 border-l-2 border-mint/60 pl-3">
                      <p className="text-[9px] uppercase tracking-[0.22em] text-mint">Why it works</p>
                      <p className="mt-0.5 text-[11px] font-serif italic text-ink/70 leading-snug">{rationale}</p>
                    </div>
                  )}

                  {/* Suggested pairings from retailers — ranked for THIS look */}
                  {(() => {
                    const fp = lookFingerprint(o);
                    const cacheKey = fp !== "empty" ? `${fp}:${pairingDayKey}` : "";
                    const livePool = cacheKey ? lookPairingsCache[cacheKey] : undefined;
                    const catalog =
                      livePool && livePool.length > 0 ? livePool : SHOP_CATALOG;
                    // Judged by the same ratings and feedback as the looks themselves.
                    const fit = { pack: weatherPack, prefs: lookOptions.prefs, taste: lookOptions.taste };
                    const rotate = fp !== "empty" ? rotateSeedFromFingerprint(fp) : undefined;
                    let suggestions = pickPairings(o, 2, catalog, pairingPrefs, rotate, fit);
                    // Live results that break the rules are dropped, so top up from the built-in list.
                    if (suggestions.length < 2 && catalog !== SHOP_CATALOG) {
                      const have = new Set(suggestions.map((x) => x.id));
                      suggestions = [
                        ...suggestions,
                        ...pickPairings(o, 2, SHOP_CATALOG, pairingPrefs, rotate, fit).filter((x) => !have.has(x.id)),
                      ].slice(0, 2);
                    }
                    if (suggestions.length === 0) return null;
                    const loadingThis =
                      Boolean(cacheKey) && pairingsLoadingKey === cacheKey;
                    return (
                      <div className="mt-5 pt-4 border-t border-border/60">
                        <div className="flex items-baseline justify-between mb-3">
                          <p className="text-[10px] uppercase tracking-[0.28em] text-sage">
                            Pairs well
                          </p>
                          <p className="text-[9px] uppercase tracking-[0.2em] text-muted-foreground italic">
                            {loadingThis
                              ? "Personalizing…"
                              : lookPieces(o).length > 0
                                ? "For your look"
                                : "Hand-picked"}
                          </p>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          {suggestions.map((s) => (
                            <div key={s.id}>
                              <a
                                href={s.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="group block"
                              >
                                <div className="relative aspect-[4/5] bg-card overflow-hidden mb-2 rounded-sm">
                                  <img
                                    src={s.image}
                                    alt={s.name}
                                    loading="lazy"
                                    width={1024}
                                    height={1024}
                                    className="w-full h-full object-cover transition duration-700 group-hover:scale-[1.03]"
                                  />
                                  <span className="absolute top-2 left-2 text-[8px] uppercase tracking-[0.22em] bg-background/85 backdrop-blur px-1.5 py-0.5 text-foreground/80">
                                    {s.retailer}
                                  </span>
                                </div>
                                <p className="text-[10px] uppercase tracking-[0.14em] text-foreground leading-tight">
                                  {s.brand}
                                </p>
                                <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug line-clamp-2">
                                  {s.name}
                                </p>
                                <p className="flex items-center gap-1 text-[10px] mt-1 text-foreground/80 tracking-wide">
                                  {s.price}
                                  <ArrowUpRight className="size-3 opacity-60" strokeWidth={1.5} />
                                </p>
                              </a>
                              {(() => {
                                const reasons = pairingReasons(o, s, fit).slice(0, 2);
                                return reasons.length > 0 ? (
                                  <p className="mt-1 text-[10px] font-serif italic text-ink/60 leading-snug">
                                    {reasons.join(" · ")}
                                  </p>
                                ) : null;
                              })()}
                              {(() => {
                                const extrasHere = extrasByLook[fp] ?? [];
                                const added = extrasHere.some((x) => x.id === s.id);
                                const full =
                                  !added &&
                                  applyPairings(slotsOf(o), [...extrasHere, s].map(shopPieceAsItem)).pieces.length >
                                    TRYON_MAX_PIECES;
                                return (
                                  <button
                                    type="button"
                                    aria-pressed={added}
                                    disabled={full}
                                    onClick={() => toggleExtra(fp, s)}
                                    className={`mt-1.5 w-full text-[10px] uppercase tracking-[0.2em] border py-1.5 transition disabled:opacity-40 ${
                                      added ? "border-mauve bg-mauve text-cream" : "border-ink/25 text-ink/80 hover:bg-ink hover:text-cream"
                                    }`}
                                  >
                                    {added ? "Added to look ✓" : full ? "Look is full" : "Add to look"}
                                  </button>
                                );
                              })()}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </article>
                </CarouselItem>
              );
            })}
              </CarouselContent>
              <CarouselPrevious className="left-2 top-[34%] bg-background/90 border-border shadow-sm disabled:hidden" />
              <CarouselNext className="right-2 top-[34%] bg-background/90 border-border shadow-sm disabled:hidden" />
            </Carousel>
            {slideCount > 1 && (
              <div className="mt-5 flex items-center justify-center gap-2" aria-label="Choose outfit">
                {Array.from({ length: slideCount }, (_, index) => (
                  <button
                    key={index}
                    type="button"
                    onClick={() => carouselApi?.scrollTo(index)}
                    className={`h-1.5 rounded-full transition-all ${
                      activeSlide === index ? "w-6 bg-mauve" : "w-1.5 bg-ink/20"
                    }`}
                    aria-label={`Go to look ${index + 1}`}
                    aria-current={activeSlide === index ? "true" : undefined}
                  />
                ))}
              </div>
            )}
          </div>
        )}

      </section>


      {/* Slot picker — swap a single piece */}
      {picker && (
        <div
          className="fixed inset-0 z-50 bg-ink/30 backdrop-blur-sm flex items-end justify-center animate-rise"
          onClick={() => setPicker(null)}
        >
          <div
            className="w-full max-w-md bg-cream rounded-t-2xl pt-3 pb-[max(env(safe-area-inset-bottom),1.5rem)] px-6 shadow-2xl max-h-[80vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-ink/15" />
            <p className="text-[10px] uppercase tracking-[0.22em] text-mauve mb-1">Swap</p>
            <h3 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-4">
              Pick a {SLOT_TO_CATEGORY[picker.slot].toLowerCase().replace(/s$/, "")}
            </h3>
            {pickerOptions.length === 0 ? (
              <p className="text-xs text-ink/50 italic py-6 text-center">
                No {SLOT_TO_CATEGORY[picker.slot].toLowerCase()} in your closet yet.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2 overflow-y-auto -mx-2 px-2">
                {pickerOptions.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => swapSlot(picker.lookIndex, picker.slot, it)}
                    className="text-left active:scale-95 transition"
                  >
                    <div className="aspect-[4/5] bg-card overflow-hidden rounded-sm">
                      <img
                        src={it.image}
                        alt={it.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <p className="text-[10px] mt-1 truncate text-ink/80">{it.name}</p>
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setPicker(null)}
              className="mt-4 w-full text-[10px] uppercase tracking-[0.22em] text-ink/45 py-2"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {rejecting && (
        <NotForMeSheet
          title={rejecting.title}
          onCancel={() => setRejecting(null)}
          onSubmit={(reasons) => {
            lookFeedback.dislike(rejecting, reasons, weatherPack);
            toast(reasons.length > 0 ? "Thanks. Clem will remember that." : "Got it. Clem will pair these differently.");
            setRejecting(null);
            reshuffle();
          }}
        />
      )}

      {savePick && (
        <div
          className="fixed inset-0 z-50 bg-ink/30 backdrop-blur-sm flex items-end justify-center animate-rise"
          onClick={() => setSavePick(null)}
        >
          <div
            className="w-full max-w-md bg-cream rounded-t-2xl pt-3 pb-[max(env(safe-area-inset-bottom),1.5rem)] px-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-ink/15" />
            <p className="text-[10px] uppercase tracking-[0.22em] text-mauve mb-1">Save look</p>
            <h3 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-1">
              {savePick.title}
            </h3>
            {saveTripObj ? (
              <div>
                <button
                  type="button"
                  onClick={() => setSaveTrip(null)}
                  className="mb-3 text-[10px] uppercase tracking-[0.2em] text-ink/50"
                >
                  ← All folders
                </button>
                <p className="text-sm text-ink">{saveTripObj.name}</p>
                <p className="text-xs text-ink/60 mb-4">
                  Choose the day and part of the day for these {savePick.pieces.length} pieces.
                </p>
                {saveDays.length === 0 ? (
                  <p className="text-xs text-ink/50 italic">This trip has no days yet. Set its dates on the trip page.</p>
                ) : (
                  <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1">
                    {saveDays.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setSaveDate(d)}
                        aria-pressed={saveDate === d}
                        className={`shrink-0 px-3 py-2 text-[11px] border transition ${
                          saveDate === d ? "bg-ink text-cream border-ink" : "border-ink/25 text-ink/75"
                        }`}
                      >
                        {formatDay(d)}
                      </button>
                    ))}
                  </div>
                )}
                <div className="mt-4 grid grid-cols-2 gap-2">
                  {(["day", "night"] as const).map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setSaveSlot(slot)}
                      aria-pressed={saveSlot === slot}
                      className={`py-2.5 text-[11px] uppercase tracking-[0.18em] border transition ${
                        saveSlot === slot ? "bg-ink text-cream border-ink" : "border-ink/25 text-ink/75"
                      }`}
                    >
                      {slot === "day" ? "Daytime" : "Evening"}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={saveLookToDay}
                  disabled={!saveDate}
                  className="mt-4 w-full bg-ink text-cream py-3.5 font-serif text-[12px] uppercase tracking-[0.22em] disabled:opacity-40 active:scale-[0.99] transition"
                >
                  {saveDate ? `Add to ${formatDay(saveDate)}` : "Pick a day"}
                </button>
                <button
                  type="button"
                  onClick={saveLookToTripOnly}
                  className="mt-2 w-full text-[10px] uppercase tracking-[0.2em] text-ink/50 py-2"
                >
                  Add to the trip without a day
                </button>
              </div>
            ) : (
              <>
            <p className="text-xs text-ink/60 mb-5">
              Add all {savePick.pieces.length} pieces to a collection folder.
            </p>

            <div className="max-h-[40vh] overflow-y-auto -mx-2 px-2">
              {folders.length === 0 ? (
                <p className="text-xs text-ink/50 italic py-2">
                  No folders yet — create one below.
                </p>
              ) : (
                <ul className="divide-y divide-ink/10">
                  {folders.map((f) => {
                    const justSaved = savedToFolderId === f.id;
                    return (
                      <li key={f.id}>
                        <button
                          type="button"
                          onClick={() => saveLookToFolder(f.id)}
                          className="w-full flex items-center justify-between py-3 text-left hover:text-mauve transition"
                        >
                          <span className="flex items-center gap-3">
                            <span className="size-9 rounded bg-mint-soft/40 overflow-hidden grid place-items-center text-ink/40 text-[10px]">
                              {f.cover ? (
                                <img
                                  src={f.cover}
                                  alt=""
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                f.name.slice(0, 1).toUpperCase()
                              )}
                            </span>
                            <span>
                              <span className="block text-sm text-ink">{f.name}</span>
                              <span className="block text-[10px] uppercase tracking-[0.18em] text-ink/45">
                                {f.itemIds.length} pieces
                              </span>
                            </span>
                          </span>
                          {justSaved ? (
                            <Check className="size-4 text-mauve" strokeWidth={2} />
                          ) : (
                            <span className="text-[10px] uppercase tracking-[0.2em] text-ink/50">
                              Add
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                createAndSave();
              }}
              className="mt-4 pt-4 border-t border-ink/10 flex items-center gap-2"
            >
              <FolderPlus className="size-4 text-ink/50" strokeWidth={1.5} />
              <input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder name"
                className="flex-1 bg-transparent border-b border-ink/20 py-1.5 text-sm placeholder:text-ink/40 focus:outline-none focus:border-ink"
              />
              <button
                type="submit"
                disabled={!newFolderName.trim()}
                className="text-[10px] uppercase tracking-[0.2em] text-ink/70 disabled:opacity-30"
              >
                Create & save
              </button>
            </form>

              </>
            )}

            <button
              type="button"
              onClick={closeSave}
              className="mt-3 w-full text-[10px] uppercase tracking-[0.22em] text-ink/45 py-2"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Try-on sheet for suggested pieces */}
    </PageShell>
  );
}
