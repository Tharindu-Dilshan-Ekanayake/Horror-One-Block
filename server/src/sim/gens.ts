/**
 * The world generation versions (worldgen.ts re-exports them). A module of their own, with no imports:
 * the browser reads them without loading the whole generator (that runs in the terrain worker).
 */
/**
 * World generation versions: 1 = worlds made before content phase 7 (they stay exactly as they
 * were); 2 = the finer biomes (meadow, marsh, autumn forest, redwood grove, canyon, glacier) and
 * structures; 3 = villages (content phase 10); 4 = dig sites, disturbed sand and gravel (content
 * phase 12); 5 = autumn crowns (red oaks, golden birches) in the autumn forest (players' asks, 2026-12).
 * New worlds get the latest; a world keeps its version for good.
 */
export const GEN_LATEST = 5
/**
 * The One Block mode's empty world (oneblock.ts): no land at all, the realms neither, and nothing
 * under y = 0 (a fall goes into the void). Kept as a generation "version" so it travels with the
 * world's seed and version everywhere (saves, the room state, the terrain worker, the map).
 */
export const GEN_VOID = 100
/**
 * The islands (plots.ts): six players' plots and the event island in one sea; no caves, ores, structures or
 * realms. Like GEN_VOID it travels as the world's generation "version". (101 and 102 were the flat ground and
 * the valley of the game this one grew out of: none of its worlds are here.) Every generation version from
 * GEN_VOID up is a made world, not natural land.
 */
export const GEN_ISLES = 103
/** the One Block horror's lobby (lobby.ts): only ever made in a browser, no room has it */
export const GEN_LOBBY = 104
/** the world of islands (plots.ts) */
export const isIslesGen = (gen: number | undefined) => gen === GEN_ISLES
/** a made world (One Block's void, the islands): no natural land, villages, realms or gates */
export const isMadeWorld = (gen: number | undefined) => (gen ?? 1) >= GEN_VOID
