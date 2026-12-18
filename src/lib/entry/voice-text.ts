// What the voice engine is told to listen for, and how its text is tidied up afterwards.
// Pure (no browser APIs), so it can be unit-tested.

/** Words a soil-sampling note is likely to hold; the engine spells what it hears towards these. */
export const GEOLOGY_WORDS = [
  "regolith",
  "saprolite",
  "saprock",
  "laterite",
  "lateritic",
  "ferruginous",
  "ferricrete",
  "duricrust",
  "calcrete",
  "silcrete",
  "colluvium",
  "alluvium",
  "residual soil",
  "transported cover",
  "clayey",
  "silty",
  "sandy",
  "gravelly",
  "pisolitic",
  "nodular",
  "quartz vein",
  "quartz float",
  "outcrop",
  "subcrop",
  "weakly weathered",
  "moderately weathered",
  "strongly weathered",
  "granite",
  "granodiorite",
  "dolerite",
  "gabbro",
  "basalt",
  "andesite",
  "rhyolite",
  "schist",
  "gneiss",
  "phyllite",
  "quartzite",
  "greywacke",
  "siltstone",
  "sandstone",
  "mafic",
  "felsic",
  "ultramafic",
  "volcaniclastic",
  "sheared",
  "foliated",
  "chlorite",
  "sericite",
  "silica",
  "carbonate",
  "epidote",
  "kaolinite",
  "hematite",
  "goethite",
  "limonite",
  "magnetite",
  "malachite",
  "pyrite",
  "arsenopyrite",
  "chalcopyrite",
  "gossan",
  "gossanous",
  "ironstone",
  "artisanal workings",
];

/** The hint given to the voice engine before it listens: the geology words plus the user's own. */
export function voicePrompt(language: string, extraWords: string): string {
  const own = extraWords
    .split(/[,;\n]+/)
    .map((w) => w.trim())
    .filter((w) => w !== "");
  const words = language === "english" ? [...GEOLOGY_WORDS, ...own] : own;
  if (words.length === 0) return "";
  return `${language === "english" ? "Field geology note. " : ""}${words.join(", ")}.`;
}

const keepCase = (from: string, to: string): string =>
  /^[A-Z]/.test(from) ? to.charAt(0).toUpperCase() + to.slice(1) : to;
/** Everyday words the engine writes when a geologist said a rock or mineral name. */
const SOUND_ALIKES: [RegExp, string][] = [
  [
    /\bweekly(?=[ -](weathered|altered|foliated|sheared|magnetic|oxidi[sz]ed|silicified))/gi,
    "weakly",
  ],
  [/\b(ladder ?ite|ladder I|latter I|latter ?ite|later ?right)\b/gi, "laterite"],
  [
    /(?<!\b(sodium|potassium|calcium|magnesium|hydrogen|ferric|ferrous|ammonium) )\bchloride\b/gi,
    "chlorite",
  ],
  [/\b(sericide|cericide|cerasite|seracite|serocyte)\b/gi, "sericite"],
  [/\b(sap ?rolight|sapper ?lite|saperlite|saperelite)\b/gi, "saprolite"],
  [/\bshist\b/gi, "schist"],
  [/\b(phrygienous|phyrogenous|ferugeness|ferroogenous|ferrugianous)\b/gi, "ferruginous"],
];

/** Keep only the spoken words (the engine marks silence and noises in brackets) and mend rock names. */
export function cleanTranscript(text: string, language = "english"): string {
  let out = text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (language === "english")
    for (const [heard, meant] of SOUND_ALIKES) out = out.replace(heard, (m) => keepCase(m, meant));
  return out;
}
