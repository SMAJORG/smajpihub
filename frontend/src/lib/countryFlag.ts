import { Country } from "country-state-city";

const COUNTRY_ALIASES: Record<string, string> = {
  uae: "AE",
  usa: "US",
  uk: "GB",
  "ivory coast": "CI",
  "côte d'ivoire": "CI",
  "south korea": "KR",
  "north korea": "KP",
  "russia": "RU",
  "türkiye": "TR",
};

export const getCountryFlag = (country?: string): string => {
  const value = country?.trim();
  if (!value) return "";

  const code = /^[a-z]{2}$/i.test(value)
    ? value.toUpperCase()
    : COUNTRY_ALIASES[value.toLowerCase()];

  const countryData = code
    ? Country.getCountryByCode(code)
    : Country.getAllCountries().find(item => item.name.toLowerCase() === value.toLowerCase());

  return countryData?.flag || "";
};
