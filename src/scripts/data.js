// Browsers keep the map's data for a day. Each file's address carries a mark of its contents (made in astro.config.mjs), so a visitor
// who comes back after a change gets the new file with the new code, not yesterday's.
export const topo = (f) => `/topo/${f}${__TOPO__[f] ? `?v=${__TOPO__[f]}` : ''}`;
