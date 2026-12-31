/** A made-up picture: two colours of the wheel and a disc, different for each [index]. */
export const madeUpPicture = (index: number): string => {
  const hue = (index * 67 + 12) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="hsl(${hue} 45% 32%)"/><path d="M0 240L240 ${40 + ((index * 53) % 160)}V240Z" fill="hsl(${(hue + 40) % 360} 60% 52%)"/><circle cx="${70 + ((index * 41) % 100)}" cy="90" r="${28 + ((index * 17) % 30)}" fill="hsl(${(hue + 180) % 360} 55% 72%)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};

/** A made-up portrait with a hard edge and a bright foot: a cut or a strip of it shows at once. */
export const madeUpPortrait = (index: number): string => {
  const hue = (index * 97 + 200) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><rect width="640" height="640" fill="hsl(${hue} 55% 38%)"/><path d="M90 640C90 400 550 400 550 640Z" fill="hsl(${(hue + 40) % 360} 45% 24%)"/><circle cx="320" cy="250" r="120" fill="hsl(${(hue + 180) % 360} 45% 74%)"/><path d="M0 560H640V640H0Z" fill="hsl(50 100% 88%)"/><rect x="8" y="8" width="624" height="624" fill="none" stroke="hsl(50 100% 60%)" stroke-width="16"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};
