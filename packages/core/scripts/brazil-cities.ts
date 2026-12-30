/**
 * Writes src/brazilCities.generated.ts from IBGE's list of municipalities:
 * `node packages/core/scripts/brazil-cities.ts`.
 *
 * A name in several states is left out, since it can't tell the state, unless one of them has it
 * as its capital. So is one a Federal District region shares, as IBGE lists only Brasília there.
 */
import { writeFileSync } from "node:fs";
import { BRAZIL_STATES, brazilCityKey, type BrazilState } from "../src/brazilStates.ts";

const SOURCE = "https://servicodados.ibge.gov.br/api/v1/localidades/municipios";

/** The capitals whose name another state's city has too. */
const SHARED_CAPITALS: Readonly<Record<string, BrazilState>> = {
  belem: "PA",
  "boa vista": "RR",
  "campo grande": "MS",
  palmas: "TO",
  "rio branco": "AC",
};

/** Federal District regions with the name of a city elsewhere: a show there may be in either. */
const DISTRICT_REGIONS = new Set(["cruzeiro", "guara", "itapoa", "planaltina", "taguatinga"]);

interface Municipality {
  readonly nome: string;
  /** Its microregion is null for the newest municipalities; this region never is. */
  readonly "regiao-imediata": {
    readonly "regiao-intermediaria": { readonly UF: { readonly sigla: BrazilState } };
  };
}

const response = await fetch(SOURCE);
if (!response.ok) throw new Error(`IBGE answered ${response.status}`);
const municipalities = (await response.json()) as readonly Municipality[];

const statesOf = new Map<string, Set<BrazilState>>();
for (const municipality of municipalities) {
  const key = brazilCityKey(municipality.nome);
  const states = statesOf.get(key) ?? new Set();
  statesOf.set(key, states.add(municipality["regiao-imediata"]["regiao-intermediaria"].UF.sigla));
}

const ambiguous = [...statesOf].filter(([, states]) => states.size > 1);
const lines = BRAZIL_STATES.map(({ code }) => {
  const cities = [...statesOf]
    .filter(
      ([key, states]) =>
        !DISTRICT_REGIONS.has(key) &&
        (states.size > 1 ? SHARED_CAPITALS[key] === code : states.has(code)),
    )
    .map(([key]) => key)
    .sort();
  return `  ${code}: ${JSON.stringify(cities.join("|"))},`;
});

writeFileSync(
  new URL("../src/brazilCities.generated.ts", import.meta.url),
  `// Written by scripts/brazil-cities.ts from IBGE's municipalities. Don't edit.
/** Each state's cities by \`brazilCityKey\`, without the names that can't tell the state. */
export const BRAZIL_CITIES = {
${lines.join("\n")}
} as const;
`,
);
console.log(
  `${municipalities.length} municipalities, ${statesOf.size} names, ${ambiguous.length} in several states`,
);
