import sampleData from "./data/sample-organizations.json"
import type { Organization } from "./types"

export async function getOrganizations(): Promise<Organization[]> {
  try {
    const response = await fetch("/api/organizations", {
      headers: { Accept: "application/json" },
    })
    if (!response.ok) throw new Error("API unavailable")
    return (await response.json()) as Organization[]
  } catch {
    return sampleData as Organization[]
  }
}
