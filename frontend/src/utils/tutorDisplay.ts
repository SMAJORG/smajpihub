import { Country } from "country-state-city";
const countries = Country.getAllCountries();
export const formatTutorName = (name: string): string => name.trim().split(/\s+/).filter(Boolean).map((part) => {
  if (/^[a-z]\.?$/i.test(part)) return part.replace(/\.$/, "").toUpperCase() + ".";
  if (!/[a-z]/i.test(part)) return part;
  return part.charAt(0).toLocaleUpperCase() + part.slice(1).toLocaleLowerCase();
}).join(" ");
export const getTutorCountryFlag = (countryName?: string): string => {
  if (!countryName) return "";
  const normalized = countryName.trim().toLocaleLowerCase();
  const country = countries.find((item) => item.name.toLocaleLowerCase() === normalized || item.isoCode.toLocaleLowerCase() === normalized);
  return country ? Array.from(country.isoCode.toUpperCase()).map((letter) => String.fromCodePoint(letter.charCodeAt(0) + 127397)).join("") : "";
};
