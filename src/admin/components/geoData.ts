// ── Agricultural Geo & Form Master Data ──────────────────────────────
// District coordinates, standard crops, programmes, institutions, and legal forms.

export const INDIAN_STATES = [
  "Chhattisgarh",
  "Madhya Pradesh",
  "Odisha",
  "Maharashtra",
  "Jharkhand",
  "Telangana",
  "Uttar Pradesh",
  "Andhra Pradesh",
  "Bihar",
  "West Bengal",
  "Gujarat",
  "Rajasthan",
  "Punjab",
  "Haryana",
  "Karnataka",
  "Tamil Nadu",
]

export const CG_DISTRICTS = [
  "Balod",
  "Baloda Bazar-Bhatapara",
  "Balrampur-Ramanujganj",
  "Bastar",
  "Bemetara",
  "Bijapur",
  "Bilaspur",
  "Dantewada (Dakshin Bastar)",
  "Dhamtari",
  "Durg",
  "Gariaband",
  "Gaurella-Pendra-Marwahi",
  "Janjgir-Champa",
  "Jashpur",
  "Kabirdham (Kawardha)",
  "Kanker (Uttar Bastar)",
  "Khairagarh-Chhuikhadan-Gandai",
  "Kondagaon",
  "Korba",
  "Koriya",
  "Mahasamund",
  "Manendragarh-Chirmiri-Bharatpur (MCB)",
  "Mohla-Manpur-Ambagarh Chowki",
  "Mungeli",
  "Narayanpur",
  "Raigarh",
  "Raipur (State Capital)",
  "Rajnandgaon",
  "Sakti",
  "Sarangarh-Bilaigarh",
  "Sukma",
  "Surajpur",
  "Surguja",
]

export const BORDER_STATE_DISTRICTS: Record<string, string[]> = {
  Odisha: ["Koraput", "Malkangiri", "Nabarangpur", "Nuapada", "Bargarh", "Jharsuguda"],
  Maharashtra: ["Gadchiroli", "Gondia", "Bhandara"],
  "Madhya Pradesh": ["Balaghat", "Dindori", "Anuppur", "Singrauli"],
  Jharkhand: ["Simdega", "Gumla"],
  Telangana: ["Bhadradri Kothagudem"],
}

export function getDistrictsForState(state: string): string[] {
  if (state === "Chhattisgarh") return CG_DISTRICTS
  if (BORDER_STATE_DISTRICTS[state]) return BORDER_STATE_DISTRICTS[state]
  return []
}

export const DISTRICT_COORDINATES: Record<string, { lat: number; lng: number }> = {
  // Chhattisgarh 33 Districts
  "Raipur (State Capital)": { lat: 21.2514, lng: 81.6296 },
  Raipur: { lat: 21.2514, lng: 81.6296 },
  Durg: { lat: 21.1904, lng: 81.2849 },
  Bilaspur: { lat: 22.0796, lng: 82.1391 },
  Bastar: { lat: 19.0744, lng: 82.0076 },
  Korba: { lat: 22.3595, lng: 82.7501 },
  Rajnandgaon: { lat: 21.0974, lng: 81.0366 },
  Surguja: { lat: 23.1197, lng: 83.1989 },
  Raigarh: { lat: 21.8974, lng: 83.395 },
  Kondagaon: { lat: 19.5986, lng: 81.6667 },
  Dhamtari: { lat: 20.7071, lng: 81.5497 },
  Mahasamund: { lat: 21.1097, lng: 82.0964 },
  Balod: { lat: 20.7301, lng: 81.2057 },
  Bemetara: { lat: 21.7001, lng: 81.5497 },
  "Janjgir-Champa": { lat: 22.0125, lng: 82.5714 },
  "Kanker (Uttar Bastar)": { lat: 20.2719, lng: 81.4932 },
  Kanker: { lat: 20.2719, lng: 81.4932 },
  "Dantewada (Dakshin Bastar)": { lat: 18.8932, lng: 81.3524 },
  Dantewada: { lat: 18.8932, lng: 81.3524 },
  Sukma: { lat: 18.2917, lng: 81.6657 },
  Bijapur: { lat: 18.7953, lng: 80.8174 },
  Narayanpur: { lat: 19.72, lng: 81.25 },
  "Kabirdham (Kawardha)": { lat: 22.0167, lng: 81.25 },
  Kabirdham: { lat: 22.0167, lng: 81.25 },
  Mungeli: { lat: 22.0667, lng: 81.6833 },
  Gariaband: { lat: 20.95, lng: 82.0833 },
  "Baloda Bazar-Bhatapara": { lat: 21.66, lng: 81.95 },
  Surajpur: { lat: 23.2167, lng: 82.8667 },
  "Balrampur-Ramanujganj": { lat: 23.61, lng: 83.61 },
  Balrampur: { lat: 23.61, lng: 83.61 },
  Koriya: { lat: 23.25, lng: 82.55 },
  Jashpur: { lat: 22.88, lng: 84.14 },
  "Gaurella-Pendra-Marwahi": { lat: 22.75, lng: 81.9167 },
  Sakti: { lat: 22.0289, lng: 82.9592 },
  "Sarangarh-Bilaigarh": { lat: 21.5833, lng: 83.0833 },
  "Khairagarh-Chhuikhadan-Gandai": { lat: 21.4167, lng: 80.9833 },
  "Mohla-Manpur-Ambagarh Chowki": { lat: 20.65, lng: 80.75 },
  "Manendragarh-Chirmiri-Bharatpur (MCB)": { lat: 23.1833, lng: 82.3333 },
  Jagdalpur: { lat: 19.0744, lng: 82.0076 },
  Ambikapur: { lat: 23.1197, lng: 83.1989 },
  Champa: { lat: 22.0125, lng: 82.5714 },
  Pendra: { lat: 22.75, lng: 81.9167 },
  Manendragarh: { lat: 23.1833, lng: 82.3333 },
  Chirmiri: { lat: 23.1833, lng: 82.3333 },

  // Border Hubs
  Balaghat: { lat: 21.81, lng: 80.18 },
  Gadchiroli: { lat: 20.18, lng: 80.0 },
  Koraput: { lat: 18.81, lng: 82.71 },
  Nabarangpur: { lat: 19.23, lng: 82.55 },
  "Bhadradri Kothagudem": { lat: 17.55, lng: 80.61 },
  Bhandara: { lat: 21.17, lng: 79.65 },
  Gondia: { lat: 21.46, lng: 80.19 },
  Malkangiri: { lat: 18.35, lng: 81.9 },
  Nuapada: { lat: 20.83, lng: 82.53 },
  Bargarh: { lat: 21.33, lng: 83.62 },
  Jharsuguda: { lat: 21.85, lng: 84.0 },
  Simdega: { lat: 22.61, lng: 84.5 },
  Gumla: { lat: 23.04, lng: 84.54 },
  Dindori: { lat: 22.95, lng: 81.08 },
  Anuppur: { lat: 23.1, lng: 81.69 },
  Singrauli: { lat: 24.2, lng: 82.67 },
}

export const COMMON_CROPS = [
  "Paddy",
  "Rice",
  "Wheat",
  "Maize",
  "Millets",
  "Kodo-Kutki",
  "Ragi (Finger Millet)",
  "Little Millet",
  "Pulses",
  "Arhar (Tur / Red Gram)",
  "Chana (Gram / Chickpea)",
  "Urad (Black Gram)",
  "Moong (Green Gram)",
  "Soybean",
  "Mustard",
  "Groundnut",
  "Sesame (Til)",
  "Vegetables",
  "Tomato",
  "Chili",
  "Brinjal",
  "Okra (Ladyfinger)",
  "Onion",
  "Potato",
  "Tamarind",
  "Mahua",
  "Lac",
  "Turmeric",
  "Ginger",
  "Garlic",
  "Coriander",
  "Mango",
  "Guava",
  "Papaya",
  "Cashew",
  "Sugarcane",
  "Cotton",
]

export const COMMON_APU_PRODUCTS = [
  "Parboiled Rice",
  "Raw Milled Rice",
  "Broken Rice & Bran",
  "Cold-pressed Mustard Oil",
  "Refined Soybean Oil",
  "Cleaned & Graded Arhar Dal",
  "Cleaned Chana Dal",
  "Packaged Tamarind Cake / Paste",
  "Millet Flour (Kodo / Ragi)",
  "Ready-to-Cook Millet Porridge",
  "Turmeric Powder (Standard Grade)",
  "Chili Flakes & Powder",
  "Tomato Paste & Puree",
  "Dehydrated Vegetables",
  "Processed Lac & Button Lac",
  "Poultry & Cattle Feed Mash",
  "Pasteurized Dairy Products",
  "Bio-Compost / Organic Manure",
]

export const FPO_LEGAL_FORMS = [
  "Farmer Producer Company",
  "Cooperative Society",
  "Registered Company",
  "Self Help Group Federation",
  "Mutually Aided Cooperative Society (MACS)",
  "Producer Organization",
  "Society Registered under Societies Act",
  "Other",
]

export const PROMOTING_AGENCIES = [
  "NABARD",
  "SFAC",
  "NCDC",
  "CG Agriculture Dept",
  "NAFED",
  "NRLM (Bihan)",
  "TRIFED",
  "Other",
]

export const NAME_OF_FUNDS = [
  "Central Sector Scheme (CSS 10,000 FPOs)",
  "PODF (Producer Organization Development Fund)",
  "PRODUCE Fund",
  "CSISAC Scheme",
  "PM-FME Scheme",
  "RKVY-RAFTAAR",
  "State Agri Development Fund",
  "Other",
]

export const COMMON_LICENSES = [
  "Fertilizer License",
  "Seed License",
  "Pesticide License",
  "FSSAI Food License",
  "GST Registration",
  "Mandi Trade License",
  "APEDA Registration",
  "Custom Hiring Center (CHC)",
  "None",
]

// ── Complete Development Blocks for all 33 Districts of Chhattisgarh ──
// Representative points derived from the bundled Chhattisgarh block boundary file.
// Used when an imported record only has a district-center coordinate.
export const BLOCK_COORDINATES: Record<string, { lat: number; lng: number }> = {
  Ambikapur: { lat: 23.04289, lng: 83.18734 },
  Batauli: { lat: 22.95136, lng: 83.44700 },
  Batoli: { lat: 22.95136, lng: 83.44700 },
  Lakhanpur: { lat: 22.91742, lng: 83.01936 },
  Lundra: { lat: 23.14311, lng: 83.40128 },
  Mainpat: { lat: 22.80333, lng: 83.31779 },
  Sitapur: { lat: 22.76127, lng: 83.55429 },
  Udaipur: { lat: 22.84585, lng: 82.93929 },
}

export const CG_DISTRICT_BLOCKS: Record<string, string[]> = {
  Balod: ["Balod", "Dondi", "Dondi Luhara", "Gunderdehi", "Gurur"],
  "Baloda Bazar-Bhatapara": ["Baloda Bazar", "Bhatapara", "Bilaigarh", "Kasdol", "Palari", "Simga"],
  "Balrampur-Ramanujganj": ["Balrampur", "Rajpur", "Ramanujganj", "Samri", "Shankargarh", "Wadrafnagar", "Kusmi"],
  Bastar: ["Bakawand", "Bastar", "Bastanar", "Darbha", "Jagdalpur", "Lohandiguda", "Tokapal"],
  Bemetara: ["Bemetara", "Berla", "Nawagarh", "Saja"],
  Bijapur: ["Bhairamgarh", "Bhopalpatnam", "Bijapur", "Usur"],
  Bilaspur: ["Bilha", "Masturi", "Kota", "Takhatpur"],
  "Dantewada (Dakshin Bastar)": ["Dantewada", "Gidam", "Katekalyan", "Kuwakonda"],
  Dhamtari: ["Dhamtari", "Kurud", "Magarlod", "Nagri"],
  Durg: ["Durg", "Dhamdha", "Patan"],
  Gariaband: ["Chhura", "Deobhog", "Fingeshwar", "Gariaband", "Mainpur"],
  "Gaurella-Pendra-Marwahi": ["Gaurella", "Pendra", "Marwahi"],
  "Janjgir-Champa": ["Akaltara", "Baloda", "Bamhnidih", "Champa", "Janjgir", "Nawagarh"],
  Jashpur: ["Bagicha", "Duldula", "Farsabahar", "Jashpur", "Kunkuri", "Kansabel", "Manora", "Pathalgaon"],
  "Kabirdham (Kawardha)": ["Bodla", "Kawardha", "Pandariya", "Sahaspur Lohara"],
  "Kanker (Uttar Bastar)": ["Antagarh", "Bhanupratappur", "Charama", "Durgukondal", "Kanker", "Koyalibeda", "Narharpur"],
  "Khairagarh-Chhuikhadan-Gandai": ["Chhuikhadan", "Gandai", "Khairagarh"],
  Kondagaon: ["Baderajpur", "Keshkal", "Kondagaon", "Makdi", "Pharasgaon"],
  Korba: ["Kartala", "Katghora", "Korba", "Pali", "Podi Uparora"],
  Koriya: ["Baikunthpur", "Sonhat"],
  Mahasamund: ["Bagbahara", "Basna", "Mahasamund", "Pithora", "Saraipali"],
  "Manendragarh-Chirmiri-Bharatpur (MCB)": ["Bharatpur", "Chirmiri", "Khadgawan", "Manendragarh"],
  "Mohla-Manpur-Ambagarh Chowki": ["Ambagarh Chowki", "Manpur", "Mohla"],
  Mungeli: ["Lormi", "Mungeli", "Pathariya"],
  Narayanpur: ["Narayanpur", "Orchha"],
  Raigarh: ["Dharamjaigarh", "Gharghoda", "Kharsia", "Lailunga", "Pussore", "Raigarh", "Tamnar"],
  "Raipur (State Capital)": ["Arang", "Abhanpur", "Dharsiwa", "Tilda-Neora"],
  Raipur: ["Arang", "Abhanpur", "Dharsiwa", "Tilda-Neora"],
  Rajnandgaon: ["Chhuria", "Dongargaon", "Dongargarh", "Rajnandgaon"],
  Sakti: ["Dabhra", "Jaijaipur", "Malkharoda", "Sakti"],
  "Sarangarh-Bilaigarh": ["Baramkela", "Bilaigarh", "Sarangarh"],
  Sukma: ["Chhindgarh", "Konta", "Sukma"],
  Surajpur: ["Bhaiyathan", "Odagi", "Pratappur", "Premnagar", "Ramanujnagar", "Surajpur"],
  Surguja: ["Ambikapur", "Batauli", "Lakhanpur", "Lundra", "Mainpat", "Sitapur", "Udaipur"],
}

export function getBlocksForDistrict(districtName?: string): string[] {
  if (!districtName) return []
  const clean = districtName.trim()
  if (CG_DISTRICT_BLOCKS[clean]) return CG_DISTRICT_BLOCKS[clean]

  // Fuzzy match
  const lower = clean.toLowerCase()
  for (const [dist, blocks] of Object.entries(CG_DISTRICT_BLOCKS)) {
    if (dist.toLowerCase() === lower || lower.includes(dist.toLowerCase()) || dist.toLowerCase().includes(lower)) {
      return blocks
    }
  }
  return []
}

export const RESOURCE_INSTITUTIONS = [
  "NABARD",
  "SFAC (Small Farmers Agribusiness Consortium)",
  "NCDC (National Cooperative Development Corporation)",
  "TRIFED",
  "State Agriculture Department, CG",
  "State Horticulture Mission, CG",
  "BAIF Development Research Foundation",
  "PRADAN (Professional Assistance for Development Action)",
  "Vrutti Livelihoods Resource Centre",
  "ACCESS Development Services",
  "ICAR - KVK (Krishi Vigyan Kendra)",
  "Other",
]

export const PROGRAMME_NAMES = [
  "Central Sector Scheme (CSS 10,000 FPOs)",
  "SFAC Central Sector Scheme",
  "NABARD PODF-ID Programme",
  "Mission Organic Value Chain (MOVCDNER)",
  "RKVY-RAFTAAR Scheme",
  "PM Formalisation of Micro Food Enterprises (PM-FME)",
  "Chhattisgarh State Millet Mission",
  "Pradhan Mantri Krishi Sinchayee Yojana (PMKSY)",
  "National Rural Livelihood Mission (NRLM)",
  "Other",
]

export const INDUSTRY_TYPES = [
  "Rice Milling & Processing",
  "Oil Extraction & Refining",
  "Pulses & Dal Processing",
  "Flour & Millet Processing",
  "Fruit & Vegetable Processing",
  "Spice Grinding & Processing",
  "Dairy & Milk Products",
  "Cattle & Poultry Feed Manufacturing",
  "Cold Chain & Agri Warehousing",
  "Bio-Fertilizer & Organic Inputs",
  "Tamarind & Forest Produce Processing",
  "Agro Processing (General)",
  "Other",
]

export const LIFECYCLE_OPTIONS = [
  "Active",
  "Emerging",
  "Expanding",
  "Under Formation",
  "Seasonal",
  "Dormant",
]

export const AVAILABILITY_OPTIONS = [
  "Available",
  "High Demand",
  "Fully Booked",
  "Seasonally Closed",
  "Procuring Now",
]

// ── Postal PIN Code Directory & Geocoding Helpers ───────────────────
export interface PincodeInfo {
  pincode: string
  district: string
  state: string
  area: string
  lat: number
  lng: number
}

export const PINCODE_DIRECTORY: Record<string, PincodeInfo> = {
  // Raipur Division
  "492001": { pincode: "492001", district: "Raipur (State Capital)", state: "Chhattisgarh", area: "Raipur GPO / City Center", lat: 21.2514, lng: 81.6296 },
  "492002": { pincode: "492002", district: "Raipur (State Capital)", state: "Chhattisgarh", area: "Phool Chowk / MG Road", lat: 21.2460, lng: 81.6320 },
  "492006": { pincode: "492006", district: "Raipur (State Capital)", state: "Chhattisgarh", area: "Pandri / Devendra Nagar", lat: 21.2642, lng: 81.6510 },
  "492010": { pincode: "492010", district: "Raipur (State Capital)", state: "Chhattisgarh", area: "Tatibandh / AIIMS / GE Road", lat: 21.2612, lng: 81.5794 },
  "492013": { pincode: "492013", district: "Raipur (State Capital)", state: "Chhattisgarh", area: "Shankar Nagar / Civil Lines", lat: 21.2480, lng: 81.6620 },
  "492015": { pincode: "492015", district: "Raipur (State Capital)", state: "Chhattisgarh", area: "Mana Camp / Airport Hub", lat: 21.1820, lng: 81.7280 },
  "493221": { pincode: "493221", district: "Raipur (State Capital)", state: "Chhattisgarh", area: "Mandir Hasaud / Industrial Estate", lat: 21.2292, lng: 81.7584 },
  "493111": { pincode: "493111", district: "Raipur (State Capital)", state: "Chhattisgarh", area: "Tilda Neora / Agri Market", lat: 21.5601, lng: 81.7508 },
  "493225": { pincode: "493225", district: "Raipur (State Capital)", state: "Chhattisgarh", area: "Abhanpur / Agro Cluster", lat: 21.0543, lng: 81.7483 },
  "493661": { pincode: "493661", district: "Raipur (State Capital)", state: "Chhattisgarh", area: "Arang / Mahanadi Basin", lat: 21.1966, lng: 81.9686 },

  // Durg Division
  "491001": { pincode: "491001", district: "Durg", state: "Chhattisgarh", area: "Durg HO / City Center", lat: 21.1904, lng: 81.2849 },
  "490001": { pincode: "490001", district: "Durg", state: "Chhattisgarh", area: "Bhilai Sector Hub", lat: 21.2167, lng: 81.3833 },
  "490020": { pincode: "490020", district: "Durg", state: "Chhattisgarh", area: "Supela / Nehru Nagar", lat: 21.2084, lng: 81.3411 },
  "490023": { pincode: "490023", district: "Durg", state: "Chhattisgarh", area: "Bhilai Power House / Agro Hub", lat: 21.2010, lng: 81.3650 },
  "490024": { pincode: "490024", district: "Durg", state: "Chhattisgarh", area: "Kohka / Kurud Road", lat: 21.2250, lng: 81.3320 },
  "491107": { pincode: "491107", district: "Durg", state: "Chhattisgarh", area: "Patan / Farm Belt", lat: 21.0378, lng: 81.5365 },
  "491111": { pincode: "491111", district: "Durg", state: "Chhattisgarh", area: "Dhamdha / Horticulture Hub", lat: 21.4468, lng: 81.3101 },

  // Bilaspur Division
  "495001": { pincode: "495001", district: "Bilaspur", state: "Chhattisgarh", area: "Bilaspur GPO / Railway Hub", lat: 22.0796, lng: 82.1391 },
  "495004": { pincode: "495004", district: "Bilaspur", state: "Chhattisgarh", area: "Rajkishore Nagar / Sarkanda", lat: 22.0911, lng: 82.1724 },
  "495006": { pincode: "495006", district: "Bilaspur", state: "Chhattisgarh", area: "Tifra / Industrial Area", lat: 22.0520, lng: 82.1120 },
  "495224": { pincode: "495224", district: "Bilaspur", state: "Chhattisgarh", area: "Kota / Achanakmar Corridor", lat: 22.2981, lng: 82.0253 },
  "495330": { pincode: "495330", district: "Bilaspur", state: "Chhattisgarh", area: "Takhatpur / Grain Mandi", lat: 22.1481, lng: 81.8681 },
  "495535": { pincode: "495535", district: "Bilaspur", state: "Chhattisgarh", area: "Bilha / Agro Processing Hub", lat: 21.9403, lng: 82.1587 },
  "495559": { pincode: "495559", district: "Bilaspur", state: "Chhattisgarh", area: "Masturi / Paddy Belt", lat: 21.9866, lng: 82.2741 },

  // Bastar Division
  "494001": { pincode: "494001", district: "Bastar", state: "Chhattisgarh", area: "Jagdalpur GPO / Bastar Center", lat: 19.0744, lng: 82.0076 },
  "494005": { pincode: "494005", district: "Bastar", state: "Chhattisgarh", area: "Dharampura / Krishi Vigyan Kendra", lat: 19.0880, lng: 81.9850 },
  "494223": { pincode: "494223", district: "Bastar", state: "Chhattisgarh", area: "Bastar Town / Tribal Produce Mandi", lat: 19.2085, lng: 81.9321 },
  "494221": { pincode: "494221", district: "Bastar", state: "Chhattisgarh", area: "Tokapal / Millet Processing Belt", lat: 18.9833, lng: 81.8500 },
  "494224": { pincode: "494224", district: "Bastar", state: "Chhattisgarh", area: "Lohandiguda / Chitrakote Valley", lat: 19.0667, lng: 81.7000 },
  "494222": { pincode: "494222", district: "Bastar", state: "Chhattisgarh", area: "Bakawand / Maize Corridor", lat: 19.1667, lng: 82.1667 },
  "494442": { pincode: "494442", district: "Bastar", state: "Chhattisgarh", area: "Darbha / Kanger Valley", lat: 18.8833, lng: 81.8833 },

  // Rajnandgaon
  "491441": { pincode: "491441", district: "Rajnandgaon", state: "Chhattisgarh", area: "Rajnandgaon HO / Grain Trade Hub", lat: 21.0974, lng: 81.0366 },
  "491445": { pincode: "491445", district: "Rajnandgaon", state: "Chhattisgarh", area: "Dongargarh / Agri Corridor", lat: 21.1905, lng: 80.7618 },
  "491557": { pincode: "491557", district: "Rajnandgaon", state: "Chhattisgarh", area: "Dongargaon / Oilseed Belt", lat: 20.9701, lng: 80.8524 },

  // Korba
  "495677": { pincode: "495677", district: "Korba", state: "Chhattisgarh", area: "Korba HO / City Center", lat: 22.3595, lng: 82.7501 },
  "495450": { pincode: "495450", district: "Korba", state: "Chhattisgarh", area: "Katghora / Hasdeo Forest Basin", lat: 22.5081, lng: 82.5593 },
  "495452": { pincode: "495452", district: "Korba", state: "Chhattisgarh", area: "Kusmunda / Agro-Industrial Cluster", lat: 22.3421, lng: 82.6912 },
  "495454": { pincode: "495454", district: "Korba", state: "Chhattisgarh", area: "Pali / Forestry Produce", lat: 22.3667, lng: 82.3333 },

  // Raigarh
  "496001": { pincode: "496001", district: "Raigarh", state: "Chhattisgarh", area: "Raigarh HO / Grain Terminal", lat: 21.8974, lng: 83.3950 },
  "496440": { pincode: "496440", district: "Raigarh", state: "Chhattisgarh", area: "Kharsia / Large APMC Mandi", lat: 21.9961, lng: 83.1234 },
  "496661": { pincode: "496661", district: "Raigarh", state: "Chhattisgarh", area: "Gharghoda / Kelo Basin", lat: 22.1667, lng: 83.3500 },
  "496107": { pincode: "496107", district: "Raigarh", state: "Chhattisgarh", area: "Pussore / Riverine Agri Belt", lat: 21.7833, lng: 83.3333 },

  // Surguja (Ambikapur)
  "497001": { pincode: "497001", district: "Surguja", state: "Chhattisgarh", area: "Ambikapur HO / Hill Produce Hub", lat: 23.1197, lng: 83.1989 },
  "497116": { pincode: "497116", district: "Surguja", state: "Chhattisgarh", area: "Sitapur / Mainpat Plateau Fruit Cluster", lat: 22.7833, lng: 83.5000 },
  "497117": { pincode: "497117", district: "Surguja", state: "Chhattisgarh", area: "Lakhanpur / Vegetable Valley", lat: 22.9833, lng: 83.0500 },
  "497118": { pincode: "497118", district: "Surguja", state: "Chhattisgarh", area: "Batoli / Spices & Pulses", lat: 22.9500, lng: 83.3667 },

  // Dhamtari
  "493773": { pincode: "493773", district: "Dhamtari", state: "Chhattisgarh", area: "Dhamtari HO / Rice Bowl Capital", lat: 20.7071, lng: 81.5497 },
  "493770": { pincode: "493770", district: "Dhamtari", state: "Chhattisgarh", area: "Kurud / Modern Rice Mills Hub", lat: 20.8267, lng: 81.7167 },
  "493663": { pincode: "493663", district: "Dhamtari", state: "Chhattisgarh", area: "Nagri / Sihawa Forest & Herbal Center", lat: 20.3500, lng: 81.9167 },
  "493776": { pincode: "493776", district: "Dhamtari", state: "Chhattisgarh", area: "Magarlod / Canal Irrigation Belt", lat: 20.6833, lng: 81.8167 },

  // Mahasamund
  "493445": { pincode: "493445", district: "Mahasamund", state: "Chhattisgarh", area: "Mahasamund HO / NH-53 Agri Hub", lat: 21.1097, lng: 82.0964 },
  "493554": { pincode: "493554", district: "Mahasamund", state: "Chhattisgarh", area: "Saraipali / Border Trade Hub", lat: 21.5000, lng: 83.0000 },
  "493555": { pincode: "493555", district: "Mahasamund", state: "Chhattisgarh", area: "Basna / Paddy & Pulses Market", lat: 21.4667, lng: 82.8167 },
  "492109": { pincode: "492109", district: "Mahasamund", state: "Chhattisgarh", area: "Pithora / Forest Produce & Mandi", lat: 21.2667, lng: 82.5167 },
  "493551": { pincode: "493551", district: "Mahasamund", state: "Chhattisgarh", area: "Bagbahara / Chandi Mandi", lat: 21.0500, lng: 82.3833 },

  // Balod
  "491226": { pincode: "491226", district: "Balod", state: "Chhattisgarh", area: "Balod HO / Tandula Basin", lat: 20.7301, lng: 81.2057 },
  "491222": { pincode: "491222", district: "Balod", state: "Chhattisgarh", area: "Gunderdehi / Paddy & Dal Cluster", lat: 20.9400, lng: 81.2900 },
  "491227": { pincode: "491227", district: "Balod", state: "Chhattisgarh", area: "Dondi / Minor Forest Produce", lat: 20.5500, lng: 81.0800 },
  "491228": { pincode: "491228", district: "Balod", state: "Chhattisgarh", area: "Dondi Luhara / Tribal Farmers Collective", lat: 20.7800, lng: 81.0500 },

  // Bemetara
  "491335": { pincode: "491335", district: "Bemetara", state: "Chhattisgarh", area: "Bemetara HO / Pulse & Oilseed Center", lat: 21.7001, lng: 81.5497 },
  "491331": { pincode: "491331", district: "Bemetara", state: "Chhattisgarh", area: "Nawagarh / Gram & Soybean Hub", lat: 21.9000, lng: 81.6000 },
  "491340": { pincode: "491340", district: "Bemetara", state: "Chhattisgarh", area: "Saja / Wheat & Chana Valley", lat: 21.7333, lng: 81.3167 },
  "491332": { pincode: "491332", district: "Bemetara", state: "Chhattisgarh", area: "Berla / Vegetable Cluster", lat: 21.5000, lng: 81.4500 },

  // Janjgir-Champa
  "495668": { pincode: "495668", district: "Janjgir-Champa", state: "Chhattisgarh", area: "Janjgir HO / Canal Network Hub", lat: 22.0125, lng: 82.5714 },
  "495671": { pincode: "495671", district: "Janjgir-Champa", state: "Chhattisgarh", area: "Champa / Agro-Textile & Silk", lat: 22.0400, lng: 82.6600 },
  "495661": { pincode: "495661", district: "Janjgir-Champa", state: "Chhattisgarh", area: "Akaltara / Rice Milling Cluster", lat: 22.0200, lng: 82.4200 },
  "495557": { pincode: "495557", district: "Janjgir-Champa", state: "Chhattisgarh", area: "Pamgarh / Fertile Plain", lat: 21.8800, lng: 82.4500 },

  // Kanker (Uttar Bastar)
  "494334": { pincode: "494334", district: "Kanker (Uttar Bastar)", state: "Chhattisgarh", area: "Kanker HO / Bastar Gateway", lat: 20.2719, lng: 81.4932 },
  "494336": { pincode: "494336", district: "Kanker (Uttar Bastar)", state: "Chhattisgarh", area: "Charama / Custard Apple & Forest Fruits", lat: 20.4500, lng: 81.3800 },
  "494337": { pincode: "494337", district: "Kanker (Uttar Bastar)", state: "Chhattisgarh", area: "Antagarh / Organic Millets", lat: 20.0800, lng: 81.1800 },
  "494670": { pincode: "494670", district: "Kanker (Uttar Bastar)", state: "Chhattisgarh", area: "Bhanupratappur / Forest Timber & Lac", lat: 20.3000, lng: 81.0800 },
  "494665": { pincode: "494665", district: "Kanker (Uttar Bastar)", state: "Chhattisgarh", area: "Pakhanjur / Kanker Agri Hub", lat: 20.0300, lng: 80.6500 },

  // Dantewada (Dakshin Bastar)
  "494449": { pincode: "494449", district: "Dantewada (Dakshin Bastar)", state: "Chhattisgarh", area: "Dantewada HO / Shankani Basin", lat: 18.8932, lng: 81.3524 },
  "494444": { pincode: "494444", district: "Dantewada (Dakshin Bastar)", state: "Chhattisgarh", area: "Geedam / Tribal Produce Junction", lat: 18.9800, lng: 81.4000 },
  "494441": { pincode: "494441", district: "Dantewada (Dakshin Bastar)", state: "Chhattisgarh", area: "Kirandul / Bailadila Hills", lat: 18.6300, lng: 81.2100 },
  "494556": { pincode: "494556", district: "Dantewada (Dakshin Bastar)", state: "Chhattisgarh", area: "Bacheli / Organic Hill Farms", lat: 18.7200, lng: 81.2700 },

  // Sukma
  "494111": { pincode: "494111", district: "Sukma", state: "Chhattisgarh", area: "Sukma HO / Sabari River Basin", lat: 18.2917, lng: 81.6657 },
  "494115": { pincode: "494115", district: "Sukma", state: "Chhattisgarh", area: "Konta / Tri-Junction Border Mandi", lat: 17.8000, lng: 81.3800 },
  "494122": { pincode: "494122", district: "Sukma", state: "Chhattisgarh", area: "Dornapal / Tamarind Hub", lat: 18.1500, lng: 81.5300 },

  // Bijapur
  "494448": { pincode: "494448", district: "Bijapur", state: "Chhattisgarh", area: "Bhopalpatnam / Godavari Confluence", lat: 18.8600, lng: 80.3900 },
  "494446": { pincode: "494446", district: "Bijapur", state: "Chhattisgarh", area: "Bhairamgarh / Forest Produce", lat: 18.9300, lng: 81.0300 },

  // Narayanpur
  "494661": { pincode: "494661", district: "Narayanpur", state: "Chhattisgarh", area: "Narayanpur HO / Abujhmad Foothills", lat: 19.7200, lng: 81.2500 },
  "494662": { pincode: "494662", district: "Narayanpur", state: "Chhattisgarh", area: "Orchha / Wild Organic Honey Hub", lat: 19.5300, lng: 81.1800 },

  // Kabirdham (Kawardha)
  "491995": { pincode: "491995", district: "Kabirdham (Kawardha)", state: "Chhattisgarh", area: "Kawardha HO / Sugarcane Capital", lat: 22.0167, lng: 81.2500 },
  "491993": { pincode: "491993", district: "Kabirdham (Kawardha)", state: "Chhattisgarh", area: "Pandariya / Jaggery Mills Cluster", lat: 22.2300, lng: 81.4100 },
  "491996": { pincode: "491996", district: "Kabirdham (Kawardha)", state: "Chhattisgarh", area: "Bodla / Maikal Hills Millets", lat: 22.1800, lng: 81.1800 },

  // Mungeli
  "495334": { pincode: "495334", district: "Mungeli", state: "Chhattisgarh", area: "Mungeli HO / Agar River Agri Hub", lat: 22.0667, lng: 81.6833 },
  "495335": { pincode: "495335", district: "Mungeli", state: "Chhattisgarh", area: "Lormi / Achanakmar Agro Fringe", lat: 22.2800, lng: 81.7100 },
  "495332": { pincode: "495332", district: "Mungeli", state: "Chhattisgarh", area: "Pathariya / Soybean & Chana", lat: 21.9800, lng: 81.8500 },

  // Gariaband
  "493889": { pincode: "493889", district: "Gariaband", state: "Chhattisgarh", area: "Gariaband HO / Forest & Diamond Belt", lat: 20.9500, lng: 82.0833 },
  "493885": { pincode: "493885", district: "Gariaband", state: "Chhattisgarh", area: "Rajim / Prayag of Chhattisgarh", lat: 20.9600, lng: 81.8800 },
  "493888": { pincode: "493888", district: "Gariaband", state: "Chhattisgarh", area: "Chhura / Tribal Forest Farming", lat: 20.8800, lng: 82.1800 },
  "493890": { pincode: "493890", district: "Gariaband", state: "Chhattisgarh", area: "Mainpur / Medicinal Herbs & Kodo", lat: 20.5800, lng: 82.3800 },

  // Baloda Bazar-Bhatapara
  "493332": { pincode: "493332", district: "Baloda Bazar-Bhatapara", state: "Chhattisgarh", area: "Baloda Bazar HO / Agrarian Hub", lat: 21.6600, lng: 81.9500 },
  "493118": { pincode: "493118", district: "Baloda Bazar-Bhatapara", state: "Chhattisgarh", area: "Bhatapara / Central India Grain Mandi", lat: 21.7300, lng: 81.8200 },
  "493196": { pincode: "493196", district: "Baloda Bazar-Bhatapara", state: "Chhattisgarh", area: "Kasdol / Paddy & Mustard", lat: 21.6100, lng: 82.4300 },
  "493115": { pincode: "493115", district: "Baloda Bazar-Bhatapara", state: "Chhattisgarh", area: "Simga / Shivnath Basin", lat: 21.6300, lng: 81.7000 },

  // Surajpur
  "497229": { pincode: "497229", district: "Surajpur", state: "Chhattisgarh", area: "Surajpur HO / Rihand Basin", lat: 23.2167, lng: 82.8667 },
  "497226": { pincode: "497226", district: "Surajpur", state: "Chhattisgarh", area: "Bishrampur / Organic Veg Hub", lat: 23.2800, lng: 82.9300 },
  "497231": { pincode: "497231", district: "Surajpur", state: "Chhattisgarh", area: "Bhatgaon / Maize & Pulses", lat: 23.4100, lng: 82.9800 },

  // Balrampur-Ramanujganj
  "497119": { pincode: "497119", district: "Balrampur-Ramanujganj", state: "Chhattisgarh", area: "Ramanujganj HO / Kanhar River Hub", lat: 23.6100, lng: 83.6100 },
  "497220": { pincode: "497220", district: "Balrampur-Ramanujganj", state: "Chhattisgarh", area: "Balrampur Town Center", lat: 23.6100, lng: 83.6100 },
  "497115": { pincode: "497115", district: "Balrampur-Ramanujganj", state: "Chhattisgarh", area: "Rajpur / Hill Crops Valley", lat: 23.4300, lng: 83.3300 },
  "497225": { pincode: "497225", district: "Balrampur-Ramanujganj", state: "Chhattisgarh", area: "Wadrafnagar / UP Border Agri Trade", lat: 23.7500, lng: 83.1800 },

  // Koriya
  "497449": { pincode: "497449", district: "Koriya", state: "Chhattisgarh", area: "Baikunthpur HO / Hasdeo Catchment", lat: 23.2500, lng: 82.5500 },
  "497446": { pincode: "497446", district: "Koriya", state: "Chhattisgarh", area: "Sonhat / Hill Spice & Millets", lat: 23.4800, lng: 82.5200 },

  // Jashpur
  "496331": { pincode: "496331", district: "Jashpur", state: "Chhattisgarh", area: "Jashpurnagar HO / Tea & Pear Orchards", lat: 22.8800, lng: 84.1400 },
  "496338": { pincode: "496338", district: "Jashpur", state: "Chhattisgarh", area: "Kunkuri / Cashew & Mango Belt", lat: 22.7500, lng: 83.9500 },
  "496334": { pincode: "496334", district: "Jashpur", state: "Chhattisgarh", area: "Pathalgaon / Tomato City of CG", lat: 22.5600, lng: 83.7000 },
  "496336": { pincode: "496336", district: "Jashpur", state: "Chhattisgarh", area: "Bagicha / Chilli & Spices Plateau", lat: 23.0100, lng: 83.7100 },

  // Gaurella-Pendra-Marwahi
  "495115": { pincode: "495115", district: "Gaurella-Pendra-Marwahi", state: "Chhattisgarh", area: "Pendra / Son River Origin Agro", lat: 22.7500, lng: 81.9167 },
  "495117": { pincode: "495117", district: "Gaurella-Pendra-Marwahi", state: "Chhattisgarh", area: "Gaurella / Forest Herbs & Grains", lat: 22.7300, lng: 81.9000 },
  "495119": { pincode: "495119", district: "Gaurella-Pendra-Marwahi", state: "Chhattisgarh", area: "Marwahi / Minor Forest Produce", lat: 22.9800, lng: 82.0300 },

  // Sakti
  "495689": { pincode: "495689", district: "Sakti", state: "Chhattisgarh", area: "Sakti HO / Rice Milling Center", lat: 22.0289, lng: 82.9592 },
  "495687": { pincode: "495687", district: "Sakti", state: "Chhattisgarh", area: "Baradwar / Agri Terminal", lat: 21.9800, lng: 82.8500 },
  "495695": { pincode: "495695", district: "Sakti", state: "Chhattisgarh", area: "Malkharoda / Mahanadi Canal Belt", lat: 21.8500, lng: 82.9100 },

  // Sarangarh-Bilaigarh
  "496445": { pincode: "496445", district: "Sarangarh-Bilaigarh", state: "Chhattisgarh", area: "Sarangarh HO / Paddy & Tendu Leaf", lat: 21.5833, lng: 83.0833 },
  "493338": { pincode: "493338", district: "Sarangarh-Bilaigarh", state: "Chhattisgarh", area: "Bilaigarh / Riverine Farming Hub", lat: 21.6500, lng: 82.7100 },
  "496118": { pincode: "496118", district: "Sarangarh-Bilaigarh", state: "Chhattisgarh", area: "Baramkela / Odisha Border Corridor", lat: 21.5800, lng: 83.2500 },

  // Khairagarh-Chhuikhadan-Gandai
  "491444": { pincode: "491444", district: "Khairagarh-Chhuikhadan-Gandai", state: "Chhattisgarh", area: "Khairagarh HO / Amner Basin", lat: 21.4167, lng: 80.9833 },
  "491885": { pincode: "491885", district: "Khairagarh-Chhuikhadan-Gandai", state: "Chhattisgarh", area: "Chhuikhadan / Pulses & Maize", lat: 21.5300, lng: 80.9800 },
  "491888": { pincode: "491888", district: "Khairagarh-Chhuikhadan-Gandai", state: "Chhattisgarh", area: "Gandai / Horticultural Farms", lat: 21.6600, lng: 81.0100 },

  // Mohla-Manpur-Ambagarh Chowki
  "491666": { pincode: "491666", district: "Mohla-Manpur-Ambagarh Chowki", state: "Chhattisgarh", area: "Mohla HO / Tribal Agri Collective", lat: 20.6500, lng: 80.7500 },
  "491665": { pincode: "491665", district: "Mohla-Manpur-Ambagarh Chowki", state: "Chhattisgarh", area: "Manpur / Kodo-Kutki Forest Belt", lat: 20.4800, lng: 80.7100 },
  "491668": { pincode: "491668", district: "Mohla-Manpur-Ambagarh Chowki", state: "Chhattisgarh", area: "Ambagarh Chowki / Cotton & Soybean", lat: 20.8800, lng: 80.7100 },

  // Manendragarh-Chirmiri-Bharatpur (MCB)
  "497447": { pincode: "497447", district: "Manendragarh-Chirmiri-Bharatpur (MCB)", state: "Chhattisgarh", area: "Manendragarh HO / MP Border Agri Market", lat: 23.1833, lng: 82.3333 },
  "497442": { pincode: "497442", district: "Manendragarh-Chirmiri-Bharatpur (MCB)", state: "Chhattisgarh", area: "Chirmiri / Forest Products Hub", lat: 23.1800, lng: 82.3500 },
  "497773": { pincode: "497773", district: "Manendragarh-Chirmiri-Bharatpur (MCB)", state: "Chhattisgarh", area: "Bharatpur (Janakpur) / Tribal Millets", lat: 23.7100, lng: 81.8800 },

  // Kondagaon
  "494226": { pincode: "494226", district: "Kondagaon", state: "Chhattisgarh", area: "Kondagaon HO / Bell Metal & Maize Hub", lat: 19.5986, lng: 81.6667 },
  "494230": { pincode: "494230", district: "Kondagaon", state: "Chhattisgarh", area: "Keshkal / Valley Horticulture Hub", lat: 20.0800, lng: 81.5800 },
  "494228": { pincode: "494228", district: "Kondagaon", state: "Chhattisgarh", area: "Makdi / Tamarind & Kodo Center", lat: 19.7800, lng: 81.8100 },
  "494229": { pincode: "494229", district: "Kondagaon", state: "Chhattisgarh", area: "Farasgaon / Cashew & Grains Market", lat: 19.8300, lng: 81.6500 },

  // Border Hubs
  "481001": { pincode: "481001", district: "Balaghat", state: "Madhya Pradesh", area: "Balaghat HO / Rice & Manganese Hub", lat: 21.8100, lng: 80.1800 },
  "481115": { pincode: "481115", district: "Balaghat", state: "Madhya Pradesh", area: "Baihar / Kanha Border Farms", lat: 22.1000, lng: 80.5500 },
  "442605": { pincode: "442605", district: "Gadchiroli", state: "Maharashtra", area: "Gadchiroli HO / Forest Produce Market", lat: 20.1800, lng: 80.0000 },
  "764020": { pincode: "764020", district: "Koraput", state: "Odisha", area: "Koraput HO / Coffee & Millets Plateau", lat: 18.8100, lng: 82.7100 },
  "764055": { pincode: "764055", district: "Koraput", state: "Odisha", area: "Jeypore / Commercial Trade Center", lat: 18.8500, lng: 82.5500 },
  "764059": { pincode: "764059", district: "Nabarangpur", state: "Odisha", area: "Nabarangpur HO / Maize Capital", lat: 19.2300, lng: 82.5500 },
  "507101": { pincode: "507101", district: "Bhadradri Kothagudem", state: "Telangana", area: "Kothagudem HO / Agri Corridor", lat: 17.5500, lng: 80.6100 },
}

/** Synchronously look up PIN code in local master dictionary with regional fallback */
export function lookupPincode(pincode: string): PincodeInfo | null {
  const clean = String(pincode).trim().replace(/[^0-9]/g, "")
  if (!clean || clean.length !== 6) return null
  if (PINCODE_DIRECTORY[clean]) return PINCODE_DIRECTORY[clean]

  // Chhattisgarh postal circle prefix fallback (49xxxx)
  if (clean.startsWith("49")) {
    const prefix = clean.slice(0, 3)
    const lastDigits = parseInt(clean.slice(3), 10) || 100
    const offsetLat = ((lastDigits % 30) - 15) * 0.003
    const offsetLng = (((lastDigits * 7) % 30) - 15) * 0.003

    let base = { district: "Raipur", state: "Chhattisgarh", area: `Postal Circle (${clean})`, lat: 21.2514, lng: 81.6296 }
    if (prefix === "492") base = { district: "Raipur", state: "Chhattisgarh", area: `Raipur Circle (${clean})`, lat: 21.2514, lng: 81.6296 }
    else if (prefix === "491") base = { district: "Durg", state: "Chhattisgarh", area: `Durg-Rajnandgaon Circle (${clean})`, lat: 21.1904, lng: 81.2849 }
    else if (prefix === "493") base = { district: "Baloda Bazar", state: "Chhattisgarh", area: `Baloda Bazar-Mahasamund Circle (${clean})`, lat: 21.4500, lng: 81.8500 }
    else if (prefix === "494") base = { district: "Bastar", state: "Chhattisgarh", area: `Bastar-Jagdalpur Circle (${clean})`, lat: 19.0744, lng: 82.0076 }
    else if (prefix === "495") base = { district: "Bilaspur", state: "Chhattisgarh", area: `Bilaspur-Korba Circle (${clean})`, lat: 22.0796, lng: 82.1391 }
    else if (prefix === "496") base = { district: "Raigarh", state: "Chhattisgarh", area: `Raigarh-Jashpur Circle (${clean})`, lat: 21.8974, lng: 83.3950 }
    else if (prefix === "497") base = { district: "Surguja", state: "Chhattisgarh", area: `Surguja-Ambikapur Circle (${clean})`, lat: 23.1197, lng: 83.1989 }

    return {
      pincode: clean,
      district: base.district,
      state: base.state,
      area: base.area,
      lat: Number((base.lat + offsetLat).toFixed(4)),
      lng: Number((base.lng + offsetLng).toFixed(4)),
    }
  }

  return null
}

/** Search PIN codes by code or area name */
export function searchPincodes(query: string, maxResults = 8): PincodeInfo[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const matches: PincodeInfo[] = []
  for (const info of Object.values(PINCODE_DIRECTORY)) {
    if (
      info.pincode.startsWith(q) ||
      info.area.toLowerCase().includes(q) ||
      info.district.toLowerCase().includes(q)
    ) {
      matches.push(info)
      if (matches.length >= maxResults) break
    }
  }
  return matches
}

/**
 * Asynchronously looks up PIN code:
 * Checks local master dictionary first, then falls back to public Postal API
 */
export async function lookupPincodeAsync(pincode: string): Promise<PincodeInfo | null> {
  const local = lookupPincode(pincode)
  if (local) return local

  const clean = pincode.trim()
  if (!/^\d{6}$/.test(clean)) return null

  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${clean}`)
    if (!res.ok) return null
    const data = await res.json()
    if (Array.isArray(data) && data[0]?.Status === "Success" && data[0]?.PostOffice?.length > 0) {
      const po = data[0].PostOffice[0]
      const district = po.District || ""
      const state = po.State || "Chhattisgarh"
      const coords = DISTRICT_COORDINATES[district] || { lat: 21.25, lng: 81.63 }
      return {
        pincode: clean,
        district,
        state,
        area: `${po.Name}, ${district}`,
        lat: coords.lat,
        lng: coords.lng,
      }
    }
  } catch (err) {
    console.warn(`PIN code geocoding fallback failed for ${clean}:`, err)
  }

  return null
}
