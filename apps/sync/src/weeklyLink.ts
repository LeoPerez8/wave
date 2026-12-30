/** Publish only HTTPS links to named sites, without credentials or session parameters. */
export const weeklyLink = (value: unknown): boolean => {
  if (
    typeof value !== "string" ||
    !/^https:\/\/[^/\\]/.test(value) ||
    /[\s\\\p{Cc}]/u.test(value) ||
    !URL.canParse(value)
  )
    return false;
  const url = new URL(value);
  if (
    url.username ||
    url.password ||
    !/\.[a-z][a-z0-9-]+$/i.test(url.hostname) ||
    /\.(localhost|local|internal|lan)$/i.test(url.hostname)
  )
    return false;
  for (const params of [url.searchParams, new URLSearchParams(url.hash.slice(1))]) {
    for (const key of params.keys()) {
      if (/token|password|secret|session|api[-_]?key|signature|authorization/i.test(key))
        return false;
    }
  }
  return true;
};
