import type { ReactNode } from "react"

interface CropIconProps {
  crop: string
  size?: number
  className?: string
}

const drawings: Record<string, ReactNode> = {
  paddy: <>
    <path d="M6 22c3-5 6-10 11-16" stroke="#4b8a50" strokeWidth="1.7" />
    <path d="M9 18c-3-1-5-1-6 0 2 2 4 2 6 0ZM12 13c-2-2-4-2-5-1 1 2 3 3 5 1ZM15 9c-1-2-3-3-4-2 1 2 2 3 4 2Z" fill="#6ba45e" stroke="#3d7444" />
    <path d="M16 7c2-1 4-1 5 0-1 2-3 2-5 0ZM14 10c2-1 4 0 4 1-2 1-3 1-4-1ZM12 13c2 0 3 1 3 2-2 1-3 0-3-2Z" fill="#e4b743" stroke="#a87a20" />
    <path d="M5 22c-2-3-2-5-1-7M8 22c0-3 1-5 3-7" fill="#72a85f" stroke="#3d7444" />
  </>,
  rice: <>
    <path d="M4 15h16l-2 6H6l-2-6Z" fill="#dbe7df" stroke="#526d58" />
    <path d="M4 15c1-3 4-4 8-4s7 1 8 4" stroke="#526d58" />
    <ellipse cx="8" cy="9.5" rx="1.1" ry="2" transform="rotate(-35 8 9.5)" fill="#fff8df" stroke="#b7944b" />
    <ellipse cx="12" cy="8" rx="1.1" ry="2" fill="#fff8df" stroke="#b7944b" />
    <ellipse cx="16" cy="9.5" rx="1.1" ry="2" transform="rotate(35 16 9.5)" fill="#fff8df" stroke="#b7944b" />
    <path d="M6 22h12" stroke="#526d58" />
  </>,
  millets: <>
    <path d="M12 22V9M12 11 7 5m5 8L5 9m7 0 5-6m-5 10 7-4" stroke="#4b8a50" strokeWidth="1.7" />
    <path d="M7 5 5 3m2 2 1-3M5 9 3 7m2 2 2-2M17 3l2-1m-2 1 1 2m1 4 2-2m-2 2-2-1" fill="#9c4763" stroke="#81334f" />
    <circle cx="5" cy="4" r=".8" fill="#b65d75" /><circle cx="4" cy="8" r=".8" fill="#b65d75" /><circle cx="18" cy="3" r=".8" fill="#b65d75" /><circle cx="20" cy="8" r=".8" fill="#b65d75" />
    <path d="M9 22c-2-3-3-3-5-3m8 3c1-3 3-4 5-4" fill="#70a55d" stroke="#3f7548" />
  </>,
  maize: <>
    <path d="M12 3c-4 0-6 4-6 9 0 5 2 9 6 9s6-4 6-9c0-5-2-9-6-9Z" fill="#f5c842" stroke="#b6821d" />
    <path d="M9 5v14m3-16v18m3-16v14" stroke="#d19a27" />
    <path d="M6 14c-3-1-4-4-3-7 3 1 5 4 4 7Zm12 1c3-1 4-4 3-7-3 1-5 4-4 7Z" fill="#66a35c" stroke="#3f7648" />
  </>,
  wheat: <>
    <path d="M7 22 17 3" stroke="#4b8a50" strokeWidth="1.7" />
    <path d="M15 7c-2-1-3-3-2-4 2 0 3 2 2 4Zm-2 4c-2-1-3-3-2-4 2 0 3 2 2 4Zm-2 4c-2-1-3-3-2-4 2 0 3 2 2 4Zm-2 4c-2-1-3-3-2-4 2 0 3 2 2 4Z" fill="#e6bf54" stroke="#a77d27" />
    <path d="M16 6c2-1 3-3 2-4-2 0-3 2-2 4Zm-2 4c2-1 3-3 2-4-2 0-3 2-2 4Zm-2 4c2-1 3-3 2-4-2 0-3 2-2 4Z" fill="#f0d276" stroke="#a77d27" />
    <path d="M7 22c-2-3-3-4-5-4m5 4c0-3 1-5 3-7" fill="#70a55d" stroke="#3f7548" />
  </>,
  vegetables: <>
    <path d="M3 13h18l-2 8H5l-2-8Z" fill="#d9b77f" stroke="#8b6743" />
    <path d="M6 13 5 8c0-2 2-3 3-1l2 6m1 0 1-7c0-2 3-2 3 0v7m1 0 2-5c1-2 3-1 2 1l-1 4" fill="#79b86c" stroke="#477d4d" />
    <path d="M8 11c-2-2-2-4 0-5 2 1 2 3 0 5Zm7-3c-1-2 0-4 2-4 1 2 0 4-2 4Z" fill="#5f9f58" stroke="#477d4d" />
    <circle cx="8" cy="17" r="1.5" fill="#d84d3f" stroke="#a8342c" /><circle cx="12" cy="17" r="1.5" fill="#f2a52e" stroke="#bd721b" /><circle cx="16" cy="17" r="1.5" fill="#d84d3f" stroke="#a8342c" />
  </>,
  soybean: <>
    <path d="M4 16c2-7 7-11 14-10 2 1 2 3 2 5-1 6-6 9-12 8-3 0-5-1-4-3Z" fill="#80b95d" stroke="#3f7842" />
    <circle cx="9" cy="14" r="1.7" fill="#efc85a" stroke="#9a7627" /><circle cx="13" cy="11" r="1.7" fill="#efc85a" stroke="#9a7627" /><circle cx="16" cy="9" r="1.4" fill="#efc85a" stroke="#9a7627" />
    <path d="M4 16c-1 1-2 2-3 2m17-12 2-2" stroke="#3f7842" />
  </>,
  oilseeds: <>
    <path d="M6 21c1-5 3-9 7-12m-4 8-4-2m7-3 4 1" fill="#70a55d" stroke="#3f7548" />
    <circle cx="17" cy="6" r="2" fill="#a45f42" stroke="#805039" /><circle cx="17" cy="6" r="4" fill="#f3bd35" stroke="#c98c22" />
    <path d="M17 2v1m0 6v1m-4-4h1m6 0h1m-7-3 1 1m5 5 1 1m0-7-1 1m-5 5-1 1" stroke="#e7a92b" />
    <path d="M3 20c2-3 5-3 7-1-1 3-4 4-7 1Z" fill="#d5aa69" stroke="#8e6841" />
    <circle cx="5" cy="20" r=".65" fill="#72503a" /><circle cx="7" cy="20" r=".65" fill="#72503a" />
  </>,
  pulses: <>
    <path d="M4 16c2-6 7-9 14-8 2 1 2 3 1 5-2 5-7 7-13 6-2 0-3-1-2-3Z" fill="#77a85a" stroke="#477440" />
    <ellipse cx="9" cy="14" rx="1.2" ry="1.7" fill="#c98745" stroke="#8a5b31" transform="rotate(35 9 14)" />
    <ellipse cx="13" cy="11" rx="1.2" ry="1.7" fill="#a6bd58" stroke="#657c38" transform="rotate(35 13 11)" />
    <ellipse cx="16.5" cy="10" rx="1.1" ry="1.5" fill="#e4c14f" stroke="#967a2b" transform="rotate(35 16.5 10)" />
    <path d="M4 16 2 18m17-10 2-2" stroke="#477440" />
  </>,
  lac: <>
    <path d="M3 19c5-3 10-7 17-13m-9 8-3-4m7 0-1-4m-1 10 4 1" stroke="#76543b" strokeWidth="1.8" />
    <path d="M6 11c-3-2-3-4-1-6 3 1 4 3 1 6Zm8-5c-1-3 0-5 3-5 1 3 0 5-3 5Zm3 10c2-3 4-3 6-1-1 3-3 4-6 1Z" fill="#6eaa61" stroke="#477d4d" />
    <circle cx="11" cy="13" r="1.6" fill="#d34436" stroke="#9e2d27" /><circle cx="14" cy="11" r="1.6" fill="#d34436" stroke="#9e2d27" /><circle cx="16" cy="14" r="1.6" fill="#d34436" stroke="#9e2d27" />
    <ellipse cx="13.5" cy="15.5" rx="1.5" ry=".9" fill="#443a35" stroke="#302a27" /><path d="m12 15-1-1m2 2-1 1m3-2 1-1m-1 2 1 1" stroke="#302a27" />
  </>,
  tamarind: <>
    <path d="M4 13c2-5 5-7 8-6 2 1 2 3 4 4 2 1 4 0 5 2-2 4-5 6-8 5-3-1-4-3-6-3-1 0-2 0-3-2Z" fill="#925329" stroke="#60391f" />
    <path d="M7 12c2-3 4-4 6-3m-1 3c2-1 3 0 4 1m-4 2c2-1 3 0 4 1" stroke="#edbd67" strokeWidth="1.7" />
    <ellipse cx="10" cy="12" rx="1.2" ry="1.6" fill="#553426" stroke="#38251e" transform="rotate(35 10 12)" />
    <ellipse cx="14" cy="15" rx="1.2" ry="1.6" fill="#553426" stroke="#38251e" transform="rotate(35 14 15)" />
  </>,
}

const cropKeys: Record<string, string> = {
  paddy: "paddy", rice: "rice", "paddy / rice": "paddy", millet: "millets", millets: "millets",
  ragi: "millets", bajra: "millets", maize: "maize", corn: "maize", wheat: "wheat",
  vegetable: "vegetables", vegetables: "vegetables", soybean: "soybean", soybeans: "soybean",
  oilseed: "oilseeds", oilseeds: "oilseeds", pulses: "pulses", pulse: "pulses", dal: "pulses",
  lac: "lac", tamarind: "tamarind",
}

export default function CropIcon({ crop, size = 16, className = "" }: CropIconProps) {
  const normalized = crop.trim().toLowerCase()
  const key =
    cropKeys[normalized] ??
    (normalized.includes("paddy")
      ? "paddy"
      : normalized.includes("rice")
        ? "rice"
        : /millet|ragi|bajra|kodo|kutki/.test(normalized)
          ? "millets"
          : /mustard|groundnut|sesame|sunflower|oilseed|til/.test(normalized)
            ? "oilseeds"
            : /pulse|dal|chana|gram|chickpea|arhar|urad|moong/.test(normalized)
              ? "pulses"
              : /vegetable|tomato|chili|brinjal|okra|ladyfinger|onion|potato/.test(normalized)
                ? "vegetables"
                : normalized.includes("soybean")
                  ? "soybean"
                  : normalized.includes("tamarind")
                    ? "tamarind"
                    : normalized.includes("lac")
                      ? "lac"
                      : undefined)
  const drawing = key ? drawings[key] : <>
    <path d="M12 21V9m0 4c-4 0-6-2-6-5 4 0 6 2 6 5Zm0-2c0-4 2-6 6-6 0 4-2 6-6 6Z" />
  </>

  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="#526253"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-label={crop}
      aria-hidden="true"
      focusable="false"
    >
      {drawing}
    </svg>
  )
}
