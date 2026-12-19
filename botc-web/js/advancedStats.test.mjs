import test from 'node:test';
import assert from 'node:assert/strict';
import { recalcAll, replayGames, getLeaderboard, computeGameOdds, getRatingDelta } from './elo.js';
import {
    computePlayerFormAndElo,
    computePlayerConnections,
    computePlayerRoleTypeStats,
    computeGlobalPlayerPairs,
    computeBiggestUpsets,
    computeRoleMatchups,
    computeStorytellerBreakdowns,
    computeHallOfFame,
    computePlayerPersonalInsights,
    computeMetaTrends,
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

test('computePlayerConnections weights sample size via Wilson score so 45/50 beats 4/4', () => {
    const games = [];
    let id = 1;
    // SmallSample: 4/4 wins together (100%), SmallRival: 0/4 against (100% rival winrate)
    for (let i = 0; i < 4; i++) {
        games.push(mkGame(id++, 'Good', [
            { name: 'Hero', role: 'Chef', team: 'Good' },
            { name: 'SmallSample', role: 'Empath', team: 'Good' },
            { name: 'DummyEvil', role: 'Imp', team: 'Evil' },
        ]));
        games.push(mkGame(id++, 'Evil', [
            { name: 'Hero', role: 'Chef', team: 'Good' },
            { name: 'SmallRival', role: 'Imp', team: 'Evil' },
        ]));
    }
    // ProvenPartner: 45/50 wins together (90%), ProvenRival: 5/50 against (90% rival winrate)
    for (let i = 0; i < 50; i++) {
        games.push(mkGame(id++, i < 45 ? 'Good' : 'Evil', [
            { name: 'Hero', role: 'Chef', team: 'Good' },
            { name: 'ProvenPartner', role: 'Empath', team: 'Good' },
            { name: 'OtherEvil', role: 'Imp', team: 'Evil' },
        ]));
        games.push(mkGame(id++, i < 45 ? 'Evil' : 'Good', [
            { name: 'Hero', role: 'Chef', team: 'Good' },
            { name: 'ProvenRival', role: 'Imp', team: 'Evil' },
        ]));
    }

    const conn = computePlayerConnections(games, 'Hero', { minGames: 3, limit: 3 });
    assert.equal(conn.bestTeammates[0].name, 'ProvenPartner');
    assert.equal(conn.bestTeammates[1].name, 'SmallSample');
    assert.ok(conn.bestTeammates[0].score > conn.bestTeammates[1].score);

    assert.equal(conn.biggestRivals[0].name, 'ProvenRival');
    assert.equal(conn.biggestRivals[1].name, 'SmallRival');
    assert.ok(conn.biggestRivals[0].score > conn.biggestRivals[1].score);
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

test('computeRoleMatchups adjusts for script baseline win rate and weights sample size', () => {
    const games = [];
    let id = 1;

    // Script A (Good-biased: 80% Good overall across 20 games)
    // Imp vs Monk appears in 10 of them and wins 8/10 (80%) -> 0% lift over Script A baseline!
    for (let i = 0; i < 10; i++) {
        games.push(mkGame(id++, i < 8 ? 'Good' : 'Evil', [
            { name: 'A', role: 'Monk', team: 'Good' },
            { name: 'B', role: 'Imp', team: 'Evil' },
        ], { script: 'Good Biased Script' }));
    }
    // 10 more Script A games with Chef (also 8/10 Good -> keeps Script A at 80% Good)
    for (let i = 0; i < 10; i++) {
        games.push(mkGame(id++, i < 8 ? 'Good' : 'Evil', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'B', role: 'Imp', team: 'Evil' },
        ], { script: 'Good Biased Script' }));
    }

    // Script B (Balanced: 50% Good overall across 40 games)
    // Vortox vs ProvenCounter: 18/20 Good (90% vs 50% baseline -> +40% raw lift, weighted +30.8%)
    for (let i = 0; i < 20; i++) {
        games.push(mkGame(id++, i < 18 ? 'Good' : 'Evil', [
            { name: 'A', role: 'Empath', team: 'Good' },
            { name: 'B', role: 'Vortox', team: 'Evil' },
        ], { script: 'Balanced Script' }));
    }
    // Vortox vs SmallSample: 4/4 Good (100% vs 50% baseline -> +50% raw lift, weighted +20.0%)
    for (let i = 0; i < 4; i++) {
        games.push(mkGame(id++, 'Good', [
            { name: 'A', role: 'Artist', team: 'Good' },
            { name: 'B', role: 'Vortox', team: 'Evil' },
        ], { script: 'Balanced Script' }));
    }
    // Balance Script B back to 50% Good (22 Good so far out of 24 -> add 16 Evil wins with Butler)
    for (let i = 0; i < 16; i++) {
        games.push(mkGame(id++, 'Evil', [
            { name: 'A', role: 'Butler', team: 'Good' },
            { name: 'B', role: 'Vortox', team: 'Evil' },
        ], { script: 'Balanced Script' }));
    }
    // Note: Script B has 22 Good / 40 games = 55.0% baseline

    const counters = computeRoleMatchups(games, { type: 'demon-vs-good', minGames: 3 });
    const empath = counters.find(c => c.roleB === 'Empath');
    const artist = counters.find(c => c.roleB === 'Artist');
    const monk = counters.find(c => c.roleB === 'Monk');

    // Script-biased Monk (80% Good on an 80% Good script) has 0 lift
    assert.ok(Math.abs(monk.expectedGoodPct - 80) < 1e-9);
    assert.ok(Math.abs(monk.rawLift) < 1e-9);
    assert.ok(Math.abs(monk.weightedLift) < 1e-9);

    // Proven counter (18/20 = 90% vs 55% baseline) outranks small-sample 4/4 (100% vs 55% baseline)
    // AND both outrank script-biased Monk (80% on 80% script)
    assert.equal(counters[0].roleB, 'Empath');
    assert.equal(counters[1].roleB, 'Artist');
    assert.ok(empath.weightedLift > artist.weightedLift);
    assert.ok(artist.weightedLift > monk.weightedLift);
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

test('computePlayerRoleTypeStats aggregates win rates by Townsfolk, Outsiders, Minions, Demons, and optional Travellers', () => {
    const games = [
        mkGame(1, 'Good', [{ name: 'Alice', role: 'Empath', team: 'Good' }, { name: 'Bob', role: 'Imp', team: 'Evil' }]),
        mkGame(2, 'Evil', [{ name: 'Alice', role: 'Chef', team: 'Good' }, { name: 'Bob', role: 'Imp', team: 'Evil' }]),
        mkGame(3, 'Good', [{ name: 'Alice', role: 'Drunk', team: 'Good' }, { name: 'Bob', role: 'Imp', team: 'Evil' }]),
        mkGame(4, 'Evil', [{ name: 'Alice', role: 'Poisoner', team: 'Evil' }, { name: 'Bob', role: 'Chef', team: 'Good' }]),
        mkGame(5, 'Evil', [{ name: 'Alice', role: 'Imp', team: 'Evil' }, { name: 'Bob', role: 'Chef', team: 'Good' }]),
        mkGame(6, 'Good', [{ name: 'Alice', role: 'Imp', team: 'Evil' }, { name: 'Bob', role: 'Chef', team: 'Good' }]),
    ];

    const stats = computePlayerRoleTypeStats(games, 'Alice');
    assert.equal(stats.length, 4); // No Travellers played -> 4 core role types only
    const byType = Object.fromEntries(stats.map(s => [s.type, s]));
    assert.equal(byType.Townsfolk.games, 2);
    assert.equal(byType.Townsfolk.wins, 1);
    assert.equal(byType.Townsfolk.winPct, 50);
    assert.equal(byType.Outsiders.games, 1);
    assert.equal(byType.Outsiders.wins, 1);
    assert.equal(byType.Minions.games, 1);
    assert.equal(byType.Minions.wins, 1);
    assert.equal(byType.Demons.games, 2);
    assert.equal(byType.Demons.wins, 1);

    // Adding a Traveller game includes the 5th Travellers card
    const withTrav = computePlayerRoleTypeStats([
        ...games,
        mkGame(7, 'Good', [{ name: 'Alice', role: 'Beggar', team: 'Good' }, { name: 'Bob', role: 'Imp', team: 'Evil' }]),
    ], 'Alice');
    assert.equal(withTrav.length, 5);
    assert.equal(withTrav[4].type, 'Travellers');
    assert.equal(withTrav[4].wins, 1);
});

test('computeGlobalPlayerPairs adjusts for player base win rates, weights sample size, and excludes Chair', () => {
    const games = [];
    let id = 1;

    // Establish independent Good & Evil baselines against neutral opponents:
    // Ace & Ace2 are strong (~85% Good, ~85% Evil); Rookie is weak (~15% Good, ~15% Evil);
    // MidA & MidB are average (~50% Good).
    for (let i = 0; i < 20; i++) {
        games.push(mkGame(id++, i < 17 ? 'Good' : 'Evil', [
            { name: 'Ace', role: 'Chef', team: 'Good' },
            { name: 'Neutral1', role: 'Imp', team: 'Evil' },
            { name: 'Стул', role: 'Butler', team: 'Good' },
        ]));
        games.push(mkGame(id++, i < 17 ? 'Good' : 'Evil', [
            { name: 'Ace2', role: 'Chef', team: 'Good' },
            { name: 'Neutral2', role: 'Imp', team: 'Evil' },
        ]));
        games.push(mkGame(id++, i < 17 ? 'Evil' : 'Good', [
            { name: 'Neutral1', role: 'Chef', team: 'Good' },
            { name: 'Ace2', role: 'Imp', team: 'Evil' },
        ]));
        games.push(mkGame(id++, i < 3 ? 'Good' : 'Evil', [
            { name: 'Rookie', role: 'Chef', team: 'Good' },
            { name: 'Neutral2', role: 'Imp', team: 'Evil' },
        ]));
        games.push(mkGame(id++, i < 3 ? 'Evil' : 'Good', [
            { name: 'Neutral1', role: 'Chef', team: 'Good' },
            { name: 'Rookie', role: 'Imp', team: 'Evil' },
        ]));
    }
    for (let i = 0; i < 16; i++) {
        games.push(mkGame(id++, i < 8 ? 'Good' : 'Evil', [
            { name: 'MidA', role: 'Chef', team: 'Good' },
            { name: 'Neutral1', role: 'Imp', team: 'Evil' },
        ]));
        games.push(mkGame(id++, i < 8 ? 'Good' : 'Evil', [
            { name: 'MidB', role: 'Chef', team: 'Good' },
            { name: 'Neutral2', role: 'Imp', team: 'Evil' },
        ]));
    }

    // Genuine synergy duo: MidA & MidB (~50% individual baselines) win 9/10 (90%) together
    for (let i = 0; i < 10; i++) {
        games.push(mkGame(id++, i < 9 ? 'Good' : 'Evil', [
            { name: 'MidA', role: 'Chef', team: 'Good' },
            { name: 'MidB', role: 'Empath', team: 'Good' },
            { name: 'Neutral1', role: 'Imp', team: 'Evil' },
        ]));
    }
    // Predictable strong duo + predictable strong-vs-weak rivalry:
    // Ace & Ace2 (~85% each) beat Rookie (~15%) 9/10 times — high raw win rate, near-zero lift over baseline
    for (let i = 0; i < 10; i++) {
        games.push(mkGame(id++, i < 9 ? 'Good' : 'Evil', [
            { name: 'Ace', role: 'Chef', team: 'Good' },
            { name: 'Ace2', role: 'Empath', team: 'Good' },
            { name: 'Rookie', role: 'Imp', team: 'Evil' },
        ]));
    }
    // Unexpected giant-slayer rivalry: Rookie (~15% Good) beats Ace2 (~85% Evil) 7/8 (87.5%)
    for (let i = 0; i < 8; i++) {
        games.push(mkGame(id++, i < 7 ? 'Good' : 'Evil', [
            { name: 'Rookie', role: 'Chef', team: 'Good' },
            { name: 'Ace2', role: 'Imp', team: 'Evil' },
        ]));
    }

    const { bestDuos, fiercestRivals } = computeGlobalPlayerPairs(games, { minGames: 5, limit: 15 });

    // Chair excluded completely
    assert.ok(bestDuos.every(d => d.playerA !== 'Стул' && d.playerB !== 'Стул'));
    assert.ok(fiercestRivals.every(r => r.leader !== 'Стул' && r.opponent !== 'Стул'));

    // Genuine synergy duo MidA & MidB outranks two already-strong players Ace & Ace2
    const midDuo = bestDuos.find(d => d.playerA === 'MidA' && d.playerB === 'MidB');
    const aceDuo = bestDuos.find(d => d.playerA === 'Ace' && d.playerB === 'Ace2');
    assert.ok(midDuo && aceDuo);
    assert.ok(midDuo.weightedLift > aceDuo.weightedLift);
    assert.equal(bestDuos[0].playerA, 'MidA');
    assert.equal(bestDuos[0].playerB, 'MidB');

    // Unexpected rivalry (Rookie beating Ace2) outranks predictable Ace beating Rookie
    const giantSlayer = fiercestRivals.find(r => r.leader === 'Rookie' && r.opponent === 'Ace2');
    const predictable = fiercestRivals.find(r =>
        (r.leader === 'Ace' && r.opponent === 'Rookie') || (r.leader === 'Rookie' && r.opponent === 'Ace')
    );
    assert.ok(giantSlayer);
    assert.ok(!predictable || giantSlayer.weightedLift > predictable.weightedLift);
});

test('replayGames matches recalcAll and computeGameOdds in a single pass', () => {
    const games = [
        mkGame(1, 'Good', [
            { name: 'Alice', role: 'Chef', team: 'Good' },
            { name: 'Bob', role: 'Imp', team: 'Evil' },
        ]),
        mkGame(2, 'Evil', [
            { name: 'Alice', role: 'Chef', team: 'Good' },
            { name: 'Bob', role: 'Imp', team: 'Evil' },
        ]),
        mkGame(3, 'Good', [
            { name: 'Alice', role: 'Imp', team: 'Evil' },
            { name: 'Bob', role: 'Chef', team: 'Good' },
        ]),
    ];

    const replayed = replayGames(games);
    const playersOnly = recalcAll(games);
    const oddsOnly = computeGameOdds(games);

    assert.equal(replayed.players.Alice.avgRating, playersOnly.Alice.avgRating);
    assert.equal(replayed.players.Bob.evilRating, playersOnly.Bob.evilRating);
    assert.deepEqual([...replayed.gameOdds.entries()], [...oddsOnly.entries()]);
});

test('computeHallOfFame computes all 10 awards, respects minGames, uses initial alignment, and excludes Chair', () => {
    const games = [];
    let id = 1;

    // 6 games:
    // - Alice: always Good (3 wins, 3 losses) with 6 unique Good roles, strong Good Elo; also plays 3 Evil games (loses all) -> Good Specialist & Role Collector
    // - Bob: starts Evil in 7/9 games (Imp in 6/9), wins Evil games, loses Good games -> Evil Magnet, Demon Magnet, Evil Mastermind
    // - Charlie: starts Evil once and turns Good (initial_team: 'Evil', team: 'Good') — counts as Evil draw
    // - Underdog: loses first 5 games, then wins game 6 as pregame underdog -> Longest Loss Streak + Giant Slayer
    // - ShortTimer: only 2 games -> filtered out when minGames = 5
    // - Стул: in every game -> always excluded
    const aliceGoodRoles = ['Chef', 'Empath', 'Monk', 'Slayer', 'Ravenkeeper', 'Virgin'];
    for (let i = 0; i < 6; i++) {
        // Games 1..4: Good wins (Alice on Good gets 4-win streak & high Good Elo; Bob on Evil loses)
        // Games 5..6: Evil wins (Bob on Evil gets upset wins!)
        const winner = i < 4 ? 'Good' : 'Evil';
        games.push(mkGame(id++, winner, [
            { name: 'Alice', role: aliceGoodRoles[i], team: 'Good', initial_team: 'Good' },
            { name: 'Underdog', role: 'Butler', team: 'Evil', initial_team: 'Evil' },
            { name: 'Bob', role: 'Imp', team: 'Evil', initial_team: 'Evil' },
            { name: 'Charlie', role: 'Empath', team: 'Good', initial_team: i === 0 ? 'Evil' : 'Good' },
            { name: 'Стул', role: 'Soldier', team: 'Good' },
            ...(i < 2 ? [{ name: 'ShortTimer', role: 'Washerwoman', team: 'Good' }] : []),
        ]));
    }
    // 3 more games where Alice plays Evil and loses, Bob plays Evil (Imp) and wins -> Bob becomes Evil Mastermind, Alice becomes Good Specialist
    for (let i = 0; i < 3; i++) {
        games.push(mkGame(id++, 'Evil', [
            { name: 'Charlie', role: 'Chef', team: 'Good', initial_team: 'Good' },
            { name: 'Underdog', role: 'Empath', team: 'Good', initial_team: 'Good' },
            { name: 'Bob', role: 'Imp', team: 'Evil', initial_team: 'Evil' },
            { name: 'Стул', role: 'Butler', team: 'Good' },
        ]));
    }
    for (let i = 0; i < 3; i++) {
        games.push(mkGame(id++, 'Good', [
            { name: 'Bob', role: 'Chef', team: 'Good', initial_team: 'Good' },
            { name: 'Charlie', role: 'Empath', team: 'Good', initial_team: 'Good' },
            { name: 'Alice', role: 'Poisoner', team: 'Evil', initial_team: 'Evil' },
            { name: 'Underdog', role: 'Imp', team: 'Evil', initial_team: 'Evil' },
        ]));
    }

    const { players, gameOdds } = replayGames(games);
    const hof = computeHallOfFame(games, players, gameOdds, { minGames: 5, podiumSize: 3 });

    assert.equal(hof.awards.length, 10);
    assert.equal(hof.minGames, 5);

    const byId = Object.fromEntries(hof.awards.map(a => [a.id, a.entries]));

    // Chair and ShortTimer (< 5 games) never appear in any podium
    for (const award of hof.awards) {
        assert.ok(award.entries.every(e => e.player !== 'Стул' && e.player !== 'ShortTimer'));
    }

    // Peak Elo & Most Games populated
    assert.ok(byId['peak-elo'].length >= 1);
    assert.equal(byId['most-games'][0].value, 12); // Bob, Charlie, Underdog played all 12

    // Win streak: Alice started with 4 straight Good wins (or Bob with 5 straight Evil wins in games 5..9)
    assert.equal(byId['win-streak'][0].player, 'Bob');
    assert.equal(byId['win-streak'][0].value, 8); // Games 5..12 (Evil wins 5..9, Good wins 10..12)

    // Loss streak: Underdog lost 1..4 (Evil), won 5..6 (Evil), lost 7..12 (Good then Evil) -> 6 losses
    assert.equal(byId['loss-streak'][0].player, 'Underdog');
    assert.equal(byId['loss-streak'][0].value, 6);

    // Giant Slayer: game 5 Evil upset after 4 straight Good wins -> Bob & Underdog gained upset Elo
    assert.ok(byId['giant-slayer'].length >= 1);
    assert.ok(byId['giant-slayer'][0].value > 0);
    assert.ok(byId['giant-slayer'][0].upsetWins >= 1);

    // Good Specialist vs Evil Mastermind
    assert.equal(byId['good-specialist'][0].player, 'Alice');
    assert.equal(byId['evil-mastermind'][0].player, 'Bob');

    // Evil Magnet & Demon Magnet: Bob started Evil & Imp in 9/12 games (75%)
    assert.equal(byId['evil-magnet'][0].player, 'Bob');
    assert.equal(byId['evil-magnet'][0].count, 9);
    assert.equal(byId['demon-magnet'][0].player, 'Bob');
    assert.equal(byId['demon-magnet'][0].count, 9);

    // Role Collector: Alice played 7 unique starting roles (6 Townsfolk + Poisoner)
    assert.equal(byId['role-collector'][0].player, 'Alice');
    assert.equal(byId['role-collector'][0].value, 7);

    // Raising minGames to 10 excludes Alice (9 games)
    const hof10 = computeHallOfFame(games, players, gameOdds, { minGames: 10 });
    assert.ok(hof10.awards.every(a => a.entries.every(e => e.player !== 'Alice')));
});

test('computePlayerPersonalInsights computes draw rates, clutch split, storytellers, best size (no Travellers), and signature/cursed roles', () => {
    const games = [
        // 3 games with ST Alex, 4 seats (plus a Traveller in game 1 that must not inflate seat count), Alice as Empath -> 3/3 Good wins
        mkGame(1, 'Good', [
            { name: 'Alice', role: 'Empath', team: 'Good', initial_team: 'Good' },
            { name: 'Bob', role: 'Chef', team: 'Good', initial_team: 'Good' },
            { name: 'Carol', role: 'Monk', team: 'Good', initial_team: 'Good' },
            { name: 'Dave', role: 'Imp', team: 'Evil', initial_team: 'Evil' },
            { name: 'Trav', role: 'Beggar', team: 'Good', initial_team: 'Good' }, // Traveller excluded -> 4 seats
        ], { st: 'Alex' }),
        mkGame(2, 'Good', [
            { name: 'Alice', role: 'Empath', team: 'Good', initial_team: 'Good' },
            { name: 'Bob', role: 'Chef', team: 'Good', initial_team: 'Good' },
            { name: 'Carol', role: 'Monk', team: 'Good', initial_team: 'Good' },
            { name: 'Dave', role: 'Imp', team: 'Evil', initial_team: 'Evil' },
        ], { st: 'Alex' }),
        mkGame(3, 'Good', [
            { name: 'Alice', role: 'Empath', team: 'Good', initial_team: 'Good' },
            { name: 'Bob', role: 'Chef', team: 'Good', initial_team: 'Good' },
            { name: 'Carol', role: 'Monk', team: 'Good', initial_team: 'Good' },
            { name: 'Dave', role: 'Imp', team: 'Evil', initial_team: 'Evil' },
        ], { st: 'Alex' }),
        // 3 games with ST Sam, 5 seats, Alice as Imp (Evil) -> loses 2, wins 1 (on game 6 as underdog)
        mkGame(4, 'Good', [
            { name: 'Alice', role: 'Imp', team: 'Evil', initial_team: 'Evil' },
            { name: 'Bob', role: 'Chef', team: 'Good', initial_team: 'Good' },
            { name: 'Carol', role: 'Monk', team: 'Good', initial_team: 'Good' },
            { name: 'Dave', role: 'Slayer', team: 'Good', initial_team: 'Good' },
            { name: 'Eve', role: 'Poisoner', team: 'Evil', initial_team: 'Evil' },
        ], { st: 'Sam' }),
        mkGame(5, 'Good', [
            { name: 'Alice', role: 'Imp', team: 'Evil', initial_team: 'Evil' },
            { name: 'Bob', role: 'Chef', team: 'Good', initial_team: 'Good' },
            { name: 'Carol', role: 'Monk', team: 'Good', initial_team: 'Good' },
            { name: 'Dave', role: 'Slayer', team: 'Good', initial_team: 'Good' },
            { name: 'Eve', role: 'Poisoner', team: 'Evil', initial_team: 'Evil' },
        ], { st: 'Sam' }),
        mkGame(6, 'Evil', [
            { name: 'Alice', role: 'Imp', team: 'Evil', initial_team: 'Evil' },
            { name: 'Bob', role: 'Chef', team: 'Good', initial_team: 'Good' },
            { name: 'Carol', role: 'Monk', team: 'Good', initial_team: 'Good' },
            { name: 'Dave', role: 'Slayer', team: 'Good', initial_team: 'Good' },
            { name: 'Eve', role: 'Poisoner', team: 'Evil', initial_team: 'Evil' },
        ], { st: 'Sam' }),
    ];

    const { gameOdds } = replayGames(games);
    const insights = computePlayerPersonalInsights(games, 'Alice', gameOdds);

    // Alice started Evil 3/6 (50%) and Demon 3/6 (50%), both above group average
    assert.equal(insights.evilDraw.games, 6);
    assert.equal(insights.evilDraw.count, 3);
    assert.equal(insights.evilDraw.pct, 50);
    assert.ok(insights.evilDraw.diff > 0);
    assert.equal(insights.demonDraw.count, 3);
    assert.equal(insights.demonDraw.pct, 50);
    assert.ok(insights.demonDraw.diff > 0);

    // Best Storyteller: Alex (3/3 = 100%), Worst Storyteller: Sam (1/3 = 33.3%)
    assert.equal(insights.bestStoryteller.name, 'Alex');
    assert.equal(insights.bestStoryteller.winPct, 100);
    assert.equal(insights.worstStoryteller.name, 'Sam');
    assert.equal(insights.worstStoryteller.wins, 1);

    // Best Table Size: 4 seats (Traveller in game 1 excluded so all 3 Alex games count as 4 seats)
    assert.equal(insights.bestSize.size, 4);
    assert.equal(insights.bestSize.games, 3);
    assert.equal(insights.bestSize.winPct, 100);

    // Signature Role: Empath (3/3), Cursed Role: Imp (1/3)
    assert.equal(insights.signatureRole.role, 'Empath');
    assert.equal(insights.signatureRole.wins, 3);
    assert.equal(insights.cursedRole.role, 'Imp');
    assert.equal(insights.cursedRole.wins, 1);

    // Clutch split recorded both favorite and underdog games
    assert.ok(insights.clutch.favorite.games + insights.clutch.underdog.games === 6);
    assert.ok(insights.clutch.underdog.games >= 1);
});

test('computeMetaTrends computes rolling Good win rate and monthly aggregates', () => {
    const games = [
        mkGame(1, 'Good', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'B', role: 'Empath', team: 'Good' },
            { name: 'C', role: 'Imp', team: 'Evil' },
            { name: 'T', role: 'Beggar', team: 'Good' }, // Traveller excluded -> 3 seats
        ], { script: 'Trouble Brewing', date: '2026-09-10' }),
        mkGame(2, 'Evil', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'B', role: 'Empath', team: 'Good' },
            { name: 'C', role: 'Butler', team: 'Good' },
            { name: 'D', role: 'Poisoner', team: 'Evil' },
            { name: 'E', role: 'Imp', team: 'Evil' },
        ], { script: 'Trouble Brewing', date: '2026-09-20' }),
        mkGame(3, 'Evil', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'B', role: 'Empath', team: 'Good' },
            { name: 'C', role: 'Butler', team: 'Good' },
            { name: 'D', role: 'Poisoner', team: 'Evil' },
            { name: 'E', role: 'Imp', team: 'Evil' },
        ], { script: 'Sects & Violets', date: '2026-10-05' }),
        mkGame(4, 'Good', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'B', role: 'Empath', team: 'Good' },
            { name: 'C', role: 'Butler', team: 'Good' },
            { name: 'D', role: 'Poisoner', team: 'Evil' },
            { name: 'E', role: 'Imp', team: 'Evil' },
        ], { script: 'Sects & Violets', date: '2026-10-12' }),
        mkGame(5, 'Good', [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'B', role: 'Empath', team: 'Good' },
            { name: 'C', role: 'Butler', team: 'Good' },
            { name: 'D', role: 'Poisoner', team: 'Evil' },
            { name: 'E', role: 'Imp', team: 'Evil' },
        ], { script: 'Sects & Violets', date: '2026-10-25' }),
    ];

    const trends = computeMetaTrends(games, { rollingWindow: 3 });
    assert.equal(trends.windowSize, 3);
    assert.equal(trends.totalGames, 5);
    assert.equal(trends.uniqueScriptsCount, 2);
    assert.ok(Math.abs(trends.avgPlayers - (3 + 5 + 5 + 5 + 5) / 5) < 1e-9);

    // Rolling window of 3:
    // Game 1: [G] -> 100%
    // Game 2: [G, E] -> 50%
    // Game 3: [G, E, E] -> 33.33%
    // Game 4: [E, E, G] -> 33.33%
    // Game 5: [E, G, G] -> 66.67%
    assert.equal(trends.rollingSeries.length, 5);
    assert.equal(trends.rollingSeries[0].goodWinPct, 100);
    assert.equal(trends.rollingSeries[1].goodWinPct, 50);
    assert.ok(Math.abs(trends.rollingSeries[2].goodWinPct - (100 / 3)) < 1e-9);
    assert.ok(Math.abs(trends.latestRolling.goodWinPct - (200 / 3)) < 1e-9);

    // Monthly buckets: 2026-09 (2 games, avg 4 seats, top TB) and 2026-10 (3 games, avg 5 seats, top S&V)
    assert.equal(trends.monthly.length, 2);
    assert.equal(trends.monthly[0].monthKey, '2026-09');
    assert.equal(trends.monthly[0].games, 2);
    assert.equal(trends.monthly[0].avgPlayers, 4);
    assert.equal(trends.monthly[0].topScript, 'Trouble Brewing');

    assert.equal(trends.monthly[1].monthKey, '2026-10');
    assert.equal(trends.monthly[1].games, 3);
    assert.equal(trends.monthly[1].goodWins, 2);
    assert.equal(trends.monthly[1].topScript, 'Sects & Violets');
    assert.equal(trends.busiestMonth.monthKey, '2026-10');
});


