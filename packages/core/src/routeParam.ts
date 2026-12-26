/** A route's param as the router gives it: absent, one value, or every value of a repeated one. */
export type RouteParam = string | readonly string[] | undefined;

/** A route param's value, the first of a repeated one. */
export const firstRouteParam = (param: RouteParam): string | undefined =>
  typeof param === "string" ? param : param?.[0];
