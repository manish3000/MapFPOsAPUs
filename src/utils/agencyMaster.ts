const agencyAliases: Record<string, string> = {
  sfac: "SFAC",
  "small farmers agribusiness consortium": "SFAC",
  "small farmers agribusiness consortium sfac": "SFAC",
  nabard: "NABARD",
  "national bank for agriculture and rural development": "NABARD",
  "national bank of agriculture and rural development": "NABARD",
  nafed: "NAFED",
  "national agricultural cooperative marketing federation of india": "NAFED",
  "national agricultural cooperative marketing federation of india limited": "NAFED",
  fdrvc: "FDRVC",
  "foundation for development of rural value chains": "FDRVC",
  ncdc: "NCDC",
  "national cooperative development corporation": "NCDC",
  nrlm: "NRLM",
  "state government": "State Government",
  "state govt": "State Government",
  "government of chhattisgarh": "State Government",
  "govt of chhattisgarh": "State Government",
}

function agencyKey(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
}

export function normalizeAgency(value?: string | null, otherName?: string | null): string {
  let raw = (value || "").trim()
  if (["other", "others"].includes(agencyKey(raw))) raw = (otherName || "").trim()
  const key = agencyKey(raw)
  if (!key || ["other", "others", "unknown", "unverified", "na", "n a", "not available", "none", "null"].includes(key) || /^\d+$/.test(key)) {
    return "Other/Unverified"
  }
  const candidate = key.replace(/^(?:(?:promoted|supported|sponsored|funded|implemented|facilitated) by |(?:under|through|via) )/, "")
  const match = Object.keys(agencyAliases).sort((a, b) => b.length - a.length).find((alias) => candidate === alias || candidate.includes(` ${alias} `) || candidate.startsWith(`${alias} `) || candidate.endsWith(` ${alias}`))
  return agencyAliases[candidate] || (match ? agencyAliases[match] : raw.replace(/\s+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()))
}
