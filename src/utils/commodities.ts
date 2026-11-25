const commodityAliases: Record<string, string[]> = {
  rice: ["rice", "rice paddy", "paddy", "paddy rice", "dhan", "dhaan", "धान", "धान चावल", "चावल"],
  wheat: ["wheat", "gehun", "gehu", "गेहूं", "गेंहू", "गहूँ"],
  maize: ["maize", "corn", "makka", "makai", "मक्का", "भुट्टा"],
  chickpea: ["chickpea", "chick peas", "chana", "gram", "bengal gram", "desi chana", "चना", "चना दाल"],
  pigeon_pea: ["pigeon pea", "pigeonpeas", "arhar", "arahar", "toor", "tur", "तुअर", "तूर", "अरहर"],
  lentil: ["lentil", "masoor", "red lentil", "मसूर", "मसूर दाल"],
  green_gram: ["green gram", "mung", "moong", "mung bean", "मूंग", "मूंग दाल"],
  black_gram: ["black gram", "urad", "urid", "उड़द", "उरद"],
  mustard: ["mustard", "sarson", "rai", "राई", "सरसों"],
  soybean: ["soybean", "soyabean", "soya bean", "soy", "सोयाबीन"],
  groundnut: ["groundnut", "peanut", "मूंगफली"],
  finger_millet: ["finger millet", "ragi", "mandua", "nachni", "मंडुआ", "रागी"],
  pearl_millet: ["pearl millet", "bajra", "बाजरा"],
  sorghum: ["sorghum", "jowar", "ज्वार"],
  kodo_millet: ["kodo", "kodo millet", "कोदो"],
  little_millet: ["little millet", "kutki", "कुटकी"],
  foxtail_millet: ["foxtail millet", "kangni", "कंगनी"],
  potato: ["potato", "aloo", "आलू"],
  tomato: ["tomato", "tamatar", "टमाटर"],
  onion: ["onion", "pyaz", "pyaaz", "प्याज"],
  chilli: ["chilli", "chili", "green chilli", "mirch", "mirchi", "मिर्च"],
  turmeric: ["turmeric", "haldi", "हल्दी"],
  ginger: ["ginger", "adrak", "अदरक"],
  garlic: ["garlic", "lehsun", "lahsun", "लहसुन"],
  sugarcane: ["sugarcane", "sugar cane", "ganna", "गन्ना"],
  cotton: ["cotton", "kapas", "कपास"],
}

function commodityKey(value: string): string {
  return value
    .normalize("NFKD")
    .toLocaleLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ")
}

const aliasToCanonical = new Map<string, string>()
for (const [canonical, aliases] of Object.entries(commodityAliases)) {
  aliasToCanonical.set(commodityKey(canonical.replace(/_/g, " ")), canonical)
  for (const alias of aliases) aliasToCanonical.set(commodityKey(alias), canonical)
}

function editDistance(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let row = 1; row <= a.length; row += 1) {
    let diagonal = previous[0]
    previous[0] = row
    for (let col = 1; col <= b.length; col += 1) {
      const above = previous[col]
      previous[col] = Math.min(previous[col] + 1, previous[col - 1] + 1, diagonal + (a[row - 1] === b[col - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return previous[b.length]
}

export function normalizeCommodity(value: unknown): string {
  const key = commodityKey(String(value ?? ""))
  if (!key) return ""
  const exact = aliasToCanonical.get(key)
  if (exact) return exact

  // Correct common one-character spelling variations for longer known aliases.
  if (key.length >= 5) {
    let best: { canonical: string; distance: number } | undefined
    for (const [alias, canonical] of aliasToCanonical) {
      if (alias.length < 5 || Math.abs(alias.length - key.length) > 1) continue
      const distance = editDistance(key, alias)
      if (distance <= 1 && (!best || distance < best.distance)) best = { canonical, distance }
    }
    if (best) return best.canonical
  }
  return key.replace(/ /g, "_")
}

export function commodityLabel(value: string): string {
  return normalizeCommodity(value).replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toLocaleUpperCase())
}
