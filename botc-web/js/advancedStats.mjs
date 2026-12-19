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
} from './analytics.js?v=2026-12-19';
import { canonicalCharacterName, characterRoleKey } from './roleNames.mjs?v=2026-12-19';
import { gameSeatCount } from './gameSize.mjs?v=2026-12-19';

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

const CORE_ROLE_TYPES = ['Townsfolk', 'Outsiders', 'Minions', 'Demons'];

/**
 * Compute per-role-type game count and win rate (Townsfolk, Outsiders, Minions, Demons,
 * plus Travellers when played) for a single player using starting roles & final team.
 */
export function computePlayerRoleTypeStats(games, playerName) {
    const buckets = new Map(
        [...CORE_ROLE_TYPES, 'Travellers'].map(type => [type, { type, games: 0, wins: 0, gameIds: [] }])
    );

    for (const game of games || []) {
        const goodWon = game.winning_team === 'Good';
        const evilWon = game.winning_team === 'Evil';
        if (!goodWon && !evilWon) continue;

        const playerEntries = (game.players || []).filter(p => p.name === playerName);
        if (!playerEntries.length) continue;

        for (const entry of playerEntries) {
            for (const seat of startingRoleSeats(entry)) {
                const role = canonicalCharacterName(seat.role);
                if (!role) continue;
                const roleType = getCharacterRoleType(role);
                const bucket = buckets.get(roleType);
                if (!bucket) continue;
                bucket.games += 1;
                if (seat.team === game.winning_team) bucket.wins += 1;
                if (!bucket.gameIds.includes(game.game_id)) {
                    bucket.gameIds.push(game.game_id);
                }
            }
        }
    }

    const result = [];
    for (const type of [...CORE_ROLE_TYPES, 'Travellers']) {
        const b = buckets.get(type);
        if (type === 'Travellers' && b.games === 0) continue;
        result.push({
            type: b.type,
            games: b.games,
            wins: b.wins,
            losses: b.games - b.wins,
            winPct: b.games > 0 ? (b.wins / b.games) * 100 : null,
            gameIds: b.gameIds,
        });
    }
    return result;
}

export const PAIR_PRIOR_GAMES = 6;
const PLAYER_BASE_PRIOR_GAMES = 4;

const clampProb = p => Math.min(0.95, Math.max(0.05, p));
const logit = p => Math.log(clampProb(p) / (1 - clampProb(p)));
const sigmoid = x => 1 / (1 + Math.exp(-x));

/**
 * Compute group-wide Best Duos (same team) and Fiercest Rivalries (opposite teams)
 * across all player pairs (excluding the Chair / Стул), adjusted for each player's
 * individual Good/Evil baseline win rate and weighted by games played.
 */
export function computeGlobalPlayerPairs(games, { minGames = 5, limit = 15, priorGames = PAIR_PRIOR_GAMES } = {}) {
    let totalDecisive = 0;
    let totalGoodWins = 0;
    const playerBase = new Map();

    for (const game of games || []) {
        const goodWon = game.winning_team === 'Good';
        const evilWon = game.winning_team === 'Evil';
        if (!goodWon && !evilWon) continue;

        totalDecisive += 1;
        if (goodWon) totalGoodWins += 1;

        const names = [...new Set((game.players || []).map(p => p.name).filter(n => n && n !== 'Стул'))];
        for (const name of names) {
            const team = playerUniqueTeamInGame(game, name);
            if (!team) continue;
            if (!playerBase.has(name)) {
                playerBase.set(name, { goodGames: 0, goodWins: 0, evilGames: 0, evilWins: 0 });
            }
            const rec = playerBase.get(name);
            if (team === 'Good') {
                rec.goodGames += 1;
                if (goodWon) rec.goodWins += 1;
            } else {
                rec.evilGames += 1;
                if (evilWon) rec.evilWins += 1;
            }
        }
    }

    const globalGoodRate = totalDecisive > 0 ? totalGoodWins / totalDecisive : 0.5;
    const globalEvilRate = 1 - globalGoodRate;

    const smoothedSideRate = (name, side) => {
        const prior = side === 'Good' ? globalGoodRate : globalEvilRate;
        const rec = playerBase.get(name);
        if (!rec) return prior;
        const n = side === 'Good' ? rec.goodGames : rec.evilGames;
        const w = side === 'Good' ? rec.goodWins : rec.evilWins;
        return (w + PLAYER_BASE_PRIOR_GAMES * prior) / (n + PLAYER_BASE_PRIOR_GAMES);
    };

    const sameMap = new Map();
    const oppMap = new Map();

    for (const game of games || []) {
        const goodWon = game.winning_team === 'Good';
        const evilWon = game.winning_team === 'Evil';
        if (!goodWon && !evilWon) continue;

        const names = [...new Set((game.players || []).map(p => p.name).filter(n => n && n !== 'Стул'))]
            .sort((a, b) => a.localeCompare(b));

        const teamByPlayer = new Map();
        for (const name of names) {
            const t = playerUniqueTeamInGame(game, name);
            if (t) teamByPlayer.set(name, t);
        }

        const activeNames = [...teamByPlayer.keys()];
        for (let i = 0; i < activeNames.length; i++) {
            for (let j = i + 1; j < activeNames.length; j++) {
                const pA = activeNames[i];
                const pB = activeNames[j];
                const tA = teamByPlayer.get(pA);
                const tB = teamByPlayer.get(pB);
                const key = `${pA}::${pB}`;

                if (tA === tB) {
                    if (!sameMap.has(key)) {
                        sameMap.set(key, {
                            playerA: pA,
                            playerB: pB,
                            games: 0,
                            wins: 0,
                            expectedWins: 0,
                            bothGoodGames: 0,
                            bothEvilGames: 0,
                            gameIds: [],
                        });
                    }
                    const rec = sameMap.get(key);
                    rec.games += 1;
                    if (tA === game.winning_team) rec.wins += 1;
                    const sidePrior = tA === 'Good' ? globalGoodRate : globalEvilRate;
                    const rateA = smoothedSideRate(pA, tA);
                    const rateB = smoothedSideRate(pB, tA);
                    rec.expectedWins += sigmoid(logit(rateA) + logit(rateB) - logit(sidePrior));
                    if (tA === 'Good') rec.bothGoodGames += 1;
                    else rec.bothEvilGames += 1;
                    rec.gameIds.push(game.game_id);
                } else {
                    if (!oppMap.has(key)) {
                        oppMap.set(key, {
                            playerA: pA,
                            playerB: pB,
                            games: 0,
                            winsA: 0,
                            winsB: 0,
                            expectedWinsA: 0,
                            gameIds: [],
                        });
                    }
                    const rec = oppMap.get(key);
                    rec.games += 1;
                    if (tA === game.winning_team) rec.winsA += 1;
                    else rec.winsB += 1;
                    const sidePriorA = tA === 'Good' ? globalGoodRate : globalEvilRate;
                    const rateA = smoothedSideRate(pA, tA);
                    const rateB = smoothedSideRate(pB, tB);
                    rec.expectedWinsA += sigmoid(
                        logit(sidePriorA)
                        + (logit(rateA) - logit(sidePriorA))
                        - (logit(rateB) - logit(1 - sidePriorA))
                    );
                    rec.gameIds.push(game.game_id);
                }
            }
        }
    }

    const safePrior = Math.max(0, Number.isFinite(priorGames) ? priorGames : PAIR_PRIOR_GAMES);

    const bestDuos = [...sameMap.values()]
        .filter(e => e.games >= minGames)
        .map(e => {
            const winPct = e.games > 0 ? (e.wins / e.games) * 100 : 0;
            const expectedWinPct = e.games > 0 ? (e.expectedWins / e.games) * 100 : 50;
            const rawLift = winPct - expectedWinPct;
            const weightedLift = e.games > 0 ? (e.games / (e.games + safePrior)) * rawLift : 0;
            return {
                ...e,
                losses: e.games - e.wins,
                winPct,
                expectedWinPct,
                rawLift,
                weightedLift,
                score: weightedLift,
            };
        })
        .sort((a, b) =>
            (b.weightedLift - a.weightedLift)
            || (b.games - a.games)
            || (b.rawLift - a.rawLift)
            || a.playerA.localeCompare(b.playerA)
            || a.playerB.localeCompare(b.playerB)
        )
        .slice(0, limit);

    const fiercestRivals = [...oppMap.values()]
        .filter(e => e.games >= minGames)
        .map(e => {
            const pctA = e.games > 0 ? (e.winsA / e.games) * 100 : 0;
            const expA = e.games > 0 ? (e.expectedWinsA / e.games) * 100 : 50;
            const liftA = pctA - expA;
            const aLeads = liftA >= 0;
            const leader = aLeads ? e.playerA : e.playerB;
            const opponent = aLeads ? e.playerB : e.playerA;
            const leaderWins = aLeads ? e.winsA : e.winsB;
            const opponentWins = aLeads ? e.winsB : e.winsA;
            const leaderWinPct = aLeads ? pctA : (100 - pctA);
            const expectedWinPct = aLeads ? expA : (100 - expA);
            const rawLift = Math.abs(liftA);
            const weightedLift = e.games > 0 ? (e.games / (e.games + safePrior)) * rawLift : 0;
            return {
                leader,
                opponent,
                playerA: leader,
                playerB: opponent,
                games: e.games,
                leaderWins,
                opponentWins,
                leaderWinPct,
                expectedWinPct,
                rawLift,
                weightedLift,
                score: weightedLift,
                gameIds: e.gameIds,
            };
        })
        .sort((a, b) =>
            (b.weightedLift - a.weightedLift)
            || (b.games - a.games)
            || (b.rawLift - a.rawLift)
            || a.leader.localeCompare(b.leader)
            || a.opponent.localeCompare(b.opponent)
        )
        .slice(0, limit);

    return { bestDuos, fiercestRivals };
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

function playerStartingTeamInGame(game, playerName) {
    const entries = (game.players || []).filter(p => p.name === playerName);
    if (!entries.length) return null;
    const teams = new Set();
    for (const p of entries) {
        const assignments = Array.isArray(p.role_assignments)
            ? p.role_assignments.filter(a => a && (a.initial_team === 'Good' || a.initial_team === 'Evil' || a.team === 'Good' || a.team === 'Evil'))
            : [];
        if (assignments.length) {
            assignments.forEach(a => teams.add(a.initial_team || a.team));
        } else if (p.initial_team === 'Good' || p.initial_team === 'Evil') {
            teams.add(p.initial_team);
        } else if (p.team === 'Good' || p.team === 'Evil') {
            teams.add(p.team);
        }
    }
    return teams.size === 1 ? [...teams][0] : null;
}

function playerStartedAsDemon(game, playerName) {
    const entries = (game.players || []).filter(p => p.name === playerName);
    for (const p of entries) {
        for (const seat of startingRoleSeats(p)) {
            const role = canonicalCharacterName(seat.role);
            if (role && getCharacterRoleType(role) === 'Demons') return true;
        }
    }
    return false;
}

/**
 * Compute Hall of Fame / Group Superlatives awards across all eligible players.
 * Each award returns a top-3 podium so players can see who holds the crown and who is chasing.
 */
export function computeHallOfFame(games, eloPlayers = {}, gameOdds = new Map(), { minGames = 5, podiumSize = 3 } = {}) {
    const safeGames = Array.isArray(games) ? games : [];
    const safeMin = Math.max(1, Number(minGames) || 5);

    // Aggregate per-player draw rates, unique roles, games played, and giant-slayer upset Elo
    const statsByPlayer = new Map();
    let groupTotalSeats = 0;
    let groupEvilSeats = 0;
    let groupDemonSeats = 0;

    const getOrCreate = name => {
        if (!statsByPlayer.has(name)) {
            statsByPlayer.set(name, {
                name,
                games: 0,
                goodGames: 0,
                evilGames: 0,
                startDecidedGames: 0,
                startEvilGames: 0,
                demonGames: 0,
                uniqueRoles: new Set(),
                upsetWins: 0,
                upsetEloGained: 0,
                upsetGameIds: [],
                evilGameIds: [],
                demonGameIds: [],
            });
        }
        return statsByPlayer.get(name);
    };

    const sortedGames = [...safeGames].sort((a, b) => a.game_id - b.game_id);

    for (const game of sortedGames) {
        const names = [...new Set((game.players || []).map(p => p.name).filter(n => n && n !== 'Стул'))];
        const odds = gameOdds?.get?.(game.game_id) || null;

        for (const name of names) {
            const rec = getOrCreate(name);
            rec.games += 1;

            const finalTeam = playerUniqueTeamInGame(game, name);
            if (finalTeam === 'Good') rec.goodGames += 1;
            else if (finalTeam === 'Evil') rec.evilGames += 1;

            const startTeam = playerStartingTeamInGame(game, name);
            if (startTeam === 'Good' || startTeam === 'Evil') {
                rec.startDecidedGames += 1;
                groupTotalSeats += 1;
                if (startTeam === 'Evil') {
                    rec.startEvilGames += 1;
                    groupEvilSeats += 1;
                    rec.evilGameIds.push(game.game_id);
                }
            }

            if (playerStartedAsDemon(game, name)) {
                rec.demonGames += 1;
                groupDemonSeats += 1;
                rec.demonGameIds.push(game.game_id);
            }

            const entries = (game.players || []).filter(p => p.name === name);
            for (const entry of entries) {
                for (const seat of startingRoleSeats(entry)) {
                    const role = canonicalCharacterName(seat.role);
                    if (role) rec.uniqueRoles.add(characterRoleKey(role));
                }
            }

            // Track upset wins (where player's final team was pregame Elo underdog and won)
            if (odds && odds.hasOdds && finalTeam && finalTeam === game.winning_team) {
                const teamExpected = finalTeam === 'Good' ? odds.goodExpectedPct : odds.evilExpectedPct;
                if (teamExpected < 50 - 1e-6) {
                    rec.upsetWins += 1;
                    rec.upsetGameIds.push(game.game_id);
                }
            }
        }
    }

    // Compute exact Avg Elo gained in upset games from eloPlayers gameHistory
    for (const [name, rec] of statsByPlayer.entries()) {
        const eloRec = eloPlayers?.[name];
        if (!eloRec || !rec.upsetGameIds.length) continue;
        const upsetSet = new Set(rec.upsetGameIds);
        for (const h of (eloRec.gameHistory || [])) {
            if (!upsetSet.has(h.gameNumber)) continue;
            const avgDelta = (typeof h.avgRatingAfter === 'number' && typeof h.avgRatingBefore === 'number')
                ? (h.avgRatingAfter - h.avgRatingBefore)
                : ((typeof h.ratingAfter === 'number' && typeof h.ratingBefore === 'number')
                    ? (h.ratingAfter - h.ratingBefore)
                    : 0);
            if (avgDelta > 0) rec.upsetEloGained += avgDelta;
        }
    }

    const groupEvilRate = groupTotalSeats > 0 ? (groupEvilSeats / groupTotalSeats) * 100 : 25;
    const groupDemonRate = groupTotalSeats > 0 ? (groupDemonSeats / groupTotalSeats) * 100 : 12.5;

    // Build enriched list of eligible players
    const eligible = [];
    for (const [name, rec] of statsByPlayer.entries()) {
        if (rec.games < safeMin) continue;
        const eloRec = eloPlayers?.[name] || null;
        const form = computePlayerFormAndElo(eloRec);
        const evilDrawPct = rec.startDecidedGames > 0 ? (rec.startEvilGames / rec.startDecidedGames) * 100 : 0;
        const demonDrawPct = rec.startDecidedGames > 0 ? (rec.demonGames / rec.startDecidedGames) * 100 : 0;
        const hasSplitElo = form.goodElo !== null && form.evilElo !== null && rec.goodGames >= 3 && rec.evilGames >= 3;

        eligible.push({
            ...rec,
            uniqueRoleCount: rec.uniqueRoles.size,
            form,
            evilDrawPct,
            evilDrawDiff: evilDrawPct - groupEvilRate,
            demonDrawPct,
            demonDrawDiff: demonDrawPct - groupDemonRate,
            goodSpecialistGap: hasSplitElo ? (form.goodElo - form.evilElo) : null,
            evilMastermindGap: hasSplitElo ? (form.evilElo - form.goodElo) : null,
        });
    }

    const buildPodium = (items, sortFn, mapFn) => items
        .slice()
        .sort(sortFn)
        .slice(0, podiumSize)
        .map(mapFn);

    const awards = [
        {
            id: 'peak-elo',
            category: 'elo',
            entries: buildPodium(
                eligible.filter(p => p.form.peakElo !== null),
                (a, b) => (b.form.peakElo - a.form.peakElo) || a.name.localeCompare(b.name),
                p => ({
                    player: p.name,
                    value: p.form.peakElo,
                    gameId: p.form.peakGameId,
                    games: p.games,
                })
            ),
        },
        {
            id: 'win-streak',
            category: 'streak',
            entries: buildPodium(
                eligible.filter(p => p.form.longestWinStreak > 0),
                (a, b) => (b.form.longestWinStreak - a.form.longestWinStreak) || (b.games - a.games) || a.name.localeCompare(b.name),
                p => ({
                    player: p.name,
                    value: p.form.longestWinStreak,
                    active: p.form.currentStreak?.type === 'W' && p.form.currentStreak.count === p.form.longestWinStreak,
                    games: p.games,
                })
            ),
        },
        {
            id: 'loss-streak',
            category: 'streak',
            entries: buildPodium(
                eligible.filter(p => p.form.longestLossStreak > 0),
                (a, b) => (b.form.longestLossStreak - a.form.longestLossStreak) || (b.games - a.games) || a.name.localeCompare(b.name),
                p => ({
                    player: p.name,
                    value: p.form.longestLossStreak,
                    active: p.form.currentStreak?.type === 'L' && p.form.currentStreak.count === p.form.longestLossStreak,
                    games: p.games,
                })
            ),
        },
        {
            id: 'giant-slayer',
            category: 'upset',
            entries: buildPodium(
                eligible.filter(p => p.upsetWins > 0 && p.upsetEloGained > 0),
                (a, b) => (b.upsetEloGained - a.upsetEloGained) || (b.upsetWins - a.upsetWins) || a.name.localeCompare(b.name),
                p => ({
                    player: p.name,
                    value: p.upsetEloGained,
                    upsetWins: p.upsetWins,
                    gameIds: p.upsetGameIds,
                })
            ),
        },
        {
            id: 'good-specialist',
            category: 'good',
            entries: buildPodium(
                eligible.filter(p => p.goodSpecialistGap !== null && p.goodSpecialistGap > 0),
                (a, b) => (b.goodSpecialistGap - a.goodSpecialistGap) || a.name.localeCompare(b.name),
                p => ({
                    player: p.name,
                    value: p.goodSpecialistGap,
                    goodElo: p.form.goodElo,
                    evilElo: p.form.evilElo,
                })
            ),
        },
        {
            id: 'evil-mastermind',
            category: 'evil',
            entries: buildPodium(
                eligible.filter(p => p.evilMastermindGap !== null && p.evilMastermindGap > 0),
                (a, b) => (b.evilMastermindGap - a.evilMastermindGap) || a.name.localeCompare(b.name),
                p => ({
                    player: p.name,
                    value: p.evilMastermindGap,
                    goodElo: p.form.goodElo,
                    evilElo: p.form.evilElo,
                })
            ),
        },
        {
            id: 'evil-magnet',
            category: 'evil',
            entries: buildPodium(
                eligible.filter(p => p.startDecidedGames >= safeMin && p.startEvilGames > 0),
                (a, b) => (b.evilDrawPct - a.evilDrawPct) || (b.startEvilGames - a.startEvilGames) || a.name.localeCompare(b.name),
                p => ({
                    player: p.name,
                    value: p.evilDrawPct,
                    diff: p.evilDrawDiff,
                    count: p.startEvilGames,
                    games: p.startDecidedGames,
                    gameIds: p.evilGameIds,
                })
            ),
        },
        {
            id: 'demon-magnet',
            category: 'evil',
            entries: buildPodium(
                eligible.filter(p => p.startDecidedGames >= safeMin && p.demonGames > 0),
                (a, b) => (b.demonDrawPct - a.demonDrawPct) || (b.demonGames - a.demonGames) || a.name.localeCompare(b.name),
                p => ({
                    player: p.name,
                    value: p.demonDrawPct,
                    diff: p.demonDrawDiff,
                    count: p.demonGames,
                    games: p.startDecidedGames,
                    gameIds: p.demonGameIds,
                })
            ),
        },
        {
            id: 'role-collector',
            category: 'collection',
            entries: buildPodium(
                eligible.filter(p => p.uniqueRoleCount > 0),
                (a, b) => (b.uniqueRoleCount - a.uniqueRoleCount) || (a.games - b.games) || a.name.localeCompare(b.name),
                p => ({
                    player: p.name,
                    value: p.uniqueRoleCount,
                    games: p.games,
                })
            ),
        },
        {
            id: 'most-games',
            category: 'volume',
            entries: buildPodium(
                eligible,
                (a, b) => (b.games - a.games) || a.name.localeCompare(b.name),
                p => ({
                    player: p.name,
                    value: p.games,
                    goodGames: p.goodGames,
                    evilGames: p.evilGames,
                })
            ),
        },
    ];

    return {
        minGames: safeMin,
        eligibleCount: eligible.length,
        groupEvilRate,
        groupDemonRate,
        awards,
    };
}

/**
 * Compute Personal Insights for a single player:
 * - Evil & Demon draw rate vs group baseline
 * - Underdog vs Favorite win rate (clutch factor)
 * - Best & Worst Storyteller
 * - Best Game Size (excluding Travellers)
 * - Signature Role & Cursed Role
 */
export function computePlayerPersonalInsights(games, playerName, gameOdds = new Map()) {
    const safeGames = Array.isArray(games) ? games : [];
    let groupTotalSeats = 0;
    let groupEvilSeats = 0;
    let groupDemonSeats = 0;

    let playerStartGames = 0;
    let playerStartEvil = 0;
    let playerStartDemon = 0;
    const evilGameIds = [];
    const demonGameIds = [];

    const underdog = { games: 0, wins: 0, gameIds: [] };
    const favorite = { games: 0, wins: 0, gameIds: [] };

    const stMap = new Map();
    const sizeMap = new Map();
    const roleMap = new Map();

    for (const game of safeGames) {
        const goodWon = game.winning_team === 'Good';
        const evilWon = game.winning_team === 'Evil';
        const isDecisive = goodWon || evilWon;
        const names = [...new Set((game.players || []).map(p => p.name).filter(n => n && n !== 'Стул'))];

        for (const n of names) {
            const st = playerStartingTeamInGame(game, n);
            if (st === 'Good' || st === 'Evil') {
                groupTotalSeats += 1;
                if (st === 'Evil') groupEvilSeats += 1;
            }
            if (playerStartedAsDemon(game, n)) {
                groupDemonSeats += 1;
            }
        }

        if (!names.includes(playerName)) continue;

        const myStartTeam = playerStartingTeamInGame(game, playerName);
        if (myStartTeam === 'Good' || myStartTeam === 'Evil') {
            playerStartGames += 1;
            if (myStartTeam === 'Evil') {
                playerStartEvil += 1;
                evilGameIds.push(game.game_id);
            }
        }

        if (playerStartedAsDemon(game, playerName)) {
            playerStartDemon += 1;
            demonGameIds.push(game.game_id);
        }

        const myFinalTeam = playerUniqueTeamInGame(game, playerName);
        if (isDecisive && myFinalTeam) {
            const won = myFinalTeam === game.winning_team;

            // Underdog vs Favorite
            const odds = gameOdds?.get?.(game.game_id);
            if (odds && odds.hasOdds) {
                const myExp = myFinalTeam === 'Good' ? odds.goodExpectedPct : odds.evilExpectedPct;
                if (myExp < 50 - 1e-6) {
                    underdog.games += 1;
                    if (won) underdog.wins += 1;
                    underdog.gameIds.push(game.game_id);
                } else {
                    favorite.games += 1;
                    if (won) favorite.wins += 1;
                    favorite.gameIds.push(game.game_id);
                }
            }

            // Storyteller breakdown
            const stNames = (game.story_teller || '').split('+').map(s => s.trim()).filter(Boolean);
            for (const stName of stNames) {
                if (!stMap.has(stName)) stMap.set(stName, { name: stName, games: 0, wins: 0, gameIds: [] });
                const rec = stMap.get(stName);
                rec.games += 1;
                if (won) rec.wins += 1;
                rec.gameIds.push(game.game_id);
            }

            // Table size breakdown
            const size = gameSeatCount(game);
            if (size > 0) {
                if (!sizeMap.has(size)) sizeMap.set(size, { size, games: 0, wins: 0, gameIds: [] });
                const rec = sizeMap.get(size);
                rec.games += 1;
                if (won) rec.wins += 1;
                rec.gameIds.push(game.game_id);
            }
        }

        // Starting role breakdown for Signature / Cursed role
        if (isDecisive) {
            const entries = (game.players || []).filter(p => p.name === playerName);
            for (const entry of entries) {
                for (const seat of startingRoleSeats(entry)) {
                    const role = canonicalCharacterName(seat.role);
                    if (!role || (seat.team !== 'Good' && seat.team !== 'Evil')) continue;
                    const key = characterRoleKey(role);
                    if (!roleMap.has(key)) {
                        roleMap.set(key, {
                            role,
                            roleType: getCharacterRoleType(role),
                            games: 0,
                            wins: 0,
                            gameIds: [],
                        });
                    }
                    const rec = roleMap.get(key);
                    rec.games += 1;
                    if (seat.team === game.winning_team) rec.wins += 1;
                    if (!rec.gameIds.includes(game.game_id)) rec.gameIds.push(game.game_id);
                }
            }
        }
    }

    const groupEvilRate = groupTotalSeats > 0 ? (groupEvilSeats / groupTotalSeats) * 100 : 0;
    const groupDemonRate = groupTotalSeats > 0 ? (groupDemonSeats / groupTotalSeats) * 100 : 0;
    const playerEvilRate = playerStartGames > 0 ? (playerStartEvil / playerStartGames) * 100 : 0;
    const playerDemonRate = playerStartGames > 0 ? (playerStartDemon / playerStartGames) * 100 : 0;

    const pickMinThreshold = (list, preferred = 3, fallback = 2) => {
        if (list.some(item => item.games >= preferred)) return preferred;
        if (list.some(item => item.games >= fallback)) return fallback;
        return 1;
    };

    // Best & Worst Storyteller
    const stAll = [...stMap.values()].map(s => ({
        ...s,
        losses: s.games - s.wins,
        winPct: s.games > 0 ? (s.wins / s.games) * 100 : 0,
        wilsonWin: wilsonLowerBound(s.wins, s.games),
        wilsonLoss: wilsonLowerBound(s.games - s.wins, s.games),
    }));
    const stMin = pickMinThreshold(stAll, 3, 2);
    const stQualified = stAll.filter(s => s.games >= stMin);
    const bestStoryteller = stQualified.slice().sort(
        (a, b) => (b.winPct - a.winPct) || (b.wilsonWin - a.wilsonWin) || (b.games - a.games) || a.name.localeCompare(b.name)
    )[0] || null;
    const worstStoryteller = stQualified.length >= 2
        ? stQualified.filter(s => s.name !== bestStoryteller?.name).sort(
            (a, b) => (a.winPct - b.winPct) || (b.wilsonLoss - a.wilsonLoss) || (b.games - a.games) || a.name.localeCompare(b.name)
        )[0] || null
        : null;

    // Best Table Size
    const sizeAll = [...sizeMap.values()].map(s => ({
        ...s,
        losses: s.games - s.wins,
        winPct: s.games > 0 ? (s.wins / s.games) * 100 : 0,
        wilsonWin: wilsonLowerBound(s.wins, s.games),
    }));
    const sizeMin = pickMinThreshold(sizeAll, 3, 2);
    const sizeQualified = sizeAll.filter(s => s.games >= sizeMin);
    const bestSize = sizeQualified.slice().sort(
        (a, b) => (b.winPct - a.winPct) || (b.wilsonWin - a.wilsonWin) || (b.games - a.games) || (a.size - b.size)
    )[0] || null;

    // Signature Role & Cursed Role
    const roleAll = [...roleMap.values()].map(r => ({
        ...r,
        losses: r.games - r.wins,
        winPct: r.games > 0 ? (r.wins / r.games) * 100 : 0,
        wilsonWin: wilsonLowerBound(r.wins, r.games),
        wilsonLoss: wilsonLowerBound(r.games - r.wins, r.games),
    }));
    const roleMin = pickMinThreshold(roleAll, 3, 2);
    const roleQualified = roleAll.filter(r => r.games >= roleMin);
    const signatureRole = roleQualified.slice().sort(
        (a, b) => (b.wilsonWin - a.wilsonWin) || (b.winPct - a.winPct) || (b.games - a.games) || a.role.localeCompare(b.role)
    )[0] || null;
    const cursedRole = roleQualified.length >= 2
        ? roleQualified.filter(r => r.role !== signatureRole?.role).sort(
            (a, b) => (b.wilsonLoss - a.wilsonLoss) || (a.winPct - b.winPct) || (b.games - a.games) || a.role.localeCompare(b.role)
        )[0] || null
        : null;

    return {
        evilDraw: {
            games: playerStartGames,
            count: playerStartEvil,
            pct: playerEvilRate,
            groupPct: groupEvilRate,
            diff: playerEvilRate - groupEvilRate,
            gameIds: evilGameIds,
        },
        demonDraw: {
            games: playerStartGames,
            count: playerStartDemon,
            pct: playerDemonRate,
            groupPct: groupDemonRate,
            diff: playerDemonRate - groupDemonRate,
            gameIds: demonGameIds,
        },
        clutch: {
            underdog: {
                ...underdog,
                losses: underdog.games - underdog.wins,
                winPct: underdog.games > 0 ? (underdog.wins / underdog.games) * 100 : null,
            },
            favorite: {
                ...favorite,
                losses: favorite.games - favorite.wins,
                winPct: favorite.games > 0 ? (favorite.wins / favorite.games) * 100 : null,
            },
        },
        bestStoryteller,
        worstStoryteller,
        storytellerMinGames: stMin,
        bestSize,
        sizeMinGames: sizeMin,
        signatureRole,
        cursedRole,
        roleMinGames: roleMin,
    };
}

/**
 * Compute Group Meta Trends over time:
 * - Rolling Good vs Evil win rate across chronological game IDs
 * - Monthly game volume, Good/Evil split, average table size, and top script
 */
export function computeMetaTrends(games, { rollingWindow = 10 } = {}) {
    const windowSize = Math.max(2, Number(rollingWindow) || 10);
    const sorted = [...(games || [])]
        .filter(g => g && (g.winning_team === 'Good' || g.winning_team === 'Evil'))
        .sort((a, b) => a.game_id - b.game_id);

    const rollingSeries = [];
    let windowGood = 0;
    const queue = [];

    for (const game of sorted) {
        const isGood = game.winning_team === 'Good' ? 1 : 0;
        queue.push(isGood);
        windowGood += isGood;
        if (queue.length > windowSize) {
            windowGood -= queue.shift();
        }
        const n = queue.length;
        rollingSeries.push({
            gameId: game.game_id,
            date: game.date || null,
            script: game.game_mode || 'Unknown',
            winningTeam: game.winning_team,
            windowCount: n,
            goodWins: windowGood,
            evilWins: n - windowGood,
            goodWinPct: (windowGood / n) * 100,
            evilWinPct: ((n - windowGood) / n) * 100,
        });
    }

    // Monthly buckets (YYYY-MM)
    const monthMap = new Map();
    let totalSeats = 0;
    let countedSeatGames = 0;
    const uniqueScripts = new Set();

    for (const game of sorted) {
        const size = gameSeatCount(game);
        if (size > 0) {
            totalSeats += size;
            countedSeatGames += 1;
        }
        if (game.game_mode) uniqueScripts.add(game.game_mode);

        if (!game.date) continue;
        const parsed = new Date(game.date);
        if (Number.isNaN(parsed.getTime())) continue;
        const year = parsed.getUTCFullYear();
        const month = String(parsed.getUTCMonth() + 1).padStart(2, '0');
        const monthKey = `${year}-${month}`;

        if (!monthMap.has(monthKey)) {
            monthMap.set(monthKey, {
                monthKey,
                games: 0,
                goodWins: 0,
                evilWins: 0,
                totalSeats: 0,
                seatGames: 0,
                scriptCounts: new Map(),
                gameIds: [],
            });
        }
        const bucket = monthMap.get(monthKey);
        bucket.games += 1;
        if (game.winning_team === 'Good') bucket.goodWins += 1;
        else bucket.evilWins += 1;
        if (size > 0) {
            bucket.totalSeats += size;
            bucket.seatGames += 1;
        }
        const script = game.game_mode || 'Unknown';
        bucket.scriptCounts.set(script, (bucket.scriptCounts.get(script) || 0) + 1);
        bucket.gameIds.push(game.game_id);
    }

    const monthly = [...monthMap.values()]
        .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
        .map(b => {
            let topScript = null;
            let topScriptGames = 0;
            for (const [sc, cnt] of b.scriptCounts.entries()) {
                if (cnt > topScriptGames || (cnt === topScriptGames && topScript && sc.localeCompare(topScript) < 0)) {
                    topScript = sc;
                    topScriptGames = cnt;
                }
            }
            return {
                monthKey: b.monthKey,
                games: b.games,
                goodWins: b.goodWins,
                evilWins: b.evilWins,
                goodWinPct: b.games > 0 ? (b.goodWins / b.games) * 100 : 0,
                evilWinPct: b.games > 0 ? (b.evilWins / b.games) * 100 : 0,
                avgPlayers: b.seatGames > 0 ? b.totalSeats / b.seatGames : 0,
                topScript,
                topScriptGames,
                gameIds: b.gameIds,
            };
        });

    const latestRolling = rollingSeries.length ? rollingSeries[rollingSeries.length - 1] : null;
    const busiestMonth = monthly.length
        ? monthly.reduce((best, cur) => (cur.games > best.games ? cur : best), monthly[0])
        : null;

    return {
        windowSize,
        totalGames: sorted.length,
        avgPlayers: countedSeatGames > 0 ? totalSeats / countedSeatGames : 0,
        uniqueScriptsCount: uniqueScripts.size,
        latestRolling,
        busiestMonth,
        rollingSeries,
        monthly,
    };
}

