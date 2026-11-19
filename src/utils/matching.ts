import { haversineKm } from "./distance"
import type { MarkerItem, MatchResult } from "../types"

export function sharedCrops(a: MarkerItem, b: MarkerItem): string[] {
  return a.crops.filter((c: string) => b.crops.includes(c))
}

/** Composite match score 0-100 between an FPO and an APU */
export function matchScore(primary: MarkerItem, candidate: MarkerItem): number {
  if (primary.type === candidate.type) return 0

  // 1. Crop compatibility (45%)
  const shared = sharedCrops(primary, candidate)
  const cropScore =
    shared.length > 0
      ? (shared.length / Math.max(primary.crops.length, candidate.crops.length)) * 100
      : 0

  // 2. Proximity (35%) — decays over 300 km
  const hasCoordinates = typeof primary.y === "number" && typeof primary.x === "number" && typeof candidate.y === "number" && typeof candidate.x === "number"
  const dist = hasCoordinates ? haversineKm(primary.y as number, primary.x as number, candidate.y as number, candidate.x as number) : null
  const distScore = dist === null ? 0 : Math.max(0, 100 - (dist / 300) * 100)

  // 3. Supply–demand capacity match (20%)
  const supply =
    primary.type === "fpo"
      ? (primary.production ?? 0)
      : (candidate.production ?? 0)
  const demand =
    primary.type === "apu"
      ? (primary.capacity ?? 0)
      : (candidate.capacity ?? 0)
  const capacityScore =
    demand > 0 && supply > 0
      ? Math.min(100, (Math.min(supply, demand) / Math.max(supply, demand)) * 100)
      : 50

  return Math.round(cropScore * 0.45 + distScore * 0.35 + capacityScore * 0.2)
}

export function findMatches(
  primary: MarkerItem,
  all: MarkerItem[],
  sortBy: "score" | "distance" | "name" = "score",
): MatchResult[] {
  return all
    .filter((m) => m.type !== primary.type && m.id !== primary.id)
    .map((m) => ({
      marker: m,
      score: matchScore(primary, m),
      distanceKm: typeof primary.y === "number" && typeof primary.x === "number" && typeof m.y === "number" && typeof m.x === "number"
        ? haversineKm(primary.y, primary.x, m.y, m.x)
        : Number.POSITIVE_INFINITY,
      sharedCrops: sharedCrops(primary, m),
    }))
    .sort((a, b) => {
      if (sortBy === "distance") return a.distanceKm - b.distanceKm
      if (sortBy === "name") return a.marker.name.localeCompare(b.marker.name)
      return b.score - a.score
    })
}
