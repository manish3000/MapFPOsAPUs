"""Shared canonical commodity names for crop and raw-material matching."""
import re
import unicodedata


ALIASES = {
    "rice": ["rice", "rice paddy", "paddy", "paddy rice", "dhan", "dhaan", "धान", "धान चावल", "चावल"],
    "wheat": ["wheat", "gehun", "gehu", "गेहूं", "गेंहू", "गहूँ"],
    "maize": ["maize", "corn", "makka", "makai", "मक्का", "भुट्टा"],
    "chickpea": ["chickpea", "chick peas", "chana", "gram", "bengal gram", "desi chana", "चना", "चना दाल"],
    "pigeon_pea": ["pigeon pea", "pigeonpeas", "arhar", "arahar", "toor", "tur", "तुअर", "तूर", "अरहर"],
    "lentil": ["lentil", "masoor", "red lentil", "मसूर", "मसूर दाल"],
    "green_gram": ["green gram", "mung", "moong", "mung bean", "मूंग", "मूंग दाल"],
    "black_gram": ["black gram", "urad", "urid", "उड़द", "उरद"],
    "mustard": ["mustard", "sarson", "rai", "राई", "सरसों"],
    "soybean": ["soybean", "soyabean", "soya bean", "soy", "सोयाबीन"],
    "groundnut": ["groundnut", "peanut", "मूंगफली"],
    "finger_millet": ["finger millet", "ragi", "mandua", "nachni", "मंडुआ", "रागी"],
    "pearl_millet": ["pearl millet", "bajra", "बाजरा"],
    "sorghum": ["sorghum", "jowar", "ज्वार"],
    "kodo_millet": ["kodo", "kodo millet", "कोदो"],
    "little_millet": ["little millet", "kutki", "कुटकी"],
    "foxtail_millet": ["foxtail millet", "kangni", "कंगनी"],
    "potato": ["potato", "aloo", "आलू"],
    "tomato": ["tomato", "tamatar", "टमाटर"],
    "onion": ["onion", "pyaz", "pyaaz", "प्याज"],
    "chilli": ["chilli", "chili", "green chilli", "mirch", "mirchi", "मिर्च"],
    "turmeric": ["turmeric", "haldi", "हल्दी"],
    "ginger": ["ginger", "adrak", "अदरक"],
    "garlic": ["garlic", "lehsun", "lahsun", "लहसुन"],
    "sugarcane": ["sugarcane", "sugar cane", "ganna", "गन्ना"],
    "cotton": ["cotton", "kapas", "कपास"],
}


def _key(value: str) -> str:
    value = unicodedata.normalize("NFKD", value.casefold())
    value = "".join(char for char in value if not unicodedata.category(char).startswith("M"))
    return re.sub(r"\s+", " ", re.sub(r"[^\w]+", " ", value, flags=re.UNICODE)).strip()


ALIAS_TO_CANONICAL = {
    _key(alias): canonical
    for canonical, aliases in ALIASES.items()
    for alias in [canonical.replace("_", " "), *aliases]
}


def canonical_commodity(value) -> str:
    key = _key(str(value or ""))
    if not key:
        return ""
    if key in ALIAS_TO_CANONICAL:
        return ALIAS_TO_CANONICAL[key]

    # Tolerate common one-character misspellings in longer commodity names.
    if len(key) >= 5:
        best = None
        for alias, canonical in ALIAS_TO_CANONICAL.items():
            if len(alias) < 5 or abs(len(alias) - len(key)) > 1:
                continue
            previous = list(range(len(alias) + 1))
            for row, char in enumerate(key, 1):
                current = [row]
                for col, alias_char in enumerate(alias, 1):
                    current.append(min(current[-1] + 1, previous[col] + 1, previous[col - 1] + (char != alias_char)))
                previous = current
            distance = previous[-1]
            if distance <= 1 and (best is None or distance < best[0]):
                best = (distance, canonical)
        if best:
            return best[1]
    return key.replace(" ", "_")


def canonical_commodities(values) -> list[str]:
    result = []
    for value in values or []:
        for part in re.split(r"[;,/|]+", str(value or "")):
            canonical = canonical_commodity(part)
            if canonical and canonical not in result:
                result.append(canonical)
    return result
