/**
 * Removes every trailing `/` from a string. A linear scan rather than a regex
 * like `/\/+$/`, which has a ReDoS surface on long runs of slashes.
 */
export function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end--;
  }
  return end === value.length ? value : value.slice(0, end);
}
