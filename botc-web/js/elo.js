/**
 * ELO calculation functions for Blood on the Clocktower
 * Ported from botc_elo.py
 */

import SITE_CONFIG from './site-config.js?v=2026-12-13';
import { getCharacterRoleType } from './config.js?v=2026-12-18';
import { experiencedPlayers } from './playerStatus.mjs';

// Constants (from site-config.js)
export const DEFAULT_RATING = SITE_CONFIG.defaultRating || 1500;
export const ELO_K_FACTOR = SITE_CONFIG.kFactor || 16;
export const ELO_K_FACTOR_GOOD = SITE_CONFIG.kFactorGood || ELO_K_FACTOR;
export const ELO_K_FACTOR_EVIL = SITE_CONFIG.kFactorEvil || 36;
export const MIN_GAMES_FOR_LEADERBOARD = SITE_CONFIG.minGamesForLeaderboard || 5;
export const BASE_GOOD_WIN_RATE = typeof SITE_CONFIG.baseGoodWinRate === 'number'
    && SITE_CONFIG.baseGoodWinRate > 0
    && SITE_CONFIG.baseGoodWinRate < 1
    ? SITE_CONFIG.baseGoodWinRate
    : 0.53;
export const GOOD_ELO_OFFSET = 400 * Math.log10(BASE_GOOD_WIN_RATE / (1 - BASE_GOOD_WIN_RATE));
const NEWCOMER_DISCOUNTS = [200, 150, 100, 50];
export const PROVISIONAL_RATING = DEFAULT_RATING - NEWCOMER_DISCOUNTS[0];
export const PROVISIONAL_GAMES = NEWCOMER_DISCOUNTS.length;

/**
 * Calculate expected score using ELO formula.
 * @param {number} ratingA - Rating of player/team A
 * @param {number} ratingB - Rating of player/team B
 * @param {number} ratingOffsetA - Optional baseline rating advantage for side A
 * @returns {number} Expected score for player/team A (0-1)
 */
export function expectedScore(ratingA, ratingB, ratingOffsetA = 0) {
    return 1.0 / (1.0 + Math.pow(10, (ratingB - (ratingA + ratingOffsetA)) / 400));
}

/**
 * Calculate expected score for Good against Evil including Good's baseline win-rate prior.
 * At equal ratings (goodRating === evilRating), returns BASE_GOOD_WIN_RATE (0.53).
 * @param {number} goodRating - Average rating of Good team
 * @param {number} evilRating - Average rating of Evil team
 * @returns {number} Expected score for Good (0-1)
 */
export function expectedGoodScore(goodRating, evilRating) {
    return expectedScore(goodRating, evilRating, GOOD_ELO_OFFSET);
}

/**
 * Player class to track individual player stats
 */
export class Player {
    constructor(name) {
        this.name = name;
        this.currentRating = DEFAULT_RATING;
        this.goodRating = DEFAULT_RATING;
        this.evilRating = DEFAULT_RATING;
        this.ratingHistory = [];
        this.splitRatingHistory = [];
        this.gameHistory = [];
        this.gamesOverall = 0;
        this.winsOverall = 0;
        this.gamesOverallDecisive = 0;
        this.gamesGood = 0;
        this.winsGood = 0;
        this.gamesEvil = 0;
        this.winsEvil = 0;
    }

    get avgRating() {
        return (this.goodRating + this.evilRating) / 2;
    }

    /**
     * Record a single game for this player.
     */
    recordGame(gameNumber, date, team, role, win, ratingBefore, ratingAfter, initialTeam = null, roles = null, roleAssignments = null, winningTeam = null, splitSnapshot = null) {
        if (roles === null) {
            roles = [role];
        }
        if (initialTeam === null) {
            initialTeam = team;
        }
        const assignments = Array.isArray(roleAssignments) && roleAssignments.length
            ? roleAssignments
            : [{ role, team, initial_team: initialTeam }];
        const assignmentTeams = new Set(assignments.map(item => item.team).filter(value => value === "Good" || value === "Evil"));

        const record = {
            gameNumber,
            date,
            team,
            role,
            win,
            ratingBefore,
            ratingAfter,
            initialTeam,
            roles,
            roleAssignments: assignments,
            ...(splitSnapshot ? {
                goodRatingBefore: splitSnapshot.goodBefore,
                goodRatingAfter: splitSnapshot.goodAfter,
                evilRatingBefore: splitSnapshot.evilBefore,
                evilRatingAfter: splitSnapshot.evilAfter,
                avgRatingBefore: (splitSnapshot.goodBefore + splitSnapshot.evilBefore) / 2,
                avgRatingAfter: (splitSnapshot.goodAfter + splitSnapshot.evilAfter) / 2,
            } : {}),
        };
        this.gameHistory.push(record);

        // Update win/loss counters
        this.gamesOverall += 1;
        if (win) {
            this.winsOverall += 1;
        }
        if (assignmentTeams.size === 1) {
            this.gamesOverallDecisive += 1;
        }
        for (const seatTeam of assignmentTeams) {
            if (seatTeam === "Good") {
                this.gamesGood += 1;
                if (seatTeam === winningTeam) this.winsGood += 1;
            } else if (seatTeam === "Evil") {
                this.gamesEvil += 1;
                if (seatTeam === winningTeam) this.winsEvil += 1;
            }
        }

        // Calculate percentages for history snapshot
        const overallPct = this.gamesOverallDecisive > 0 ? (this.winsOverall / this.gamesOverallDecisive) * 100 : null;
        const goodPct = this.gamesGood > 0 ? (this.winsGood / this.gamesGood) * 100 : null;
        const evilPct = this.gamesEvil > 0 ? (this.winsEvil / this.gamesEvil) * 100 : null;

        this.ratingHistory.push({
            gameNumber,
            date,
            rating: ratingAfter,
            overallWinPct: overallPct,
            goodWinPct: goodPct,
            evilWinPct: evilPct,
        });

        const goodAfter = splitSnapshot ? splitSnapshot.goodAfter : this.goodRating;
        const evilAfter = splitSnapshot ? splitSnapshot.evilAfter : this.evilRating;
        const avgAfter = (goodAfter + evilAfter) / 2;
        this.splitRatingHistory.push({
            gameNumber,
            date,
            rating: avgAfter,
            avgRating: avgAfter,
            goodRating: goodAfter,
            evilRating: evilAfter,
            overallWinPct: overallPct,
            goodWinPct: goodPct,
            evilWinPct: evilPct,
        });
    }

    /**
     * Get win percentages
     */
    getWinPercentages() {
        return {
            overall: this.gamesOverallDecisive > 0 ? (this.winsOverall / this.gamesOverallDecisive) * 100 : null,
            good: this.gamesGood > 0 ? (this.winsGood / this.gamesGood) * 100 : null,
            evil: this.gamesEvil > 0 ? (this.winsEvil / this.gamesEvil) * 100 : null,
        };
    }
}

/**
 * Calculate average rating for a team.
 * @param {Array} teamList - Array of player objects with name field
 * @param {Object} players - Map of player name to Player object
 * @param {Map|null} trackedGamesBeforeThisGame - Map of player appearances before this game
 * @param {'single'|'Good'|'Evil'} mode - Rating pool to average
 * @returns {number} Average rating of the team
 */
function teamAverage(teamList, players, trackedGamesBeforeThisGame, mode = 'single') {
    if (!teamList || teamList.length === 0) {
        return DEFAULT_RATING;
    }
    const sum = teamList.reduce((acc, p) => {
        if (p.name === 'Стул') return acc + DEFAULT_RATING;
        const player = players[p.name];
        const gamesBeforeThisGame = trackedGamesBeforeThisGame?.get(p.name) ?? player.gamesOverall;
        const discount = experiencedPlayers.has(p.name) ? 0 : (NEWCOMER_DISCOUNTS[gamesBeforeThisGame] ?? 0);
        const baseRating = mode === 'Good'
            ? player.goodRating
            : mode === 'Evil'
                ? player.evilRating
                : player.currentRating;
        return acc + baseRating - discount;
    }, 0);
    return sum / teamList.length;
}

function isTravellerSeat(seat, player) {
    const candidates = [
        seat?.role,
        ...(Array.isArray(seat?.roles) ? seat.roles : []),
        ...(seat === player && Array.isArray(player?.roles) ? player.roles : []),
    ].filter(role => typeof role === 'string' && role.trim());
    return candidates.some(role => getCharacterRoleType(role) === 'Travellers');
}

function ratingSeatsForPlayer(player) {
    const hasTeam = seat => seat?.team === "Good" || seat?.team === "Evil";
    const assignments = Array.isArray(player.role_assignments) ? player.role_assignments.filter(hasTeam) : [];
    const seats = assignments.length ? assignments : [player].filter(hasTeam);
    return seats.map(seat => {
        const role = seat.role || (Array.isArray(seat.roles) ? seat.roles.at(-1) : '') || '';
        return {
            name: player.name,
            role,
            team: seat.team,
            expectedTeam: seat.team,
            isTraveller: isTravellerSeat(seat, player),
        };
    });
}

/**
 * Count each player's appearances before each game in the full tracker history.
 * This keeps a player's provisional period from restarting when games are filtered.
 */
function getTrackedGamesBeforeEachGame(gameLog) {
    const appearances = new Map();
    const gamesBefore = new Map();
    const sortedGames = [...gameLog].sort((a, b) => a.game_id - b.game_id);

    for (const game of sortedGames) {
        const playerNames = new Set((game.players || []).map(player => player.name).filter(Boolean));
        gamesBefore.set(game.game_id, new Map(
            [...playerNames].map(name => [name, appearances.get(name) || 0])
        ));
        playerNames.forEach(name => appearances.set(name, (appearances.get(name) || 0) + 1));
    }

    return gamesBefore;
}

export function replayGames(gameLog, trackingHistory = gameLog) {
    const players = {};
    const gameOdds = new Map();

    // Sort games chronologically by game_id
    const sortedGames = [...gameLog].sort((a, b) => a.game_id - b.game_id);
    const trackedGamesBeforeEachGame = getTrackedGamesBeforeEachGame(trackingHistory || gameLog);

    for (const game of sortedGames) {
        // Ensure all players exist
        for (const p of (game.players || [])) {
            if (!players[p.name]) {
                players[p.name] = new Player(p.name);
            }
        }

        const seatsByPlayer = new Map((game.players || []).map(p => [p, ratingSeatsForPlayer(p)]));
        const ratingSeats = [...seatsByPlayer.values()].flat();
        const allGood = ratingSeats.filter(seat => seat.expectedTeam === "Good");
        const allEvil = ratingSeats.filter(seat => seat.expectedTeam === "Evil");
        const nonTravellerGood = allGood.filter(seat => !seat.isTraveller);
        const nonTravellerEvil = allEvil.filter(seat => !seat.isTraveller);
        const teamGood = nonTravellerGood.length ? nonTravellerGood : allGood;
        const teamEvil = nonTravellerEvil.length ? nonTravellerEvil : allEvil;

        // Calculate team averages (single-pool for backward compatibility + split Good/Evil Elo)
        const trackedGamesBeforeThisGame = trackedGamesBeforeEachGame.get(game.game_id);
        const avgGood = teamAverage(teamGood, players, trackedGamesBeforeThisGame, 'single');
        const avgEvil = teamAverage(teamEvil, players, trackedGamesBeforeThisGame, 'single');

        const splitAvgGood = teamAverage(teamGood, players, trackedGamesBeforeThisGame, 'Good');
        const splitAvgEvil = teamAverage(teamEvil, players, trackedGamesBeforeThisGame, 'Evil');

        // Calculate expected scores (with Good's baseline win-rate prior)
        const expGood = expectedGoodScore(avgGood, avgEvil);
        const expEvil = 1.0 - expGood;

        const splitExpGood = expectedGoodScore(splitAvgGood, splitAvgEvil);
        const splitExpEvil = 1.0 - splitExpGood;

        const hasOdds = teamGood.length > 0 && teamEvil.length > 0;
        const goodExpectedPct = splitExpGood * 100;
        const evilExpectedPct = splitExpEvil * 100;
        const winnerExpectedPct = game.winning_team === "Good" ? goodExpectedPct : evilExpectedPct;
        const effectiveAvgGood = splitAvgGood + GOOD_ELO_OFFSET;
        const underdogDeficit = game.winning_team === "Good"
            ? (splitAvgEvil - effectiveAvgGood)
            : (effectiveAvgGood - splitAvgEvil);

        gameOdds.set(game.game_id, {
            gameId: game.game_id,
            hasOdds,
            goodExpectedPct,
            evilExpectedPct,
            winnerExpectedPct,
            isUpset: hasOdds && winnerExpectedPct < 50 - 1e-6,
            isNotableUpset: hasOdds && winnerExpectedPct < 45 - 1e-6,
            avgGoodElo: splitAvgGood,
            avgEvilElo: splitAvgEvil,
            eloGap: Math.abs(splitAvgGood - splitAvgEvil),
            underdogDeficit,
            winningTeam: game.winning_team,
        });

        // Determine results
        const resultGood = game.winning_team === "Good" ? 1 : 0;
        const resultEvil = game.winning_team === "Evil" ? 1 : 0;

        // Update each player's rating
        for (const [p, seats] of seatsByPlayer) {
            const player = players[p.name];
            const ratingBefore = player.currentRating;
            const delta = seats.reduce((sum, seat) => {
                const expectation = seat.team === "Good" ? expGood : expEvil;
                const result = seat.team === "Good" ? resultGood : resultEvil;
                return sum + ELO_K_FACTOR * (result - expectation);
            }, 0);

            const newRating = ratingBefore + delta;
            player.currentRating = newRating;

            const goodBefore = player.goodRating;
            const evilBefore = player.evilRating;
            const goodDelta = seats.reduce((sum, seat) => {
                if (seat.team !== "Good") return sum;
                return sum + ELO_K_FACTOR_GOOD * (resultGood - splitExpGood);
            }, 0);
            const evilDelta = seats.reduce((sum, seat) => {
                if (seat.team !== "Evil") return sum;
                return sum + ELO_K_FACTOR_EVIL * (resultEvil - splitExpEvil);
            }, 0);
            const goodAfter = goodBefore + goodDelta;
            const evilAfter = evilBefore + evilDelta;
            player.goodRating = goodAfter;
            player.evilRating = evilAfter;

            const teams = new Set(seats.map(seat => seat.team));
            const recordTeam = teams.size > 1 ? "Both" : (teams.values().next().value || p.team);
            const win = recordTeam === "Good" || recordTeam === "Evil"
                ? recordTeam === game.winning_team
                : null;
            player.recordGame(
                game.game_id,
                game.date,
                p.team,
                p.role || "",
                win,
                ratingBefore,
                newRating,
                p.initial_team,
                p.roles,
                seats.map(seat => ({
                    role: seat.role,
                    team: seat.team,
                    initial_team: p.initial_team || seat.team
                })),
                game.winning_team,
                { goodBefore, goodAfter, evilBefore, evilAfter }
            );
        }
    }

    return { players, gameOdds };
}

/**
 * Recalculate all player ratings by replaying the game log.
 * @param {Array} gameLog - Array of game records
 * @returns {Object} Map of player name to Player object with calculated stats
 */
export function recalcAll(gameLog, trackingHistory = gameLog) {
    return replayGames(gameLog, trackingHistory).players;
}

/**
 * Compute pregame Elo win probabilities for every game using split Good/Evil Elo.
 * @param {Array} gameLog - Array of game records
 * @param {Array} trackingHistory - Full game history for provisional tracking
 * @returns {Map<number, Object>} Map from game_id to pregame win odds snapshot
 */
export function computeGameOdds(gameLog, trackingHistory = gameLog) {
    return replayGames(gameLog, trackingHistory).gameOdds;
}

/**
 * Format percentage for display.
 * @param {number|null} value - Percentage value or null
 * @returns {string} Formatted string
 */
export function pctToStr(value) {
    if (value === null || value === undefined) {
        return "N/A";
    }
    return value.toFixed(1);
}

/**
 * Get leaderboard data from players object, sorted by average of Good Elo and Evil Elo.
 * @param {Object} players - Map of player name to Player object
 * @param {number} minGames - Minimum games required to appear on leaderboard
 * @returns {Array} Sorted array of player data for leaderboard
 */
export function getLeaderboard(players, minGames = MIN_GAMES_FOR_LEADERBOARD) {
    const leaderboard = [];

    for (const [name, player] of Object.entries(players)) {
        if (player.gamesOverall < minGames) {
            continue;
        }

        const winPcts = player.getWinPercentages();
        const avgRating = (player.goodRating + player.evilRating) / 2;

        leaderboard.push({
            name: player.name,
            rating: avgRating,
            avgRating,
            goodRating: player.goodRating,
            evilRating: player.evilRating,
            singleRating: player.currentRating,
            gamesPlayed: player.gamesOverall,
            overallWinPct: winPcts.overall,
            goodWinPct: winPcts.good,
            evilWinPct: winPcts.evil,
            ratingHistory: player.splitRatingHistory.length ? player.splitRatingHistory : player.ratingHistory,
            splitRatingHistory: player.splitRatingHistory,
            singleRatingHistory: player.ratingHistory,
            gameHistory: player.gameHistory,
        });
    }

    // Sort by average of Good Elo and Evil Elo (highest first)
    leaderboard.sort((a, b) => b.rating - a.rating);

    // Add rank
    leaderboard.forEach((player, index) => {
        player.rank = index + 1;
    });

    return leaderboard;
}

/**
 * Calculate rating delta for a player over a game range.
 * @param {Object} player - Player object from leaderboard
 * @param {number} startGame - Starting game number
 * @param {number} endGame - Ending game number
 * @returns {number|null} Rating delta or null if can't calculate
 */
export function getRatingDelta(player, startGame, endGame) {
    if (startGame === null || endGame === null) {
        return null;
    }

    const history = (player.splitRatingHistory && player.splitRatingHistory.length)
        ? player.splitRatingHistory
        : player.ratingHistory;
    if (!history || history.length === 0) {
        return null;
    }

    // Find rating before start_game
    let ratingBefore = DEFAULT_RATING;
    for (const entry of history) {
        if (entry.gameNumber < startGame) {
            ratingBefore = entry.rating;
        } else {
            break;
        }
    }

    // Find rating after end_game
    let ratingAfter = null;
    for (const entry of history) {
        if (entry.gameNumber === endGame) {
            ratingAfter = entry.rating;
            break;
        } else if (entry.gameNumber > endGame) {
            break;
        }
    }

    // If we didn't find at end_game, try to find closest <= end_game
    if (ratingAfter === null) {
        for (let i = history.length - 1; i >= 0; i--) {
            if (history[i].gameNumber <= endGame) {
                ratingAfter = history[i].rating;
                break;
            }
        }
    }

    if (ratingAfter === null) {
        return null;
    }

    return ratingAfter - ratingBefore;
}

