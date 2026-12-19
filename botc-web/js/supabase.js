/**
 * Database connection module for Blood on the Clocktower stats
 *
 * Connects directly to Supabase PostgREST via native fetch() (zero external SDK
 * downloads) with session-level stale-while-revalidate caching and in-flight
 * request deduplication for fast navigation on GitHub Pages.
 * Falls back to lazy-loaded demo data when Supabase is not configured.
 */

import SITE_CONFIG from './site-config.js?v=2026-12-13';

// ==========================================
// DEMO MODE DETECTION
// ==========================================
const IS_DEMO = !SITE_CONFIG.supabaseUrl || SITE_CONFIG.supabaseUrl === 'YOUR_SUPABASE_URL';

/**
 * Check if the site is running in demo mode.
 */
export function isDemoMode() {
    return IS_DEMO;
}

let demoGamesPromise = null;
async function loadDemoGames() {
    if (!demoGamesPromise) {
        demoGamesPromise = import('./demo-data.js').then(mod => mod.DEMO_GAMES || []);
    }
    return demoGamesPromise;
}

// ==========================================
// LIGHTWEIGHT NATIVE-FETCH POSTGREST CLIENT
// ==========================================
let supabase = null;
let pageUnloading = false;

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => { pageUnloading = true; });
    window.addEventListener('beforeunload', () => { pageUnloading = true; });
    window.addEventListener('pageshow', () => { pageUnloading = false; });
}

export function isAbortError(error) {
    if (!error) return false;
    if (error.name === 'AbortError') return true;
    const msg = typeof error.message === 'string' ? error.message : '';
    return /operation was aborted|the user aborted a request|aborted/i.test(msg);
}

export function isNavigationAbort(error) {
    if (!error) return false;
    return Boolean(error.isNavigationAbort || (pageUnloading && isAbortError(error)));
}

function delayMs(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function buildBaseUrl(url) {
    return String(url || '').replace(/\/+$/, '');
}

function createPostgrestQuery(baseUrl, apiKey, table) {
    const state = {
        method: 'GET',
        selectCols: null,
        filters: [],
        orders: [],
        limitVal: null,
        rangeVal: null,
        body: null,
        isSingle: false,
    };

    const builder = {
        select(cols = '*') {
            state.selectCols = cols;
            return builder;
        },
        order(column, { ascending = true } = {}) {
            state.orders.push(`${column}.${ascending ? 'asc' : 'desc'}`);
            return builder;
        },
        range(start, end) {
            state.rangeVal = [start, end];
            return builder;
        },
        limit(count) {
            state.limitVal = count;
            return builder;
        },
        eq(column, value) {
            state.filters.push([column, `eq.${value}`]);
            return builder;
        },
        or(expr) {
            state.filters.push(['or', `(${expr})`]);
            return builder;
        },
        insert(payload) {
            state.method = 'POST';
            state.body = payload;
            return builder;
        },
        update(payload) {
            state.method = 'PATCH';
            state.body = payload;
            return builder;
        },
        delete() {
            state.method = 'DELETE';
            return builder;
        },
        single() {
            state.isSingle = true;
            return builder;
        },
        then(resolve, reject) {
            return execute().then(resolve, reject);
        },
    };

    async function execute() {
        const params = new URLSearchParams();
        if (state.selectCols) params.set('select', state.selectCols);
        for (const [k, v] of state.filters) params.append(k, v);
        if (state.orders.length) params.set('order', state.orders.join(','));
        if (state.rangeVal) {
            const [start, end] = state.rangeVal;
            params.set('offset', String(start));
            params.set('limit', String(Math.max(0, end - start + 1)));
        } else if (state.limitVal !== null) {
            params.set('limit', String(state.limitVal));
        }

        const qs = params.toString();
        const url = `${baseUrl}/rest/v1/${encodeURIComponent(table)}${qs ? `?${qs}` : ''}`;

        const headers = {
            apikey: apiKey,
            Authorization: `Bearer ${apiKey}`,
            Accept: state.isSingle ? 'application/vnd.pgrst.object+json' : 'application/json',
        };

        const prefer = [];
        if (state.method === 'POST' || state.method === 'PATCH') {
            headers['Content-Type'] = 'application/json';
            prefer.push(state.selectCols ? 'return=representation' : 'return=minimal');
        }
        if (prefer.length) headers.Prefer = prefer.join(',');

        const retryDelays = state.method === 'GET' ? [250, 600] : [];
        let lastError = null;

        for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
            try {
                const response = await fetch(url, {
                    method: state.method,
                    headers,
                    body: state.body !== null ? JSON.stringify(state.body) : undefined,
                });

                const text = await response.text();
                let parsed = null;
                if (text) {
                    try { parsed = JSON.parse(text); } catch { parsed = text; }
                }

                if (!response.ok) {
                    const err = (parsed && typeof parsed === 'object')
                        ? parsed
                        : { message: typeof parsed === 'string' && parsed ? parsed : `HTTP ${response.status}` };
                    return { data: null, error: err };
                }

                return { data: parsed, error: null };
            } catch (error) {
                lastError = error;
                if (isAbortError(error)) {
                    if (pageUnloading) {
                        error.isNavigationAbort = true;
                        return { data: null, error };
                    }
                    if (attempt < retryDelays.length) {
                        await delayMs(retryDelays[attempt]);
                        if (pageUnloading) {
                            error.isNavigationAbort = true;
                            return { data: null, error };
                        }
                        continue;
                    }
                }
                return { data: null, error };
            }
        }

        return { data: null, error: lastError };
    }

    return builder;
}

export function createRestClient(url, apiKey) {
    const baseUrl = buildBaseUrl(url);
    return {
        from(table) {
            return createPostgrestQuery(baseUrl, apiKey, table);
        },
        async rpc(fnName, params = {}) {
            const endpoint = `${baseUrl}/rest/v1/rpc/${encodeURIComponent(fnName)}`;
            try {
                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: {
                        apikey: apiKey,
                        Authorization: `Bearer ${apiKey}`,
                        'Content-Type': 'application/json',
                        Accept: 'application/json',
                    },
                    body: JSON.stringify(params),
                });
                const text = await response.text();
                let parsed = null;
                if (text) {
                    try { parsed = JSON.parse(text); } catch { parsed = text; }
                }
                if (!response.ok) {
                    const err = (parsed && typeof parsed === 'object')
                        ? parsed
                        : { message: typeof parsed === 'string' && parsed ? parsed : `HTTP ${response.status}` };
                    return { data: null, error: err };
                }
                return { data: parsed, error: null };
            } catch (error) {
                return { data: null, error };
            }
        },
    };
}

async function initSupabase() {
    if (IS_DEMO) return null;
    if (supabase) return supabase;
    supabase = createRestClient(SITE_CONFIG.supabaseUrl, SITE_CONFIG.supabaseAnonKey);
    return supabase;
}

// ==========================================
// SESSION CACHE & IN-FLIGHT DEDUPLICATION
// ==========================================
const CACHE_PREFIX = `botc_cache_v2:${buildBaseUrl(SITE_CONFIG.supabaseUrl)}:`;
const GAMES_CACHE_KEY = `${CACHE_PREFIX}games`;
const SCRIPTS_CACHE_KEY = `${CACHE_PREFIX}scripts`;
const CACHE_SOFT_TTL_MS = 15_000;   // Skip background revalidation if fetched within 15s
const CACHE_MAX_AGE_MS = 300_000;   // Serve cached data immediately up to 5m, revalidate in background

const memoryCache = {
    games: null,
    scripts: null,
};
let inflightGames = null;
let inflightScripts = null;
let revalidatingGames = false;
let revalidatingScripts = false;

function readSessionCache(key, memKey) {
    const now = Date.now();
    const mem = memoryCache[memKey];
    if (mem && (now - mem.ts) < CACHE_MAX_AGE_MS) {
        return mem;
    }
    try {
        if (typeof sessionStorage === 'undefined') return null;
        const raw = sessionStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.data) || typeof parsed.ts !== 'number') return null;
        if ((now - parsed.ts) >= CACHE_MAX_AGE_MS) return null;
        memoryCache[memKey] = parsed;
        return parsed;
    } catch {
        return null;
    }
}

function writeSessionCache(key, memKey, data) {
    const entry = { ts: Date.now(), data };
    memoryCache[memKey] = entry;
    try {
        if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem(key, JSON.stringify(entry));
        }
    } catch {
        // Ignore quota or privacy-mode storage errors
    }
}

export function invalidateDataCache() {
    memoryCache.games = null;
    memoryCache.scripts = null;
    try {
        if (typeof sessionStorage !== 'undefined') {
            sessionStorage.removeItem(GAMES_CACHE_KEY);
            sessionStorage.removeItem(SCRIPTS_CACHE_KEY);
        }
    } catch {
        // Ignore storage errors
    }
}

function dataSignature(kind, list) {
    if (!Array.isArray(list)) return '';
    if (kind === 'games') {
        const last = list[list.length - 1];
        return `${list.length}:${last?.game_id ?? ''}:${last?.date ?? ''}:${JSON.stringify(last?.players?.length ?? 0)}`;
    }
    return `${list.length}:${list.map(s => `${s.name}:${s.category}:${s.is_chaotic ? 1 : 0}`).join('|')}`;
}

function dispatchDataUpdated(kind, data) {
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('botc:data-refreshed', { detail: { kind, data } }));
    }
}

// ==========================================
// DATA ACCESS FUNCTIONS
// ==========================================

/**
 * Fetch all games from the database.
 * Returns demo data when Supabase is not configured.
 * Uses session cache + background revalidation for instant page navigation.
 * @returns {Promise<Array>} Array of game objects
 */
export async function fetchGames() {
    const opts = arguments[0] || {};
    if (IS_DEMO) {
        return loadDemoGames();
    }

    const useCache = !opts.force && typeof readSessionCache === 'function';
    if (useCache) {
        const cached = readSessionCache(GAMES_CACHE_KEY, 'games');
        if (cached) {
            if ((Date.now() - cached.ts) >= CACHE_SOFT_TTL_MS && !revalidatingGames) {
                revalidatingGames = true;
                const prevSig = dataSignature('games', cached.data);
                fetchGames({ force: true })
                    .then(fresh => {
                        if (dataSignature('games', fresh) !== prevSig) {
                            dispatchDataUpdated('games', fresh);
                        }
                    })
                    .catch(() => {})
                    .finally(() => { revalidatingGames = false; });
            }
            return cached.data;
        }
        if (inflightGames) return inflightGames;
    }

    const loadTask = (async () => {
        await initSupabase();
        const data = [];
        const pageSize = 500;
        for (let offset = 0; ; offset += pageSize) {
            const { data: page, error } = await supabase
                .from('games')
                .select('game_id,date,players,winning_team,game_mode,story_teller,modifiers')
                .order('game_id', { ascending: true })
                .range(offset, offset + pageSize - 1);
            if (error) {
                if (!(typeof isNavigationAbort === 'function' && isNavigationAbort(error))) {
                    console.error('Error fetching games:', error);
                }
                throw error;
            }
            if (!Array.isArray(page)) {
                throw new Error('Unexpected response format while loading games');
            }
            data.push(...page);
            if (page.length < pageSize) break;
        }

        const mapped = data.map(game => ({
            game_id: game.game_id,
            date: game.date,
            players: game.players,
            winning_team: game.winning_team,
            game_mode: game.game_mode,
            story_teller: game.story_teller,
            modifiers: game.modifiers || null
        }));

        if (typeof writeSessionCache === 'function') {
            writeSessionCache(GAMES_CACHE_KEY, 'games', mapped);
        }
        return mapped;
    })();

    if (useCache) {
        inflightGames = loadTask;
        try {
            return await loadTask;
        } finally {
            inflightGames = null;
        }
    }
    return loadTask;
}

/**
 * Validate an access code using secure RPC function.
 * @param {string} code - The confirmation code to validate
 * @returns {Promise<boolean>} True if code is valid
 */
export async function validateAccessCode(code) {
    if (IS_DEMO) return false;

    await initSupabase();
    const { data, error } = await supabase
        .rpc('validate_access_code', { input_code: code });

    if (error) {
        console.error('Error validating code:', error);
        return false;
    }

    return data && data.length > 0 && data[0].is_valid === true;
}

/**
 * Submit a new game.
 * @param {Object} gameData - The game data to submit
 * @param {string} code - The confirmation code
 * @returns {Promise<Object>} The inserted game record
 */
export async function submitGame(gameData, code) {
    if (IS_DEMO) throw new Error('Demo mode: Configure Supabase in site-config.js to add games.');

    // Validate code first
    const isValid = await validateAccessCode(code);
    if (!isValid) {
        throw new Error('Invalid confirmation code');
    }

    await initSupabase();

    // Another user can submit between reading the last ID and inserting.
    // Retry a game_id conflict with a fresh ID; other errors are surfaced.
    for (let attempt = 0; attempt < 3; attempt++) {
        const { data: maxGame, error: maxGameError } = await supabase
            .from('games')
            .select('game_id')
            .order('game_id', { ascending: false })
            .limit(1);
        if (maxGameError) throw maxGameError;

        const nextId = (maxGame && maxGame.length > 0) ? maxGame[0].game_id + 1 : 1;
        const { data, error } = await supabase
            .from('games')
            .insert({
                game_id: nextId,
                date: new Date().toISOString(),
                players: gameData.players,
                winning_team: gameData.winning_team,
                game_mode: gameData.game_mode,
                story_teller: gameData.story_teller,
                modifiers: gameData.modifiers
            })
            .select()
            .single();
        if (!error) {
            if (typeof invalidateDataCache === 'function') invalidateDataCache();
            return data;
        }
        if (error.code !== '23505' || !/game_id/i.test(`${error.message || ''} ${error.details || ''}`) || attempt === 2) {
            console.error('Error submitting game:', error);
            throw error;
        }
    }
}

/**
 * Get the stored confirmation code from localStorage.
 * @returns {string|null} The stored code or null
 */
export function getStoredCode() {
    return localStorage.getItem('botc_access_code');
}

/**
 * Store a confirmation code in localStorage.
 * @param {string} code - The code to store
 */
export function storeCode(code) {
    localStorage.setItem('botc_access_code', code);
}

/**
 * Clear the stored confirmation code.
 */
export function clearStoredCode() {
    localStorage.removeItem('botc_access_code');
    localStorage.removeItem('botc_permission_level');
}

/**
 * Get stored permission level.
 * @returns {string|null} 'submit', 'edit', or null
 */
export function getStoredPermissionLevel() {
    return localStorage.getItem('botc_permission_level');
}

/**
 * Store permission level in localStorage.
 * @param {string} level - 'submit' or 'edit'
 */
export function storePermissionLevel(level) {
    localStorage.setItem('botc_permission_level', level);
}

// ==========================================
// GAME EDITING FUNCTIONS
// ==========================================

/**
 * Validate access code and return permission level using secure RPC function.
 * @param {string} code - The confirmation code to validate
 * @returns {Promise<string|null>} 'submit', 'edit', or null if invalid
 */
export async function validateAccessCodeWithLevel(code) {
    if (IS_DEMO) return null;

    await initSupabase();
    const { data, error } = await supabase
        .rpc('validate_access_code', { input_code: code });

    if (error) {
        console.error('Error validating code:', error);
        return null;
    }

    if (data && data.length > 0 && data[0].is_valid === true) {
        return data[0].permission_level || 'submit';
    }
    return null;
}

/**
 * Search games by game ID, storyteller, or script.
 * @param {string} query - Search query
 * @returns {Promise<Array>} Array of matching games (summary only)
 */
export async function searchGames(query) {
    if (IS_DEMO) {
        const demoGames = await loadDemoGames();
        const q = query.trim().toLowerCase();
        const gameIdNum = parseInt(q);
        return demoGames.filter(g => {
            if (!isNaN(gameIdNum) && q === String(gameIdNum)) return g.game_id === gameIdNum;
            return (g.story_teller || '').toLowerCase().includes(q) ||
                   (g.game_mode || '').toLowerCase().includes(q);
        }).reverse().slice(0, 20).map(g => ({
            game_id: g.game_id, date: g.date, game_mode: g.game_mode,
            story_teller: g.story_teller, winning_team: g.winning_team
        }));
    }

    await initSupabase();

    const trimmedQuery = query.trim();
    const gameIdNum = parseInt(trimmedQuery);

    // Build search - try game_id first if it's a number
    let searchQuery = supabase
        .from('games')
        .select('game_id,date,game_mode,story_teller,winning_team')
        .order('game_id', { ascending: false })
        .limit(20);

    if (!isNaN(gameIdNum) && trimmedQuery === String(gameIdNum)) {
        searchQuery = searchQuery.eq('game_id', gameIdNum);
    } else {
        searchQuery = searchQuery.or(`story_teller.ilike.%${trimmedQuery}%,game_mode.ilike.%${trimmedQuery}%`);
    }

    const { data, error } = await searchQuery;

    if (error) {
        console.error('Error searching games:', error);
        throw error;
    }

    return data || [];
}

/**
 * Get full game data by game_id.
 * @param {number} gameId - The game ID
 * @returns {Promise<Object>} Full game object
 */
export async function getGameById(gameId) {
    if (IS_DEMO) {
        const demoGames = await loadDemoGames();
        return demoGames.find(g => g.game_id === gameId) || null;
    }

    await initSupabase();
    const { data, error } = await supabase
        .from('games')
        .select('*')
        .eq('game_id', gameId)
        .single();

    if (error) {
        console.error('Error fetching game:', error);
        throw error;
    }

    return data;
}

/**
 * Update an existing game.
 * @param {number} gameId - The game ID to update
 * @param {Object} gameData - Updated game data
 * @param {string} code - The edit confirmation code
 * @returns {Promise<Object>} The updated game record
 */
export async function updateGame(gameId, gameData, code) {
    if (IS_DEMO) throw new Error('Demo mode: Configure Supabase in site-config.js to edit games.');

    const level = await validateAccessCodeWithLevel(code);
    if (level !== 'edit') {
        throw new Error('Edit access required. Use the edit code.');
    }

    await initSupabase();
    const { data, error } = await supabase
        .from('games')
        .update({
            players: gameData.players,
            winning_team: gameData.winning_team,
            game_mode: gameData.game_mode,
            story_teller: gameData.story_teller,
            modifiers: gameData.modifiers
        })
        .eq('game_id', gameId)
        .select()
        .single();

    if (error) {
        console.error('Error updating game:', error);
        throw error;
    }

    invalidateDataCache();
    return data;
}

/**
 * Delete a game.
 * @param {number} gameId - The game ID to delete
 * @param {string} code - The edit confirmation code
 */
export async function deleteGame(gameId, code) {
    if (IS_DEMO) throw new Error('Demo mode: Configure Supabase in site-config.js to delete games.');

    const level = await validateAccessCodeWithLevel(code);
    if (level !== 'edit') {
        throw new Error('Edit access required to delete games.');
    }

    await initSupabase();
    const { error } = await supabase
        .from('games')
        .delete()
        .eq('game_id', gameId);

    if (error) {
        console.error('Error deleting game:', error);
        throw error;
    }

    invalidateDataCache();
}

// ==========================================
// SCRIPTS MANAGEMENT FUNCTIONS
// ==========================================

/**
 * Fetch all scripts from the database.
 * Uses session cache + in-flight deduplication + background revalidation.
 * @returns {Promise<Array>} Array of script objects
 */
export async function fetchScripts(opts = {}) {
    if (IS_DEMO) return [];

    const useCache = !opts.force;
    if (useCache) {
        const cached = readSessionCache(SCRIPTS_CACHE_KEY, 'scripts');
        if (cached) {
            if ((Date.now() - cached.ts) >= CACHE_SOFT_TTL_MS && !revalidatingScripts) {
                revalidatingScripts = true;
                const prevSig = dataSignature('scripts', cached.data);
                fetchScripts({ force: true })
                    .then(fresh => {
                        if (dataSignature('scripts', fresh) !== prevSig) {
                            dispatchDataUpdated('scripts', fresh);
                        }
                    })
                    .catch(() => {})
                    .finally(() => { revalidatingScripts = false; });
            }
            return cached.data;
        }
        if (inflightScripts) return inflightScripts;
    }

    const loadTask = (async () => {
        await initSupabase();
        const { data, error } = await supabase
            .from('scripts')
            .select('*')
            .order('name', { ascending: true });

        if (error) {
            if (!(typeof isNavigationAbort === 'function' && isNavigationAbort(error))) {
                console.error('Error fetching scripts:', error);
            }
            return [];
        }

        const list = data || [];
        writeSessionCache(SCRIPTS_CACHE_KEY, 'scripts', list);
        return list;
    })();

    if (useCache) {
        inflightScripts = loadTask;
        try {
            return await loadTask;
        } finally {
            inflightScripts = null;
        }
    }
    return loadTask;
}

/**
 * Add a new script to the database.
 * @param {Object} scriptData - { name, category, is_chaotic }
 * @param {string} code - The edit confirmation code
 * @returns {Promise<Object>} The inserted script
 */
export async function addScript(scriptData, code) {
    if (IS_DEMO) throw new Error('Demo mode: Configure Supabase in site-config.js to add scripts.');

    const level = await validateAccessCodeWithLevel(code);
    if (level !== 'edit' && level !== 'submit') {
        throw new Error('Access code required to add scripts');
    }

    await initSupabase();
    const { data, error } = await supabase
        .from('scripts')
        .insert({
            name: scriptData.name,
            category: scriptData.category,
            ...(scriptData.is_chaotic ? { is_chaotic: true } : {})
        })
        .select()
        .single();

    if (error) {
        console.error('Error adding script:', error);
        throw error;
    }

    invalidateDataCache();
    return data;
}

/**
 * Delete a script.
 * @param {string} scriptName - The script name to delete
 * @param {string} code - The edit confirmation code
 */
export async function deleteScript(scriptName, code) {
    if (IS_DEMO) throw new Error('Demo mode: Configure Supabase in site-config.js to delete scripts.');

    const level = await validateAccessCodeWithLevel(code);
    if (level !== 'edit') {
        throw new Error('Edit access required to delete scripts.');
    }

    await initSupabase();
    const { error } = await supabase
        .from('scripts')
        .delete()
        .eq('name', scriptName);

    if (error) {
        console.error('Error deleting script:', error);
        throw error;
    }

    invalidateDataCache();
}
