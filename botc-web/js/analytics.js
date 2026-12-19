/**
 * Analytics module for Blood on the Clocktower stats.
 *
 * This module provides:
 * - Script categorization (re-exported from config.js — single source of truth)
 * - Character role type lookup
 * - StorytellerAnalytics class for computing per-storyteller stats
 * - Player statistics computation
 */

// Re-export script helpers from config.js so they share the dynamic category map
import { categorizeScript, normalizeScriptName } from './config.js?v=2026-12-18';
import { canonicalCharacterName, characterRoleKey } from './roleNames.mjs?v=2026-12-18';
import { homebrewRoleTypes } from './homebrewRoleTypes.mjs?v=monsta-2026-11-16';
import { expectedGoodScore } from './elo.js?v=2026-12-18';
export { categorizeScript, normalizeScriptName };

// Character role type mapping
const CHARACTER_ROLE_TYPES = {
    ...homebrewRoleTypes,
    // Demons
    "al-hadikhia": "Demons",
    "fang_gu": "Demons",
    "imp": "Demons",
    "kazali": "Demons",
    "legion": "Demons",
    "leviathan": "Demons",
    "lil'_monsta": "Demons",
    "lleech": "Demons",
    "lord_of_typhon": "Demons",
    "no_dashii": "Demons",
    "ojo": "Demons",
    "po": "Demons",
    "pukka": "Demons",
    "riot": "Demons",
    "shabaloth": "Demons",
    "vigormortis": "Demons",
    "vortox": "Demons",
    "yaggababble": "Demons",
    "zombuul": "Demons",
    "draconis": "Demons",
    "seclorum": "Demons",
    // Minions
    "assassin": "Minions",
    "baron": "Minions",
    "boffin": "Minions",
    "boomdandy": "Minions",
    "cerenovus": "Minions",
    "devil's_advocate": "Minions",
    "evil_twin": "Minions",
    "fearmonger": "Minions",
    "goblin": "Minions",
    "godfather": "Minions",
    "harpy": "Minions",
    "marionette": "Minions",
    "mastermind": "Minions",
    "mezepheles": "Minions",
    "organ_grinder": "Minions",
    "pit-hag": "Minions",
    "poisoner": "Minions",
    "psychopath": "Minions",
    "scarlet_woman": "Minions",
    "spy": "Minions",
    "summoner": "Minions",
    "vizier": "Minions",
    "widow": "Minions",
    "witch": "Minions",
    "wizard": "Minions",
    "wraith": "Minions",
    "xaan": "Minions",
    "agitprop": "Minions",
    "chairman": "Minions",
    "templar": "Minions",
    // Outsiders
    "barber": "Outsiders",
    "butler": "Outsiders",
    "damsel": "Outsiders",
    "drunk": "Outsiders",
    "golem": "Outsiders",
    "goon": "Outsiders",
    "hatter": "Outsiders",
    "heretic": "Outsiders",
    "hermit": "Outsiders",
    "klutz": "Outsiders",
    "lunatic": "Outsiders",
    "moonchild": "Outsiders",
    "mutant": "Outsiders",
    "ogre": "Outsiders",
    "plague_doctor": "Outsiders",
    "politician": "Outsiders",
    "puzzlemaster": "Outsiders",
    "recluse": "Outsiders",
    "saint": "Outsiders",
    "snitch": "Outsiders",
    "sympathizer": "Outsiders",
    "sweetheart": "Outsiders",
    "tinker": "Outsiders",
    "zealot": "Outsiders",
    "libertine": "Outsiders",
    // Townsfolk
    "acrobat": "Townsfolk",
    "alchemist": "Townsfolk",
    "alsaahir": "Townsfolk",
    "amnesiac": "Townsfolk",
    "artist": "Townsfolk",
    "atheist": "Townsfolk",
    "balloonist": "Townsfolk",
    "banshee": "Townsfolk",
    "bounty_hunter": "Townsfolk",
    "cannibal": "Townsfolk",
    "chambermaid": "Townsfolk",
    "chef": "Townsfolk",
    "choirboy": "Townsfolk",
    "clockmaker": "Townsfolk",
    "courtier": "Townsfolk",
    "cult_leader": "Townsfolk",
    "dreamer": "Townsfolk",
    "empath": "Townsfolk",
    "engineer": "Townsfolk",
    "exorcist": "Townsfolk",
    "farmer": "Townsfolk",
    "fisherman": "Townsfolk",
    "flowergirl": "Townsfolk",
    "fool": "Townsfolk",
    "fortune_teller": "Townsfolk",
    "gambler": "Townsfolk",
    "blacklister": "Townsfolk",
    "black_ops": "Townsfolk",
    "double_agent": "Townsfolk",
    "diplomat": "Townsfolk",
    "eavesdropper": "Townsfolk",
    "internal_wiretap": "Townsfolk",
    "jurist": "Townsfolk",
    "populist": "Townsfolk",
    "symbologist": "Townsfolk",
    "truther": "Townsfolk",
    "pixie": "Townsfolk",
    "general": "Townsfolk",
    "gossip": "Townsfolk",
    "grandmother": "Townsfolk",
    "high_priestess": "Townsfolk",
    "huntsman": "Townsfolk",
    "innkeeper": "Townsfolk",
    "investigator": "Townsfolk",
    "juggler": "Townsfolk",
    "king": "Townsfolk",
    "knight": "Townsfolk",
    "librarian": "Townsfolk",
    "lycanthrope": "Townsfolk",
    "magician": "Townsfolk",
    "mathematician": "Townsfolk",
    "mayor": "Townsfolk",
    "minstrel": "Townsfolk",
    "monk": "Townsfolk",
    "nightwatchman": "Townsfolk",
    "noble": "Townsfolk",
    "oracle": "Townsfolk",
    "pacifist": "Townsfolk",
    "philosopher": "Townsfolk",
    "pixie": "Townsfolk",
    "poppy_grower": "Townsfolk",
    "preacher": "Townsfolk",
    "princess": "Townsfolk",
    "professor": "Townsfolk",
    "ravenkeeper": "Townsfolk",
    "sage": "Townsfolk",
    "sailor": "Townsfolk",
    "savant": "Townsfolk",
    "seamstress": "Townsfolk",
    "shugenja": "Townsfolk",
    "slayer": "Townsfolk",
    "snake_charmer": "Townsfolk",
    "soldier": "Townsfolk",
    "steward": "Townsfolk",
    "tea_lady": "Townsfolk",
    "town_crier": "Townsfolk",
    "undertaker": "Townsfolk",
    "village_idiot": "Townsfolk",
    "virgin": "Townsfolk",
    "washerwoman": "Townsfolk",
    // Travellers
    "apprentice": "Travellers",
    "barista": "Travellers",
    "beggar": "Travellers",
    "bishop": "Travellers",
    "bone_collector": "Travellers",
    "bureaucrat": "Travellers",
    "butcher": "Travellers",
    "cacklejack": "Travellers",
    "deviant": "Travellers",
    "gangster": "Travellers",
    "gnome": "Travellers",
    "gunslinger": "Travellers",
    "harlot": "Travellers",
    "judge": "Travellers",
    "matron": "Travellers",
    "scapegoat": "Travellers",
    "thief": "Travellers",
    "voudon": "Travellers"
};

// ==========================================
// UTILITY FUNCTIONS
// ==========================================

/**
 * Normalize a character name for lookup.
 * @param {string} name - Character name
 * @returns {string} Normalized name
 */
export function normalizeCharacterName(name) {
    if (!name) return '';
    return canonicalCharacterName(name).replace(/ /g, '_').toLowerCase().trim();
}

const analyticsRoleTypeCache = new Map();

/**
 * Get the role type for a character.
 * @param {string} characterName - Character name
 * @returns {string} Role type or 'Unknown'
 */
export function getCharacterRoleType(characterName) {
    const raw = String(characterName || '');
    const cached = analyticsRoleTypeCache.get(raw);
    if (cached !== undefined) return cached;

    const normalized = normalizeCharacterName(raw);
    let result = 'Unknown';

    // Try exact match
    if (CHARACTER_ROLE_TYPES[normalized]) {
        result = CHARACTER_ROLE_TYPES[normalized];
    } else if (normalized.includes('-')) {
        const alt = normalized.replace(/-/g, '_');
        if (CHARACTER_ROLE_TYPES[alt]) result = CHARACTER_ROLE_TYPES[alt];
    } else if (normalized.includes('_')) {
        const alt = normalized.replace(/_/g, '-');
        if (CHARACTER_ROLE_TYPES[alt]) result = CHARACTER_ROLE_TYPES[alt];
    }

    analyticsRoleTypeCache.set(raw, result);
    return result;
}

/**
 * Normalize a name for comparison.
 * @param {string} name - Name to normalize
 * @returns {string} Lowercase, trimmed name
 */
function normalizeName(name) {
    return (name || '').trim().toLowerCase();
}

function alignmentSeats(player) {
    const explicit = Array.isArray(player.role_assignments) ? player.role_assignments : [];
    const seats = explicit.filter(item => item && (item.team === 'Good' || item.team === 'Evil'));
    return seats.length ? seats : (
        player.team === 'Good' || player.team === 'Evil'
            ? [{ role: player.role || '', team: player.team }]
            : []
    );
}

// Role statistics use starting roles and each player's final team.
export function startingRoleSeats(player) {
    const assignments = Array.isArray(player.role_assignments) ? player.role_assignments : [];
    if (assignments.length) return assignments.filter(item => item && typeof item.role === 'string' && item.role.trim())
        .map(item => ({ role: canonicalCharacterName(item.role), team: item.team }));
    const history = Array.isArray(player.roles) ? player.roles : [];
    const firstRole = history.find(role => typeof role === 'string' && role.trim()) || player.role;
    const simultaneously = Array.isArray(player.roles_in_play) ? player.roles_in_play : [];
    const unique = new Map();
    for (const role of [firstRole, ...simultaneously]) {
        if (typeof role === 'string' && role.trim()) unique.set(characterRoleKey(role), canonicalCharacterName(role));
    }
    return [...unique.values()].map(role => ({ role, team: player.team }));
}

function rolesInPlayerRecord(player) {
    return startingRoleSeats(player).map(seat => seat.role);
}

export function unassignedRoles(game) {
    const roles = game.modifiers?.unassigned_roles;
    return Array.isArray(roles) ? roles.filter(item => item && typeof item.role === 'string' && ['Good', 'Evil'].includes(item.team)) : [];
}

function teamsForPlayerRole(player, role) {
    const key = characterRoleKey(role);
    return startingRoleSeats(player).filter(item => characterRoleKey(item.role) === key).map(item => item.team);
}

/**
 * Extract all unique storytellers from games.
 * @param {Array} games - Array of game objects
 * @returns {Array} Sorted array of storyteller names
 */
export function extractStorytellers(games) {
    const storytellers = new Set();
    for (const game of games) {
        const stVal = game.story_teller || '';
        if (stVal) {
            // Split on '+' to handle multiple storytellers
            const parts = stVal.split('+').map(p => p.trim()).filter(p => p);
            parts.forEach(p => storytellers.add(p));
        }
    }
    return Array.from(storytellers).sort();
}

/**
 * Check if a game was storytold by the given storyteller.
 * @param {Object} game - Game object
 * @param {string} storytellerName - Storyteller name to check
 * @returns {boolean} True if match found
 */
function hasStoryteller(game, storytellerName) {
    const stVal = game.story_teller || '';
    if (!stVal) return false;

    const parts = stVal.split('+').map(p => normalizeName(p.trim())).filter(p => p);
    const target = normalizeName(storytellerName);

    return parts.some(part => target.includes(part) || part.includes(target));
}

// ==========================================
// STORYTELLER ANALYTICS CLASS
// ==========================================

/**
 * Check if a game has any modifiers (Fabled or Lorics).
 */
function gameHasModifiers(game) {
    if (!game.modifiers) return false;
    const f = game.modifiers.fabled || [];
    const l = game.modifiers.lorics || [];
    return f.length > 0 || l.length > 0;
}

/**
 * Check if a game has Fabled.
 */
function gameHasFabled(game) {
    return game.modifiers && (game.modifiers.fabled || []).length > 0;
}

/**
 * Check if a game has Lorics.
 */
function gameHasLorics(game) {
    return game.modifiers && (game.modifiers.lorics || []).length > 0;
}

/**
 * Filter games by modifier setting.
 * @param {Array} games - Games to filter
 * @param {string} modifierFilter - 'all', 'none', 'any', 'fabled', 'lorics'
 */
function filterByModifier(games, modifierFilter) {
    switch (modifierFilter) {
        case 'none': return games.filter(g => !gameHasModifiers(g));
        case 'any': return games.filter(g => gameHasModifiers(g));
        case 'fabled': return games.filter(g => gameHasFabled(g));
        case 'lorics': return games.filter(g => gameHasLorics(g));
        default: return games;
    }
}

/**
 * Filter games by game type (Normal/Teensyville).
 * @param {Array} games - Games to filter
 * @param {string} gameType - 'all', 'normal', 'teensyville'
 */
function filterByGameType(games, gameType) {
    if (gameType === 'normal') return games.filter(g => categorizeScript(g.game_mode) === 'Normal');
    if (gameType === 'teensyville') return games.filter(g => categorizeScript(g.game_mode) === 'Teensyville');
    return games;
}

/**
 * Compute statistics for games run by a specific storyteller.
 */
export class StorytellerAnalytics {
    /**
     * @param {Array} allGames - All games from database
     * @param {string} storytellerName - Storyteller to filter by ('All' for all games)
     * @param {string} modifierFilter - Modifier filter: 'all', 'none', 'any', 'fabled', 'lorics'
     */
    constructor(allGames, storytellerName = 'All', modifierFilter = 'all', gameTypeFilter = 'all') {
        this.storytellerName = storytellerName;
        this.modifierFilter = modifierFilter;
        this.gameTypeFilter = gameTypeFilter;

        // Filter games by storyteller
        let games;
        if (storytellerName === 'All') {
            games = allGames;
        } else {
            games = allGames.filter(g => hasStoryteller(g, storytellerName));
        }

        // Filter by game type (Normal/Teensyville)
        games = filterByGameType(games, gameTypeFilter);

        // Filter by modifier
        this.modifierGames = games;
        this.games = filterByModifier(games, modifierFilter);

        this.scriptStats = {};
        this.categoryTotals = {
            Normal: { games: 0, good_wins: 0, evil_wins: 0 },
            Teensyville: { games: 0, good_wins: 0, evil_wins: 0 }
        };
        this.playerStats = {};
        this.modifierStats = { fabled: {}, lorics: {} };

        this._computeScriptStats();
        this._computePlayerStats();
        this._computeModifierStats(allGames, storytellerName);
    }

    /**
     * Compute per-script statistics and category totals.
     */
    _computeScriptStats() {
        for (const game of this.games) {
            const script = game.game_mode || '';
            const category = categorizeScript(script);

            if (!this.scriptStats[script]) {
                this.scriptStats[script] = {
                    category,
                    games: 0,
                    good_wins: 0,
                    evil_wins: 0,
                    mod_games: 0
                };
            }

            this.scriptStats[script].games++;
            if (gameHasModifiers(game)) {
                this.scriptStats[script].mod_games++;
            }
            if (game.winning_team === 'Good') {
                this.scriptStats[script].good_wins++;
            } else {
                this.scriptStats[script].evil_wins++;
            }
        }

        // Compute category totals
        for (const [script, entry] of Object.entries(this.scriptStats)) {
            const cat = entry.category;
            this.categoryTotals[cat].games += entry.games;
            this.categoryTotals[cat].good_wins += entry.good_wins;
            this.categoryTotals[cat].evil_wins += entry.evil_wins;
        }
    }

    /**
     * Compute per-player statistics.
     */
    _computePlayerStats() {
        for (const game of this.games) {
            const winningTeam = game.winning_team;
            const script = game.game_mode || '';

            for (const p of (game.players || [])) {
                const name = (p.name || '').trim();
                if (!name) continue;

                const seats = alignmentSeats(p);
                const teams = new Set(seats.map(seat => seat.team));
                const team = teams.size === 1 ? seats[0].team : null;

                if (!this.playerStats[name]) {
                    this.playerStats[name] = {
                        games: 0,
                        decisive_games: 0,
                        wins: 0,
                        good_games: 0,
                        good_wins: 0,
                        evil_games: 0,
                        evil_wins: 0,
                        scripts: {},
                        roles: {}
                    };
                }

                const entry = this.playerStats[name];
                entry.games++;

                if (team) {
                    entry.decisive_games++;
                    if (team === winningTeam) entry.wins++;
                }

                // Alignment counts follow role seats, while a player remains
                // one overall game appearance.
                for (const alignment of teams) {
                    if (alignment === 'Good') {
                        entry.good_games++;
                        if (alignment === winningTeam) entry.good_wins++;
                    } else if (alignment === 'Evil') {
                        entry.evil_games++;
                        if (alignment === winningTeam) entry.evil_wins++;
                    }
                }

                // Per-script counts
                if (!entry.scripts[script]) {
                    entry.scripts[script] = {
                        games: 0,
                        decisive_games: 0,
                        wins: 0,
                        good_games: 0,
                        good_wins: 0,
                        evil_games: 0,
                        evil_wins: 0
                    };
                }
                entry.scripts[script].games++;
                if (team) {
                    entry.scripts[script].decisive_games++;
                    if (team === winningTeam) entry.scripts[script].wins++;
                }
                for (const alignment of teams) {
                    if (alignment === 'Good') {
                        entry.scripts[script].good_games++;
                        if (alignment === winningTeam) entry.scripts[script].good_wins++;
                    } else if (alignment === 'Evil') {
                        entry.scripts[script].evil_games++;
                        if (alignment === winningTeam) entry.scripts[script].evil_wins++;
                    }
                }

                // Role counts
                const rolesList = new Map(rolesInPlayerRecord(p).map(role => [characterRoleKey(role), canonicalCharacterName(role)]));
                for (const canonicalRole of rolesList.values()) {
                    if (!canonicalRole) continue;
                    if (!entry.roles[canonicalRole]) {
                        entry.roles[canonicalRole] = { games: 0, wins: 0 };
                    }
                    entry.roles[canonicalRole].games++;
                    if (teamsForPlayerRole(p, canonicalRole).includes(winningTeam)) {
                        entry.roles[canonicalRole].wins++;
                    }
                }
            }
        }
    }

    /**
     * Compute per-modifier statistics (always from full storyteller-filtered set, ignoring modifier filter).
     */
    _computeModifierStats(allGames, storytellerName) {
        // Preserve storyteller and game-type filters, ignoring only modifier selection.
        const games = this.modifierGames;

        for (const game of games) {
            if (!game.modifiers) continue;

            const fabled = game.modifiers.fabled || [];
            const lorics = game.modifiers.lorics || [];
            const won = game.winning_team;

            for (const name of fabled) {
                if (!this.modifierStats.fabled[name]) {
                    this.modifierStats.fabled[name] = { games: 0, good_wins: 0, evil_wins: 0 };
                }
                this.modifierStats.fabled[name].games++;
                if (won === 'Good') this.modifierStats.fabled[name].good_wins++;
                else this.modifierStats.fabled[name].evil_wins++;
            }

            for (const name of lorics) {
                if (!this.modifierStats.lorics[name]) {
                    this.modifierStats.lorics[name] = { games: 0, good_wins: 0, evil_wins: 0 };
                }
                this.modifierStats.lorics[name].games++;
                if (won === 'Good') this.modifierStats.lorics[name].good_wins++;
                else this.modifierStats.lorics[name].evil_wins++;
            }
        }
    }

    /**
     * Get modifier stats summary (total counts).
     */
    getModifierSummary(allGames, storytellerName) {
        const games = this.modifierGames;

        let totalMod = 0, fabledCount = 0, loricsCount = 0;
        for (const g of games) {
            if (gameHasModifiers(g)) totalMod++;
            if (gameHasFabled(g)) fabledCount++;
            if (gameHasLorics(g)) loricsCount++;
        }
        return { totalMod, fabledCount, loricsCount };
    }

    /**
     * Get per-storyteller statistics from the current filtered games.
     * @returns {Array} Array of { name, games, good_wins, evil_wins, good_pct, evil_pct, balance }
     */
    getStorytellerStats() {
        const stats = {};
        for (const game of this.games) {
            const stVal = game.story_teller || '';
            if (!stVal) continue;
            // Split on + for multi-storyteller games — each ST gets credit
            const names = stVal.split('+').map(p => p.trim()).filter(p => p);
            for (const name of names) {
                if (!stats[name]) stats[name] = { name, games: 0, good_wins: 0, evil_wins: 0 };
                stats[name].games++;
                if (game.winning_team === 'Good') stats[name].good_wins++;
                else stats[name].evil_wins++;
            }
        }

        return Object.values(stats).map(s => {
            const good_pct = s.games > 0 ? (s.good_wins / s.games * 100) : 0;
            const evil_pct = s.games > 0 ? (s.evil_wins / s.games * 100) : 0;
            // Δ from 50%: 0 = perfectly balanced, 50 = totally imbalanced (100% one side)
            const balance = Math.abs(50 - good_pct);
            return {
                ...s,
                good_pct,
                evil_pct,
                balance
            };
        });
    }

    /**
     * Get time-series Good Win % for a storyteller, computed after each game they ran.
     * @param {string} storytellerName
     * @returns {Array} [{ game_id, date, good_win_pct, games_so_far }, ...]
     */
    getStorytellerHistory(storytellerName) {
        const history = [];
        let gamesSoFar = 0;
        let goodWinsSoFar = 0;

        const sortedGames = [...this.games].sort((a, b) => a.game_id - b.game_id);
        for (const game of sortedGames) {
            const stVal = game.story_teller || '';
            if (!stVal) continue;
            const names = stVal.split('+').map(p => p.trim()).filter(p => p);
            if (!names.includes(storytellerName)) continue;

            gamesSoFar++;
            if (game.winning_team === 'Good') goodWinsSoFar++;

            history.push({
                game_id: game.game_id,
                date: game.date,
                good_win_pct: (goodWinsSoFar / gamesSoFar) * 100,
                games_so_far: gamesSoFar
            });
        }

        return history;
    }

    /**
     * Get overall summary statistics.
     * @returns {Object} Summary with total games, good/evil wins and percentages
     */
    getSummary() {
        const totalGames = this.games.length;
        const goodWins = this.games.filter(g => g.winning_team === 'Good').length;
        const evilWins = totalGames - goodWins;

        return {
            totalGames,
            goodWins,
            evilWins,
            goodPct: totalGames > 0 ? (goodWins / totalGames * 100).toFixed(1) : '0.0',
            evilPct: totalGames > 0 ? (evilWins / totalGames * 100).toFixed(1) : '0.0'
        };
    }

    /**
     * Get script statistics as sorted array.
     * @param {string} sortBy - Field to sort by
     * @param {boolean} ascending - Sort direction
     * @returns {Array} Array of [scriptName, stats] entries
     */
    getScriptStatsArray(sortBy = 'good_pct', ascending = false) {
        const entries = Object.entries(this.scriptStats).map(([script, stats]) => {
            const goodPct = stats.games > 0 ? (stats.good_wins / stats.games * 100) : 0;
            const evilPct = stats.games > 0 ? (stats.evil_wins / stats.games * 100) : 0;
            return [script, { ...stats, good_pct: goodPct, evil_pct: evilPct }];
        });

        entries.sort((a, b) => {
            let aVal, bVal;
            switch (sortBy) {
                case 'script':
                    aVal = a[0].toLowerCase();
                    bVal = b[0].toLowerCase();
                    break;
                case 'category':
                    aVal = a[1].category;
                    bVal = b[1].category;
                    break;
                default:
                    aVal = a[1][sortBy] || 0;
                    bVal = b[1][sortBy] || 0;
            }
            if (ascending) {
                return aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
            } else {
                return aVal > bVal ? -1 : aVal < bVal ? 1 : 0;
            }
        });

        return entries;
    }

    /** Get the games included in the character table's script selection. */
    getCharacterGames(scriptFilter = 'All') {
        if (scriptFilter === 'All') {
            return this.games;
        } else if (scriptFilter === 'Normal') {
            return this.games.filter(g => categorizeScript(g.game_mode || '') === 'Normal');
        } else if (scriptFilter === 'Teensyville') {
            return this.games.filter(g => categorizeScript(g.game_mode || '') === 'Teensyville');
        }
        return this.games.filter(g => (g.game_mode || '') === scriptFilter);
    }

    /** Get character statistics for the selected script and role type. */
    getCharacterStats(scriptFilter = 'All', roleTypeFilter = 'All') {
        const filteredGames = this.getCharacterGames(scriptFilter);

        // Aggregate per-character stats
        const charStats = {};
        for (const game of filteredGames) {
            const winningTeam = game.winning_team;

            // Map each role to teams of players with that role
            const roleTeams = {};
            for (const p of (game.players || [])) {
                for (const sourceRole of rolesInPlayerRecord(p)) {
                    const role = canonicalCharacterName(sourceRole);
                    if (!role) continue;
                    if (!roleTeams[role]) roleTeams[role] = [];
                    roleTeams[role].push(...teamsForPlayerRole(p, sourceRole));
                }
            }

            for (const item of unassignedRoles(game)) {
                const role = canonicalCharacterName(item.role);
                if (!role) continue;
                if (!roleTeams[role]) roleTeams[role] = [];
                roleTeams[role].push(item.team);
            }

            // Count unique roles per game
            for (const [role, teams] of Object.entries(roleTeams)) {
                if (!charStats[role]) {
                    charStats[role] = {
                        games: 0,
                        wins: 0,
                        role_type: getCharacterRoleType(role)
                    };
                }
                charStats[role].games++;
                if (teams.includes(winningTeam)) {
                    charStats[role].wins++;
                }
            }
        }

        // Convert to array and apply role type filter
        let result = Object.entries(charStats).map(([role, stats]) => ({
            character: role,
            role_type: stats.role_type,
            games: stats.games,
            wins: stats.wins,
            win_pct: stats.games > 0 ? (stats.wins / stats.games * 100) : 0
        }));

        if (roleTypeFilter !== 'All') {
            result = result.filter(r => r.role_type === roleTypeFilter);
        }

        // Sort by win percentage descending
        result.sort((a, b) => b.win_pct - a.win_pct);

        return result;
    }

    /**
     * Get sorted list of player names.
     * @returns {Array} Sorted array of player names
     */
    getPlayerNames() {
        return Object.keys(this.playerStats).sort((a, b) =>
            a.toLowerCase().localeCompare(b.toLowerCase())
        );
    }

    /**
     * Get detailed stats for a specific player.
     * @param {string} playerName - Player name
     * @returns {Object|null} Player stats or null if not found
     */
    getPlayerStats(playerName) {
        return this.playerStats[playerName] || null;
    }
}

// ==========================================
// HEAD-TO-HEAD ANALYSIS (ported from analyze_player_vs.py)
// ==========================================

/**
 * Analyze the matchup between two players.
 * @param {Array} games - Array of game objects
 * @param {string} playerA - First player name
 * @param {string} playerB - Second player name
 * @returns {Object} Matchup analysis results
 */
export function analyzeHeadToHead(games, playerA, playerB) {
    // Find games where both players participated
    const togetherGames = [];

    for (const game of games) {
        const players = game.players || [];
        const aPlayers = players.filter(p => p.name === playerA);
        const bPlayers = players.filter(p => p.name === playerB);
        const uniqueTeam = list => {
            const teams = new Set(list.flatMap(alignmentSeats).map(seat => seat.team));
            return teams.size === 1 ? [...teams][0] : null;
        };
        const aTeam = uniqueTeam(aPlayers);
        const bTeam = uniqueTeam(bPlayers);

        if (aPlayers.length && bPlayers.length) {
            togetherGames.push({
                game_id: game.game_id,
                a_team: aTeam,
                b_team: bTeam,
                winning_team: game.winning_team
            });
        }
    }

    // Split into same team vs opposite teams
    const decisiveGames = togetherGames.filter(g => g.a_team && g.b_team);
    const sameTeamGames = decisiveGames.filter(g => g.a_team === g.b_team);
    const oppositeTeamGames = decisiveGames.filter(g => g.a_team !== g.b_team);

    // Same team breakdown
    const sameTeamBothGood = sameTeamGames.filter(g => g.a_team === 'Good');
    const sameTeamBothEvil = sameTeamGames.filter(g => g.a_team === 'Evil');

    const sameTeamWinsBothGood = sameTeamBothGood.filter(g => g.winning_team === g.a_team).length;
    const sameTeamWinsBothEvil = sameTeamBothEvil.filter(g => g.winning_team === g.a_team).length;

    // Opposite teams breakdown
    const oppAGood = oppositeTeamGames.filter(g => g.a_team === 'Good'); // A is Good, B is Evil
    const oppAEvil = oppositeTeamGames.filter(g => g.a_team === 'Evil'); // A is Evil, B is Good

    const aWinsWhenGood = oppAGood.filter(g => g.winning_team === g.a_team).length;
    const aWinsWhenEvil = oppAEvil.filter(g => g.winning_team === g.a_team).length;

    const bWinsWhenGood = oppAEvil.filter(g => g.winning_team === g.b_team).length;
    const bWinsWhenEvil = oppAGood.filter(g => g.winning_team === g.b_team).length;

    const aWinsOpp = aWinsWhenGood + aWinsWhenEvil;
    const bWinsOpp = bWinsWhenGood + bWinsWhenEvil;

    const pct = (num, denom) => denom > 0 ? (num / denom * 100).toFixed(1) : '0.0';

    return {
        total_together: togetherGames.length,
        unclassified_games: togetherGames.length - decisiveGames.length,
        same_team: {
            games: sameTeamGames.length,
            wins: sameTeamWinsBothGood + sameTeamWinsBothEvil,
            win_pct: pct(sameTeamWinsBothGood + sameTeamWinsBothEvil, sameTeamGames.length),
            both_good: {
                games: sameTeamBothGood.length,
                wins: sameTeamWinsBothGood,
                win_pct: pct(sameTeamWinsBothGood, sameTeamBothGood.length)
            },
            both_evil: {
                games: sameTeamBothEvil.length,
                wins: sameTeamWinsBothEvil,
                win_pct: pct(sameTeamWinsBothEvil, sameTeamBothEvil.length)
            }
        },
        opposite_teams: {
            games: oppositeTeamGames.length,
            [playerA]: {
                wins: aWinsOpp,
                win_pct: pct(aWinsOpp, oppositeTeamGames.length),
                when_good: {
                    games: oppAGood.length,
                    wins: aWinsWhenGood,
                    win_pct: pct(aWinsWhenGood, oppAGood.length)
                },
                when_evil: {
                    games: oppAEvil.length,
                    wins: aWinsWhenEvil,
                    win_pct: pct(aWinsWhenEvil, oppAEvil.length)
                }
            },
            [playerB]: {
                wins: bWinsOpp,
                win_pct: pct(bWinsOpp, oppositeTeamGames.length),
                when_good: {
                    games: oppAEvil.length, // B is Good when A is Evil
                    wins: bWinsWhenGood,
                    win_pct: pct(bWinsWhenGood, oppAEvil.length)
                },
                when_evil: {
                    games: oppAGood.length, // B is Evil when A is Good
                    wins: bWinsWhenEvil,
                    win_pct: pct(bWinsWhenEvil, oppAGood.length)
                }
            }
        },
        game_ids: togetherGames.map(g => g.game_id)
    };
}

// ==========================================
// CHARACTER ELO CALCULATION
// ==========================================

// K-factor for ELO calculation (same as player ELO)
const CHARACTER_K_FACTOR = 32;
const CHARACTER_INITIAL_RATING = 1500;

/**
 * Calculate ELO ratings for all characters based on game outcomes.
 * Uses team average approach - each character's ELO change is based on
 * their team's average rating vs the opposing team's average rating.
 *
 * @param {Array} games - Array of game objects (sorted by game_id)
 * @returns {Object} Map of character name to {rating, games, wins}
 */
export function calculateCharacterElo(games) {
    const ratings = {};  // character_name -> { rating, games, wins }

    // Sort games by game_id to ensure consistent chronological order
    const sortedGames = [...games].sort((a, b) => a.game_id - b.game_id);

    for (const game of sortedGames) {
        const players = game.players || [];
        const winningTeam = game.winning_team;

        // Use starting roles and final teams; an unassigned Demon is a role, not a player.
        const characterSeats = [...players.flatMap(startingRoleSeats), ...unassignedRoles(game)];
        const goodChars = [...new Set(
            characterSeats.filter(seat => seat.team === 'Good').map(seat => canonicalCharacterName(seat.role)).filter(Boolean)
        )];
        const evilChars = [...new Set(
            characterSeats.filter(seat => seat.team === 'Evil').map(seat => canonicalCharacterName(seat.role)).filter(Boolean)
        )];

        // Skip games with no characters on either team
        if (goodChars.length === 0 || evilChars.length === 0) continue;

        // Initialize ratings for new characters
        for (const char of [...goodChars, ...evilChars]) {
            if (!ratings[char]) {
                ratings[char] = {
                    rating: CHARACTER_INITIAL_RATING,
                    games: 0,
                    wins: 0
                };
            }
        }

        // Calculate team average ratings (Travellers do not count toward team averages)
        const nonTravellerGood = goodChars.filter(char => getCharacterRoleType(char) !== 'Travellers');
        const nonTravellerEvil = evilChars.filter(char => getCharacterRoleType(char) !== 'Travellers');
        const goodAvg = averageRating(nonTravellerGood.length ? nonTravellerGood : goodChars, ratings);
        const evilAvg = averageRating(nonTravellerEvil.length ? nonTravellerEvil : evilChars, ratings);

        // Calculate expected scores using ELO formula (with Good's baseline win-rate prior)
        const expGood = expectedGoodScore(goodAvg, evilAvg);
        const expEvil = 1 - expGood;

        // Determine actual results
        const resultGood = winningTeam === 'Good' ? 1 : 0;
        const resultEvil = 1 - resultGood;

        // Update ratings for all characters on Good team
        for (const char of goodChars) {
            const delta = CHARACTER_K_FACTOR * (resultGood - expGood);
            ratings[char].rating += delta;
            ratings[char].games++;
            if (winningTeam === 'Good') {
                ratings[char].wins++;
            }
        }

        // Update ratings for all characters on Evil team
        for (const char of evilChars) {
            const delta = CHARACTER_K_FACTOR * (resultEvil - expEvil);
            ratings[char].rating += delta;
            ratings[char].games++;
            if (winningTeam === 'Evil') {
                ratings[char].wins++;
            }
        }
    }

    return ratings;
}

/**
 * Calculate average rating for a list of characters.
 * @param {Array} characters - Array of character names
 * @param {Object} ratings - Map of character name to rating object
 * @returns {number} Average rating
 */
function averageRating(characters, ratings) {
    if (characters.length === 0) return CHARACTER_INITIAL_RATING;

    const sum = characters.reduce((acc, char) => {
        return acc + (ratings[char]?.rating || CHARACTER_INITIAL_RATING);
    }, 0);

    return sum / characters.length;
}

// ==========================================
// CHARACTER DETAIL BREAKDOWN
// ==========================================

/**
 * Get detailed breakdown of a character's performance by script.
 * Handles characters that can appear multiple times in a game (e.g., Legion, Village Idiot).
 * Each game counts as 1 game regardless of how many players had the character.
 *
 * @param {Array} games - Array of game objects
 * @param {string} characterName - Name of the character to analyze
 * @returns {Object} Breakdown with wins/losses by script and players who played it
 */
export function getCharacterScriptBreakdown(games, characterName) {
    const winsByScript = {};   // script -> count
    const lossesByScript = {}; // script -> count
    const playerCounts = {};   // player -> count (for "Played By" - still counts each player)
    let totalWins = 0;
    let totalGames = 0;

    for (const game of games) {
        const players = game.players || [];
        const winningTeam = game.winning_team;
        const script = game.game_mode || 'Unknown';

        // Find all players who played this character in this game
        const targetRole = characterRoleKey(characterName);
        const playersWithChar = players.filter(p =>
            rolesInPlayerRecord(p).some(role => characterRoleKey(role) === targetRole));
        const unassigned = unassignedRoles(game).filter(item => characterRoleKey(item.role) === targetRole);

        // Skip games where this character doesn't appear
        if (playersWithChar.length === 0 && unassigned.length === 0) continue;

        // Count this as ONE game (not per player)
        totalGames++;

        // Track each player who played this character (for "Played By" section)
        for (const player of playersWithChar) {
            playerCounts[player.name] = (playerCounts[player.name] || 0) + 1;
        }

        // Did the character win? Check if any player with this character was on winning team
        // (For Legion/Village Idiot, they should all be on same team anyway)
        const charWon = playersWithChar.some(p => teamsForPlayerRole(p, characterName).includes(winningTeam)) ||
            unassigned.some(item => item.team === winningTeam);

        if (charWon) {
            totalWins++;
            winsByScript[script] = (winsByScript[script] || 0) + 1;
        } else {
            lossesByScript[script] = (lossesByScript[script] || 0) + 1;
        }
    }

    // Sort scripts by count (descending)
    const sortedWins = Object.entries(winsByScript)
        .sort((a, b) => b[1] - a[1]);
    const sortedLosses = Object.entries(lossesByScript)
        .sort((a, b) => b[1] - a[1]);

    // Sort players by games played (descending)
    const sortedPlayers = Object.entries(playerCounts)
        .sort((a, b) => b[1] - a[1]);

    return {
        totalGames,
        totalWins,
        totalLosses: totalGames - totalWins,
        winPct: totalGames > 0 ? (totalWins / totalGames * 100).toFixed(1) : '0.0',
        winsByScript: sortedWins,
        lossesByScript: sortedLosses,
        players: sortedPlayers
    };
}
