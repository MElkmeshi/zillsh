// Helpers both fake providers use (T-109).

// The time as both providers write it: 2026-12-18T09:30:00Z.
export const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

// A request body as a JSON object, or null.
export function parseObject(body) {
  try {
    const value = JSON.parse(body);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

// A positive whole number from a query value, or null.
export const positive = (value) => (/^[1-9][0-9]{0,8}$/.test(value ?? '') ? Number(value) : null);

// The route a request takes, with an id in the path as {id}: "GET /servers/{id}".
export function route(method, path, collections) {
  const [, collection, id, rest] = path.split('/');
  if (collections.includes(collection) && id && rest === undefined) return [`${method} /${collection}/{id}`, id];
  return [`${method} ${path}`, null];
}
