import { BRAZIL_CITIES } from "./brazilCities.generated.ts";
import { foldAccentsAndCase } from "./library.ts";

/** Brazil's states and the Federal District by IBGE's two-letter code, in name order. */
export const BRAZIL_STATES = [
  { code: "AC", name: "Acre" },
  { code: "AL", name: "Alagoas" },
  { code: "AP", name: "Amapá" },
  { code: "AM", name: "Amazonas" },
  { code: "BA", name: "Bahia" },
  { code: "CE", name: "Ceará" },
  { code: "DF", name: "Distrito Federal" },
  { code: "ES", name: "Espírito Santo" },
  { code: "GO", name: "Goiás" },
  { code: "MA", name: "Maranhão" },
  { code: "MT", name: "Mato Grosso" },
  { code: "MS", name: "Mato Grosso do Sul" },
  { code: "MG", name: "Minas Gerais" },
  { code: "PA", name: "Pará" },
  { code: "PB", name: "Paraíba" },
  { code: "PR", name: "Paraná" },
  { code: "PE", name: "Pernambuco" },
  { code: "PI", name: "Piauí" },
  { code: "RJ", name: "Rio de Janeiro" },
  { code: "RN", name: "Rio Grande do Norte" },
  { code: "RS", name: "Rio Grande do Sul" },
  { code: "RO", name: "Rondônia" },
  { code: "RR", name: "Roraima" },
  { code: "SC", name: "Santa Catarina" },
  { code: "SP", name: "São Paulo" },
  { code: "SE", name: "Sergipe" },
  { code: "TO", name: "Tocantins" },
] as const;

export type BrazilState = (typeof BRAZIL_STATES)[number]["code"];

/** The states kept on the phone, comma-separated; unknown codes are dropped. */
export const parseShowStates = (stored: string | null): readonly BrazilState[] => {
  const kept = new Set(stored?.split(","));
  return BRAZIL_STATES.filter((s) => kept.has(s.code)).map((s) => s.code);
};

/** A city's name as the generated list keeps it: no case, accents, apostrophes or hyphens. */
export const brazilCityKey = (city: string): string =>
  foldAccentsAndCase(city.replace(/['’‘`´]/g, "").replace(/[-‐‑]/g, " "));

const isState = (code: string | undefined): code is BrazilState =>
  BRAZIL_STATES.some((s) => s.code === code);

let stateOfCity: Map<string, BrazilState> | undefined;

/** Every city's state, read from the list the first time a city is looked up. */
const citiesRead = (): Map<string, BrazilState> => {
  if (stateOfCity === undefined) {
    stateOfCity = new Map();
    for (const { code } of BRAZIL_STATES)
      for (const city of BRAZIL_CITIES[code].split("|")) stateOfCity.set(city, code);
  }
  return stateOfCity;
};

/**
 * The state of a show's [city]: the one written after it ("Santa Luzia - MG"), else the only
 * state with a city of that name or the one whose capital it is. Undefined when it can't be told.
 */
const brazilStateOf = (city: string): BrazilState | undefined => {
  const written = /[-‐‑–—/,(]\s*([a-z]{2})\s*\)?\s*$/i.exec(city)?.[1]?.toUpperCase();
  return isState(written) ? written : citiesRead().get(brazilCityKey(city));
};

/** Whether [states] narrow the shows of [country]: some are chosen, and it is Brazil. */
export const statesNarrow = (country: string, states: readonly BrazilState[]): boolean =>
  country === "BR" && states.length > 0;

/**
 * Whether [show] is wanted with [states] chosen. With none chosen, outside Brazil, or in a city
 * whose state can't be told, it is.
 */
export const showInStates = (
  show: { readonly country: string; readonly city: string },
  states: readonly BrazilState[],
): boolean => {
  if (!statesNarrow(show.country, states)) return true;
  const state = brazilStateOf(show.city);
  return state === undefined || states.includes(state);
};
