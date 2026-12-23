/** A made-up picture: two colours of the wheel and a disc, different for each [index]. */
export const madeUpPicture = (index: number): string => {
  const hue = (index * 67 + 12) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="hsl(${hue} 45% 32%)"/><path d="M0 240L240 ${40 + ((index * 53) % 160)}V240Z" fill="hsl(${(hue + 40) % 360} 60% 52%)"/><circle cx="${70 + ((index * 41) % 100)}" cy="90" r="${28 + ((index * 17) % 30)}" fill="hsl(${(hue + 180) % 360} 55% 72%)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};
