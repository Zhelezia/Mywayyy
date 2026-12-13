/**
 * Advanced BOTC statistics engine:
 * - Split Good/Evil Elo summaries, peak/lowest Elo, win/loss streaks, last-10 form
 * - Auto-computed Best Teammates & Biggest Rivals
 * - Biggest Upsets ranking from pregame Elo win probabilities
 * - Role Matchups & Counters (Demon vs Townsfolk/Outsider & Minion-Demon duos)
 * - Storyteller Breakdown by Script & Game Size
 */

import {
    startingRoleSeats,
    unassignedRoles,
    getCharacterRoleType,
    normalizeScriptName,
} from './analytics.js?v=2026-12-13b';
import { canonicalCharacterName, characterRoleKey } from './roleNames.mjs?v=monsta-2026-11-16';
import { gameSeatCount } from './gameSize.mjs?v=travellers-2026-11-16';

function playerUniqueTeamInGame(game, playerName) {
    const entries = (game.players || []).filter(p => p.name === playerName);
    if (!entries.length) return null;
    const teams = new Set();
    for (const p of entries) {
        const assignments = Array.isArray(p.role_assignments)
            ? p.role_assignments.filter(a => a && (a.team === 'Good' || a.team === 'Evil'))
            : [];
        if (assignments.length) {
            assignments.forEach(a => teams.add(a.team));
        } else if (p.team === 'Good' || p.team === 'Evil') {
            teams.add(p.team);
        }
    }
    return teams.size === 1 ? [...teams][0] : null;
}

/**
 * Compute Elo summary (Avg, Good, Evil, Peak, Lowest), streaks, and last-10 form
 * for a single player record produced by recalcAll().
 */
export function computePlayerFormAndElo(playerRecord) {
    if (!playerRecord) {
        return {
            avgElo: null,
            goodElo: null,
            evilElo: null,
            peakElo: null,
            peakGameId: null,
            lowestElo: null,
            lowestGameId: null,
            currentStreak: null,
            longestWinStreak: 0,
            longestLossStreak: 0,
            last10: { games: 0, wins: 0, losses: 0, winPct: 0, results: [] },
        };
    }

    const goodElo = typeof playerRecord.goodRating === 'number' ? playerRecord.goodRating : null;
    const evilElo = typeof playerRecord.evilRating === 'number' ? playerRecord.evilRating : null;
    const avgElo = goodElo !== null && evilElo !== null
        ? (goodElo + evilElo) / 2
        : (typeof playerRecord.avgRating === 'number' ? playerRecord.avgRating : playerRecord.currentRating ?? null);

    const history = Array.isArray(playerRecord.splitRatingHistory) && playerRecord.splitRatingHistory.length
        ? playerRecord.splitRatingHistory
        : (Array.isArray(playerRecord.ratingHistory) ? playerRecord.ratingHistory : []);

    let peakElo = null;
    let peakGameId = null;
    let lowestElo = null;
    let lowestGameId = null;

    for (const entry of history) {
        const val = typeof entry.avgRating === 'number' ? entry.avgRating : entry.rating;
        if (typeof val !== 'number') continue;
        if (peakElo === null || val > peakElo) {
            peakElo = val;
            peakGameId = entry.gameNumber;
        }
        if (lowestElo === null || val < lowestElo) {
            lowestElo = val;
            lowestGameId = entry.gameNumber;
        }
    }

    const decisiveGames = (playerRecord.gameHistory || [])
        .filter(g => g.win === true || g.win === false)
        .sort((a, b) => a.gameNumber - b.gameNumber);

    let longestWinStreak = 0;
    let longestLossStreak = 0;
    let runType = null;
    let runCount = 0;

    for (const g of decisiveGames) {
        const type = g.win ? 'W' : 'L';
        if (type === runType) {
            runCount += 1;
        } else {
            runType = type;
            runCount = 1;
        }
        if (type === 'W' && runCount > longestWinStreak) longestWinStreak = runCount;
        if (type === 'L' && runCount > longestLossStreak) longestLossStreak = runCount;
    }

    const currentStreak = runType ? { type: runType, count: runCount } : null;

    const recent = decisiveGames.slice(-10);
    const recentWins = recent.filter(g => g.win).length;
    const recentLosses = recent.length - recentWins;

    return {
        avgElo,
        goodElo,
        evilElo,
        peakElo,
        peakGameId,
        lowestElo,
        lowestGameId,
        currentStreak,
        longestWinStreak,
        longestLossStreak,
        last10: {
            games: recent.length,
            wins: recentWins,
            losses: recentLosses,
            winPct: recent.length > 0 ? (recentWins / recent.length) * 100 : 0,
            results: recent.map(g => ({
                gameNumber: g.gameNumber,
                win: g.win,
                team: g.team,
            })),
        },
    };
}

/**
 * Lower bound of the Wilson score confidence interval for a binomial proportion.
 * Weights win rate by sample size so e.g. 45/50 (90%) ranks well above 4/4 (100%).
 * @param {number} successes - Number of wins (or rival wins)
 * @param {number} total - Total games played
 * @param {number} z - Z-score (1.96 = 95% confidence)
 * @returns {number} Confidence lower bound in [0, 1]
 */
export function wilsonLowerBound(successes, total, z = 1.96) {
    if (!total || total <= 0) return 0;
    const p = successes / total;
    const z2 = z * z;
    const denom = 1 + z2 / total;
    const center = p + z2 / (2 * total);
    const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
    return Math.max(0, (center - margin) / denom);
}

/**
 * Auto-compute top synergy partners (Best Teammates) and biggest nemeses (Biggest Rivals)
 * for a given player across a set of games, ranked by Wilson score lower bound.
 */
export function computePlayerConnections(games, playerName, { minGames = 3, limit = 3 } = {}) {
    const sameMap = new Map();
    const oppMap = new Map();

    for (const game of games || []) {
        const myTeam = playerUniqueTeamInGame(game, playerName);
        if (!myTeam) continue;

        const otherNames = new Set((game.players || []).map(p => p.name).filter(n => n && n !== playerName));
        for (const other of otherNames) {
            const otherTeam = playerUniqueTeamInGame(game, other);
            if (!otherTeam) continue;

            if (otherTeam === myTeam) {
                if (!sameMap.has(other)) sameMap.set(other, { name: other, games: 0, wins: 0, gameIds: [] });
                const rec = sameMap.get(other);
                rec.games += 1;
                if (game.winning_team === myTeam) rec.wins += 1;
                rec.gameIds.push(game.game_id);
            } else {
                if (!oppMap.has(other)) oppMap.set(other, { name: other, games: 0, wins: 0, gameIds: [] });
                const rec = oppMap.get(other);
                rec.games += 1;
                if (game.winning_team === myTeam) rec.wins += 1;
                rec.gameIds.push(game.game_id);
            }
        }
    }

    const pickThreshold = (entries, preferred) => {
        for (let t = preferred; t >= 1; t--) {
            if (entries.some(e => e.games >= t)) return t;
        }
        return preferred;
    };

    const sameAll = [...sameMap.values()].map(e => ({
        ...e,
        losses: e.games - e.wins,
        winPct: e.games > 0 ? (e.wins / e.games) * 100 : 0,
        score: wilsonLowerBound(e.wins, e.games),
    }));
    const teammateMinGames = pickThreshold(sameAll, minGames);
    const bestTeammates = sameAll
        .filter(e => e.games >= teammateMinGames)
        .sort((a, b) => (b.score - a.score) || (b.winPct - a.winPct) || (b.games - a.games) || a.name.localeCompare(b.name))
        .slice(0, limit);

    const oppAll = [...oppMap.values()].map(e => {
        const losses = e.games - e.wins;
        return {
            ...e,
            losses,
            winPct: e.games > 0 ? (e.wins / e.games) * 100 : 0,
            rivalWinPct: e.games > 0 ? (losses / e.games) * 100 : 0,
            score: wilsonLowerBound(losses, e.games),
        };
    });
    const rivalMinGames = pickThreshold(oppAll, minGames);
    const biggestRivals = oppAll
        .filter(e => e.games >= rivalMinGames)
        .sort((a, b) => (b.score - a.score) || (a.winPct - b.winPct) || (b.games - a.games) || a.name.localeCompare(b.name))
        .slice(0, limit);

    return {
        bestTeammates,
        biggestRivals,
        teammateMinGames,
        rivalMinGames,
    };
}

/**
 * Rank games where the pregame Elo underdog won, ordered by lowest pregame win probability first.
 */
export function computeBiggestUpsets(games, oddsMap, { limit = 30 } = {}) {
    if (!oddsMap) return [];
    const upsets = [];

    for (const game of games || []) {
        const odds = oddsMap.get(game.game_id);
        if (!odds || !odds.hasOdds || odds.winnerExpectedPct >= 50) continue;

        upsets.push({
            game,
            gameId: game.game_id,
            date: game.date || null,
            script: game.game_mode || 'Unknown',
            winningTeam: game.winning_team,
            storyteller: game.story_teller || '',
            winnerExpectedPct: odds.winnerExpectedPct,
            goodExpectedPct: odds.goodExpectedPct,
            evilExpectedPct: odds.evilExpectedPct,
            eloGap: odds.underdogDeficit,
            avgGoodElo: odds.avgGoodElo,
            avgEvilElo: odds.avgEvilElo,
        });
    }

    upsets.sort((a, b) => (a.winnerExpectedPct - b.winnerExpectedPct) || (b.gameId - a.gameId));
    return upsets.slice(0, limit);
}

export const MATCHUP_PRIOR_GAMES = 6;

/**
 * Compute starting-role matchup & synergy win rates adjusted for each script's
 * overall Good/Evil win rate and weighted by sample size (Empirical-Bayes shrinkage):
 * - 'demon-vs-good': Demon (Evil) vs Townsfolk/Outsider (Good) in the same game
 * - 'evil-duo': Demon (Evil) + Minion (Evil) starting on Evil together
 */
export function computeRoleMatchups(games, { type = 'all', minGames = 3, priorGames = MATCHUP_PRIOR_GAMES } = {}) {
    const scriptStats = new Map();
    for (const game of games || []) {
        const goodWon = game.winning_team === 'Good';
        const evilWon = game.winning_team === 'Evil';
        if (!goodWon && !evilWon) continue;
        const scriptKey = normalizeScriptName(game.game_mode || 'Unknown');
        if (!scriptStats.has(scriptKey)) {
            scriptStats.set(scriptKey, { games: 0, goodWins: 0, evilWins: 0 });
        }
        const rec = scriptStats.get(scriptKey);
        rec.games += 1;
        if (goodWon) rec.goodWins += 1;
        else rec.evilWins += 1;
    }

    const pairs = new Map();

    for (const game of games || []) {
        const goodWon = game.winning_team === 'Good';
        const evilWon = game.winning_team === 'Evil';
        if (!goodWon && !evilWon) continue;

        const scriptKey = normalizeScriptName(game.game_mode || 'Unknown');
        const scriptRec = scriptStats.get(scriptKey);
        const scriptGoodRate = scriptRec && scriptRec.games > 0 ? scriptRec.goodWins / scriptRec.games : 0.5;

        const seats = [
            ...(game.players || []).flatMap(startingRoleSeats),
            ...unassignedRoles(game),
        ];

        const demons = new Map();
        const minions = new Map();
        const goodRoles = new Map();

        for (const seat of seats) {
            const role = canonicalCharacterName(seat.role);
            if (!role) continue;
            const key = characterRoleKey(role);
            const roleType = getCharacterRoleType(role);

            if (seat.team === 'Evil' && roleType === 'Demons') {
                demons.set(key, { name: role, type: roleType });
            } else if (seat.team === 'Evil' && roleType === 'Minions') {
                minions.set(key, { name: role, type: roleType });
            } else if (seat.team === 'Good' && (roleType === 'Townsfolk' || roleType === 'Outsiders')) {
                goodRoles.set(key, { name: role, type: roleType });
            }
        }

        const recordPair = (matchType, roleA, roleB) => {
            const pairKey = `${matchType}::${characterRoleKey(roleA.name)}::${characterRoleKey(roleB.name)}`;
            if (!pairs.has(pairKey)) {
                pairs.set(pairKey, {
                    key: pairKey,
                    type: matchType,
                    roleA: roleA.name,
                    roleAType: roleA.type,
                    roleB: roleB.name,
                    roleBType: roleB.type,
                    games: 0,
                    goodWins: 0,
                    evilWins: 0,
                    expectedGoodWins: 0,
                    gameIds: [],
                });
            }
            const entry = pairs.get(pairKey);
            entry.games += 1;
            if (goodWon) entry.goodWins += 1;
            if (evilWon) entry.evilWins += 1;
            entry.expectedGoodWins += scriptGoodRate;
            entry.gameIds.push(game.game_id);
        };

        for (const demon of demons.values()) {
            if (type === 'all' || type === 'demon-vs-good') {
                for (const goodRole of goodRoles.values()) {
                    recordPair('demon-vs-good', demon, goodRole);
                }
            }
            if (type === 'all' || type === 'evil-duo') {
                for (const minion of minions.values()) {
                    recordPair('evil-duo', demon, minion);
                }
            }
        }
    }

    const safePrior = Math.max(0, Number.isFinite(priorGames) ? priorGames : MATCHUP_PRIOR_GAMES);

    return [...pairs.values()]
        .filter(item => item.games >= minGames)
        .map(item => {
            const goodWinPct = item.games > 0 ? (item.goodWins / item.games) * 100 : 0;
            const evilWinPct = item.games > 0 ? (item.evilWins / item.games) * 100 : 0;
            const expectedGoodPct = item.games > 0 ? (item.expectedGoodWins / item.games) * 100 : 50;
            const expectedEvilPct = 100 - expectedGoodPct;
            const isEvilDuo = item.type === 'evil-duo';
            const primaryWins = isEvilDuo ? item.evilWins : item.goodWins;
            const primaryWinPct = isEvilDuo ? evilWinPct : goodWinPct;
            const expectedPrimaryPct = isEvilDuo ? expectedEvilPct : expectedGoodPct;
            const rawLift = primaryWinPct - expectedPrimaryPct;
            const weightedLift = item.games > 0
                ? (item.games / (item.games + safePrior)) * rawLift
                : 0;
            return {
                ...item,
                goodWinPct,
                evilWinPct,
                expectedGoodPct,
                expectedEvilPct,
                primarySide: isEvilDuo ? 'Evil' : 'Good',
                primaryWins,
                primaryWinPct,
                expectedPrimaryPct,
                rawLift,
                weightedLift,
                score: weightedLift,
            };
        })
        .sort((a, b) =>
            (b.weightedLift - a.weightedLift)
            || (b.games - a.games)
            || (b.rawLift - a.rawLift)
            || a.roleA.localeCompare(b.roleA)
            || a.roleB.localeCompare(b.roleB)
        );
}

/**
 * Compute per-Storyteller breakdowns by script and by game size (seat count excluding Travellers).
 */
export function computeStorytellerBreakdowns(games) {
    const map = {};

    for (const game of games || []) {
        const stVal = game.story_teller || '';
        if (!stVal) continue;
        const names = stVal.split('+').map(p => p.trim()).filter(Boolean);
        const script = game.game_mode || 'Unknown';
        const size = gameSeatCount(game);
        const goodWon = game.winning_team === 'Good';

        for (const name of names) {
            if (!map[name]) {
                map[name] = {
                    name,
                    games: 0,
                    totalSeats: 0,
                    scriptMap: new Map(),
                    sizeMap: new Map(),
                };
            }
            const entry = map[name];
            entry.games += 1;
            entry.totalSeats += size;

            if (!entry.scriptMap.has(script)) {
                entry.scriptMap.set(script, { script, games: 0, goodWins: 0, evilWins: 0 });
            }
            const sc = entry.scriptMap.get(script);
            sc.games += 1;
            if (goodWon) sc.goodWins += 1;
            else sc.evilWins += 1;

            if (size > 0) {
                if (!entry.sizeMap.has(size)) {
                    entry.sizeMap.set(size, { size, games: 0, goodWins: 0, evilWins: 0 });
                }
                const sz = entry.sizeMap.get(size);
                sz.games += 1;
                if (goodWon) sz.goodWins += 1;
                else sz.evilWins += 1;
            }
        }
    }

    const result = {};
    for (const [name, entry] of Object.entries(map)) {
        const scripts = [...entry.scriptMap.values()]
            .map(s => ({
                ...s,
                goodPct: s.games > 0 ? (s.goodWins / s.games) * 100 : 0,
                evilPct: s.games > 0 ? (s.evilWins / s.games) * 100 : 0,
            }))
            .sort((a, b) => (b.games - a.games) || a.script.localeCompare(b.script));

        const sizes = [...entry.sizeMap.values()]
            .map(s => ({
                ...s,
                goodPct: s.games > 0 ? (s.goodWins / s.games) * 100 : 0,
                evilPct: s.games > 0 ? (s.evilWins / s.games) * 100 : 0,
            }))
            .sort((a, b) => a.size - b.size);

        const top = scripts[0] || null;
        result[name] = {
            avgPlayers: entry.games > 0 ? entry.totalSeats / entry.games : 0,
            topScript: top ? top.script : null,
            topScriptGames: top ? top.games : 0,
            scripts,
            sizes,
        };
    }

    return result;
}
