import test from 'node:test';
import assert from 'node:assert/strict';
import { recalcAll, getLeaderboard, computeGameOdds, getRatingDelta } from './elo.js';
import {
    computePlayerFormAndElo,
    computePlayerConnections,
    computeBiggestUpsets,
    computeRoleMatchups,
    computeStorytellerBreakdowns,
} from './advancedStats.mjs';

const mkGame = (id, winning_team, players, { script = 'Trouble Brewing', st = 'Alex', date = '2026-11-01' } = {}) => ({
    game_id: id,
    date,
    game_mode: script,
    story_teller: st,
    winning_team,
    players,
});

test('split Good/Evil Elo tracks each side separately and leaderboard sorts by average Elo', () => {
    const games = [
        mkGame(1, 'Good', [
            { name: 'Максим', role: 'Chef', team: 'Good' },
            { name: 'Лиза', role: 'Imp', team: 'Evil' },
        ]),
        mkGame(2, 'Evil', [
            { name: 'Максим', role: 'Imp', team: 'Evil' },
            { name: 'Лиза', role: 'Chef', team: 'Good' },
        ]),
    ];

    const players = recalcAll(games);
    // Максим won once as Good and once as Evil
    assert.ok(players['Максим'].goodRating > 1500);
    assert.ok(players['Максим'].evilRating > 1500);
    assert.ok(Math.abs(players['Максим'].avgRating - (players['Максим'].goodRating + players['Максим'].evilRating) / 2) < 1e-9);

    // Лиза lost once as Evil and once as Good
    assert.ok(players['Лиза'].goodRating < 1500);
    assert.ok(players['Лиза'].evilRating < 1500);

    const board = getLeaderboard(players, 1);
    assert.equal(board[0].name, 'Максим');
    assert.equal(board[1].name, 'Лиза');
    assert.ok(Math.abs(board[0].rating - board[0].avgRating) < 1e-9);
    assert.ok(Math.abs(board[0].rating - (board[0].goodRating + board[0].evilRating) / 2) < 1e-9);

    const delta = getRatingDelta(board[0], 1, 2);
    assert.ok(delta > 0);
});

test('computePlayerFormAndElo computes peak, lowest, streaks, and last-10 form', () => {
    const results = ['Good', 'Good', 'Evil', 'Evil', 'Evil', 'Good'];
    const games = results.map((winner, i) => mkGame(i + 1, winner, [
        { name: 'Максим', role: 'Chef', team: 'Good' },
        { name: 'Лиза', role: 'Imp', team: 'Evil' },
    ]));
    const players = recalcAll(games);
    const form = computePlayerFormAndElo(players['Максим']);

    assert.equal(form.peakGameId, 2);
    assert.equal(form.lowestGameId, 5);
    assert.equal(form.longestWinStreak, 2);
    assert.equal(form.longestLossStreak, 3);
    assert.deepEqual(form.currentStreak, { type: 'W', count: 1 });
    assert.equal(form.last10.games, 6);
    assert.equal(form.last10.wins, 3);
    assert.equal(form.last10.losses, 3);
    assert.equal(form.last10.winPct, 50);
});

test('computePlayerConnections identifies best teammates and biggest rivals', () => {
    const games = [
        mkGame(1, 'Good', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'B', role: 'Empath', team: 'Good' },
            { name: 'C', role: 'Imp', team: 'Evil' },
        ]),
        mkGame(2, 'Good', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'B', role: 'Empath', team: 'Good' },
            { name: 'C', role: 'Imp', team: 'Evil' },
        ]),
        mkGame(3, 'Evil', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'D', role: 'Empath', team: 'Good' },
            { name: 'E', role: 'Imp', team: 'Evil' },
        ]),
        mkGame(4, 'Evil', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'D', role: 'Empath', team: 'Good' },
            { name: 'E', role: 'Imp', team: 'Evil' },
        ]),
        mkGame(5, 'Evil', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'D', role: 'Empath', team: 'Good' },
            { name: 'E', role: 'Imp', team: 'Evil' },
        ]),
    ];

    const conn = computePlayerConnections(games, 'A', { minGames: 2, limit: 3 });
    assert.equal(conn.bestTeammates[0].name, 'B');
    assert.equal(conn.bestTeammates[0].winPct, 100);
    assert.equal(conn.biggestRivals[0].name, 'E');
    assert.equal(conn.biggestRivals[0].winPct, 0);
    assert.deepEqual(conn.biggestRivals[0].gameIds, [3, 4, 5]);
});

test('computeGameOdds and computeBiggestUpsets identify underdog victories', () => {
    const games = [
        mkGame(1, 'Good', [
            { name: 'Максим', role: 'Chef', team: 'Good' },
            { name: 'Лиза', role: 'Imp', team: 'Evil' },
        ]),
        mkGame(2, 'Good', [
            { name: 'Максим', role: 'Chef', team: 'Good' },
            { name: 'Лиза', role: 'Imp', team: 'Evil' },
        ]),
        mkGame(3, 'Good', [
            { name: 'Максим', role: 'Chef', team: 'Good' },
            { name: 'Лиза', role: 'Imp', team: 'Evil' },
        ]),
        // Game 4: Лиза is now the pregame underdog on Evil and wins -> upset!
        mkGame(4, 'Evil', [
            { name: 'Максим', role: 'Chef', team: 'Good' },
            { name: 'Лиза', role: 'Imp', team: 'Evil' },
        ]),
    ];

    const odds = computeGameOdds(games);
    const g4 = odds.get(4);
    assert.ok(g4.hasOdds);
    assert.ok(g4.evilExpectedPct < 50);
    assert.equal(g4.isUpset, true);

    const upsets = computeBiggestUpsets(games, odds);
    assert.equal(upsets.length, 1);
    assert.equal(upsets[0].gameId, 4);
    assert.equal(upsets[0].winningTeam, 'Evil');
});

test('computeRoleMatchups calculates Demon vs Good counters and Evil duos', () => {
    const games = [
        mkGame(1, 'Good', [
            { name: 'A', role: 'Empath', team: 'Good' },
            { name: 'B', role: 'Imp', team: 'Evil' },
            { name: 'C', role: 'Poisoner', team: 'Evil' },
        ]),
        mkGame(2, 'Good', [
            { name: 'A', role: 'Empath', team: 'Good' },
            { name: 'B', role: 'Imp', team: 'Evil' },
            { name: 'C', role: 'Poisoner', team: 'Evil' },
        ]),
        mkGame(3, 'Evil', [
            { name: 'A', role: 'Empath', team: 'Good' },
            { name: 'B', role: 'Imp', team: 'Evil' },
            { name: 'C', role: 'Poisoner', team: 'Evil' },
        ]),
    ];

    const counters = computeRoleMatchups(games, { type: 'demon-vs-good', minGames: 3 });
    assert.equal(counters.length, 1);
    assert.equal(counters[0].roleA, 'Imp');
    assert.equal(counters[0].roleB, 'Empath');
    assert.equal(counters[0].goodWins, 2);
    assert.equal(counters[0].primarySide, 'Good');

    const duos = computeRoleMatchups(games, { type: 'evil-duo', minGames: 3 });
    assert.equal(duos.length, 1);
    assert.equal(duos[0].roleA, 'Imp');
    assert.equal(duos[0].roleB, 'Poisoner');
    assert.equal(duos[0].evilWins, 1);
    assert.equal(duos[0].primarySide, 'Evil');
});

test('computeStorytellerBreakdowns computes avg players (excluding Travellers), top script, and size buckets', () => {
    const games = [
        mkGame(1, 'Good', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'B', role: 'Empath', team: 'Good' },
            { name: 'C', role: 'Imp', team: 'Evil' },
            { name: 'T', role: 'Scapegoat', team: 'Good' }, // Traveller excluded from seat count -> 3
        ], { script: 'Trouble Brewing', st: 'Alex' }),
        mkGame(2, 'Evil', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'B', role: 'Empath', team: 'Good' },
            { name: 'C', role: 'Butler', team: 'Good' },
            { name: 'D', role: 'Poisoner', team: 'Evil' },
            { name: 'E', role: 'Imp', team: 'Evil' },
        ], { script: 'Trouble Brewing', st: 'Alex+Sam' }),
        mkGame(3, 'Good', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'B', role: 'Empath', team: 'Good' },
            { name: 'C', role: 'Butler', team: 'Good' },
            { name: 'D', role: 'Poisoner', team: 'Evil' },
            { name: 'E', role: 'Imp', team: 'Evil' },
        ], { script: 'Sects & Violets', st: 'Alex' }),
    ];

    const breakdowns = computeStorytellerBreakdowns(games);
    assert.equal(breakdowns.Alex.topScript, 'Trouble Brewing');
    assert.equal(breakdowns.Alex.topScriptGames, 2);
    assert.ok(Math.abs(breakdowns.Alex.avgPlayers - (3 + 5 + 5) / 3) < 1e-9);
    assert.equal(breakdowns.Alex.scripts.length, 2);
    assert.equal(breakdowns.Alex.sizes.length, 2);
    assert.equal(breakdowns.Sam.avgPlayers, 5);
});
