/**
 * Private Label Plant pack: the words each kind of business uses, shared by server and browser.
 * The data model is the same for all: a unit (bottle, jar, pouch…) has a size, gets a "sleeve" (label / pouch film)
 * and a "cap" (closure), and units go into an outer pack (box, carton). Extra materials come from each product's recipe.
 */
export type Terms = {
  unit: string; units: string; pack: string; packs: string; sizeUnit: string;
  sleeve: string; cap: string; capType: string; box: string; filled: string;
};
export type Preset = { id: string; label: string; terms: Terms; sizes: number[]; capTypes: string[] };

export const PRESETS: Preset[] = [
  { id: "bottling", label: "Water & beverage bottling", sizes: [250, 330, 500, 600, 1000], capTypes: ["Standard", "Pull tab", "No pull tab"],
    terms: { unit: "bottle", units: "bottles", pack: "box", packs: "boxes", sizeUnit: "ml", sleeve: "Sleeve", cap: "Cap", capType: "Cap type", box: "Box", filled: "filled" } },
  { id: "liquids", label: "Edible oil, ghee & liquids", sizes: [200, 500, 1000, 5000], capTypes: ["Screw cap", "Flip-top"],
    terms: { unit: "bottle", units: "bottles", pack: "carton", packs: "cartons", sizeUnit: "ml", sleeve: "Label", cap: "Cap", capType: "Cap type", box: "Carton", filled: "filled" } },
  { id: "cosmetics", label: "Cosmetics & personal care", sizes: [50, 100, 200, 500], capTypes: ["Pump", "Flip-top", "Screw cap"],
    terms: { unit: "unit", units: "units", pack: "carton", packs: "cartons", sizeUnit: "ml", sleeve: "Label", cap: "Closure", capType: "Closure type", box: "Carton", filled: "filled" } },
  { id: "food", label: "Food, spices & FMCG packing", sizes: [100, 250, 500, 1000], capTypes: ["Zip lock", "Heat seal"],
    terms: { unit: "pouch", units: "pouches", pack: "carton", packs: "cartons", sizeUnit: "g", sleeve: "Pouch", cap: "Closure", capType: "Closure type", box: "Carton", filled: "packed" } },
  { id: "custom", label: "Something else (set your own words)", sizes: [250, 500, 1000], capTypes: ["Standard"],
    terms: { unit: "unit", units: "units", pack: "box", packs: "boxes", sizeUnit: "ml", sleeve: "Label", cap: "Closure", capType: "Closure type", box: "Box", filled: "made" } },
];
export const DEFAULT_TERMS = PRESETS[0].terms;
export const TERM_KEYS = Object.keys(DEFAULT_TERMS) as (keyof Terms)[];
export const up = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** "500 ml", "250 g" */
export const sizeText = (n: number | null | undefined, t: Terms) => (n ? `${n} ${t.sizeUnit}` : "");
/** Sleeve → Sleeves, Box → Boxes, Pouch → Pouches */
export const plural = (s: string) => (/(s|x|z|ch|sh)$/i.test(s) ? `${s}es` : /[^aeiou]y$/i.test(s) ? `${s.slice(0, -1)}ies` : `${s}s`);
