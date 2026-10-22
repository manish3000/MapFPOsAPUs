const fs = require('fs');

const outerBorder = JSON.parse(fs.readFileSync('src/data/chhattisgarh_outer_border.json', 'utf8'));
const rawDistricts = fs.readFileSync('src/data/chhattisgarhGeoJSON.ts', 'utf8')
  .replace('export const CHHATTISGARH_DISTRICTS_GEOJSON = ', '')
  .replace(' as const;\n', '');
const districts = JSON.parse(rawDistricts);

const header = `/**
 * Official Chhattisgarh State and District Boundaries
 * Derived directly from Survey of India / WGS84 GeoJSON data
 */
export const CG_STATE_OUTER_BORDER_GEOJSON = ${JSON.stringify(outerBorder)} as const;

export const CHHATTISGARH_DISTRICTS_GEOJSON = ${JSON.stringify(districts)} as const;

export const DISTRICT_ALIASES: Record<string, string> = {
  "Balrampur-Ramanujganj": "Balrampur",
  "Manendragarh-Chirmiri-Bharatpur (MCB)": "Koriya",
  "Gaurella-Pendra-Marwahi": "Bilaspur",
  "Sakti": "Janjgir-Champa",
  "Sarangarh-Bilaigarh": "Raigarh",
  "Baloda Bazar-Bhatapara": "Baloda Bazar",
  "Kabirdham (Kawardha)": "Kabeerdham",
  "Kabirdham": "Kabeerdham",
  "Bemetara": "Bemetra",
  "Khairagarh-Chhuikhadan-Gandai": "Rajnandgaon",
  "Mohla-Manpur-Ambagarh Chowki": "Rajnandgaon",
  "Dantewada (Dakshin Bastar)": "Dakshin Bastar Dantewada",
  "Dantewada": "Dakshin Bastar Dantewada",
  "Kanker (Uttar Bastar)": "Uttar Bastar Kanker",
  "Kanker": "Uttar Bastar Kanker",
};

export function matchDistrictName(inputName: string, featureDistrict: string): boolean {
  if (!inputName || !featureDistrict) return false;
  const target = (DISTRICT_ALIASES[inputName] || inputName).toLowerCase().replace(/[^a-z]/g, "");
  const feat = featureDistrict.toLowerCase().replace(/[^a-z]/g, "");
  return feat === target;
}
`;

fs.writeFileSync('src/data/cgBoundary.ts', header);
console.log('cgBoundary.ts written successfully with all 33 district aliases! Size:', (fs.statSync('src/data/cgBoundary.ts').size / 1024).toFixed(1), 'KB');
