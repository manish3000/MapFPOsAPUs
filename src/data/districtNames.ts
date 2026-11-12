export const DISTRICT_ALIASES: Record<string, string> = {
  Raipur: "Raipur (State Capital)",
  "Raipur (State Capital)": "Raipur (State Capital)",
  "Baloda Bazar": "Baloda Bazar-Bhatapara",
  "Baloda Bazar-Bhatapara": "Baloda Bazar-Bhatapara",
  Balrampur: "Balrampur-Ramanujganj",
  "Balrampur-Ramanujganj": "Balrampur-Ramanujganj",
  Kabirdham: "Kabirdham (Kawardha)",
  Kawardha: "Kabirdham (Kawardha)",
  Kabeerdham: "Kabirdham (Kawardha)",
  "Kabirdham (Kawardha)": "Kabirdham (Kawardha)",
  Bemetra: "Bemetara",
  Bemetara: "Bemetara",
  Dantewada: "Dantewada (Dakshin Bastar)",
  "Dakshin Bastar Dantewada": "Dantewada (Dakshin Bastar)",
  "Dantewada (Dakshin Bastar)": "Dantewada (Dakshin Bastar)",
  Kanker: "Kanker (Uttar Bastar)",
  "Uttar Bastar Kanker": "Kanker (Uttar Bastar)",
  "Kanker (Uttar Bastar)": "Kanker (Uttar Bastar)",
  "Manendragarh-Chirmiri-Bharatpur": "Manendragarh-Chirmiri-Bharatpur (MCB)",
  Manendragarh: "Manendragarh-Chirmiri-Bharatpur (MCB)",
  "Manendragarh-Chirmiri-Bharatpur (MCB)": "Manendragarh-Chirmiri-Bharatpur (MCB)",
  MCB: "Manendragarh-Chirmiri-Bharatpur (MCB)",
  "Gaurela-Pendra-Marwahi": "Gaurella-Pendra-Marwahi",
  "Gaurela Pendra Marwahi": "Gaurella-Pendra-Marwahi",
  "Gaurella-Pendra-Marwahi": "Gaurella-Pendra-Marwahi",
  GPM: "Gaurella-Pendra-Marwahi",
  Khairagarh: "Khairagarh-Chhuikhadan-Gandai",
  "Khairagarh-Chhuikhadan-Gandai": "Khairagarh-Chhuikhadan-Gandai",
  KCG: "Khairagarh-Chhuikhadan-Gandai",
  "Mohla-Manpur": "Mohla-Manpur-Ambagarh Chowki",
  "Mohla-Manpur-Ambagarh Chowki": "Mohla-Manpur-Ambagarh Chowki",
  "Mohla Manpur Ambagarh Chowki": "Mohla-Manpur-Ambagarh Chowki",
  MMA: "Mohla-Manpur-Ambagarh Chowki",
  Sarangarh: "Sarangarh-Bilaigarh",
  "Sarangarh-Bilaigarh": "Sarangarh-Bilaigarh",
  Bilaigarh: "Sarangarh-Bilaigarh",
  Sarguja: "Surguja",
  Surguja: "Surguja",
  Shakti: "Sakti",
  Sakti: "Sakti",
}

export function matchDistrictName(inputName: string, featureDistrict: string): boolean {
  if (!inputName || !featureDistrict) return false
  const canonicalInput = DISTRICT_ALIASES[inputName] || inputName
  const canonicalFeature = DISTRICT_ALIASES[featureDistrict] || featureDistrict
  const target = canonicalInput.toLowerCase().replace(/[^a-z]/g, "")
  const feature = canonicalFeature.toLowerCase().replace(/[^a-z]/g, "")
  return feature === target || target.includes(feature) || feature.includes(target)
}

export function findCanonicalDistrict(featureName: string, allDistricts: string[]): string {
  if (!featureName) return ""
  const mapped = DISTRICT_ALIASES[featureName]
  if (mapped && allDistricts.includes(mapped)) return mapped
  const normalized = featureName.toLowerCase().replace(/[^a-z]/g, "")
  const direct = allDistricts.find((district) => district.toLowerCase().replace(/[^a-z]/g, "") === normalized)
  return direct || allDistricts.find((district) => matchDistrictName(district, featureName)) || featureName
}
