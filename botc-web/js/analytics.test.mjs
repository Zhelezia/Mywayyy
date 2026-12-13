import test from 'node:test';
import assert from 'node:assert/strict';
import { StorytellerAnalytics, analyzeHeadToHead, getCharacterScriptBreakdown, calculateCharacterElo, getCharacterRoleType } from './analytics.js';
import { setScriptCategories } from './config.js?v=monsta-2026-11-16';
import { recalcAll } from './elo.js';

const chair = { name: 'Chair', role: 'Courtier', team: 'Both', roles: ['Courtier'],
    role_assignments: [{ role: 'Courtier', team: 'Good' }, { role: 'Goblin', team: 'Evil' }] };
const good = { name: 'A', role: 'Al-hadikhia', roles: ['Al-Hadikhia', 'Al-hadikhia'], team: 'Good' };
const evil = { name: 'B', role: 'Imp', team: 'Evil' };
const games = [
    { game_id: 1, game_mode: 'Trouble Brewing', story_teller: 'ST', winning_team: 'Good', players: [chair, good, evil], modifiers: { fabled: ['Angel'], lorics: [] } },
    { game_id: 2, game_mode: 'Small', story_teller: 'ST', winning_team: 'Evil', players: [good, evil], modifiers: { fabled: ['Angel'], lorics: [] } },
    { game_id: 3, game_mode: 'Trouble Brewing', story_teller: 'Other', winning_team: 'Good', players: [good, evil], modifiers: null }
];
setScriptCategories([{ name: 'Trouble Brewing', category: 'Normal' }, { name: 'Small', category: 'Teensyville' }]);

test('mixed-team players are counted together without inventing a matchup result', () => {
    const result = analyzeHeadToHead(games, 'Chair', 'A');
    assert.equal(result.total_together, 1);
    assert.equal(result.unclassified_games, 1);
    assert.equal(result.same_team.games, 0);
    assert.equal(result.opposite_teams.games, 0);
    const normal = analyzeHeadToHead(games, 'A', 'B');
    assert.equal(normal.opposite_teams.games, 3);
    assert.equal(normal.opposite_teams.A.wins, 2);
});

test('modifier totals honor storyteller and game type while ignoring modifier selection', () => {
    const normal = new StorytellerAnalytics(games, 'ST', 'none', 'normal');
    assert.equal(normal.games.length, 0);
    assert.equal(normal.getModifierSummary(games, 'ST').totalMod, 1);
    assert.equal(normal.modifierStats.fabled.Angel.games, 1);
    assert.deepEqual(normal.modifierGames.map(g => g.game_id), [1]);
});

test('role aliases count once per player and the detail matches the table', () => {
    const analytics = new StorytellerAnalytics(games);
    const player = analytics.getPlayerStats('A');
    assert.deepEqual(player.roles['Al-Hadikhia'], { games: 3, wins: 2 });
    for (const filter of ['All', 'Normal', 'Teensyville', 'Small']) {
        const row = analytics.getCharacterStats(filter).find(item => item.character === 'Al-Hadikhia');
        const detail = getCharacterScriptBreakdown(analytics.getCharacterGames(filter), 'Al-Hadikhia');
        assert.equal(row.games, detail.totalGames);
        assert.equal(row.wins, detail.totalWins);
    }
});

test('simultaneous seats both contribute to a player rating change', () => {
    const result = recalcAll(games);
    assert.equal(result.Chair.gamesOverall, 1);
    assert.equal(result.Chair.gamesGood, 1);
    assert.equal(result.Chair.gamesEvil, 1);
    assert.equal(result.Chair.gameHistory[0].roleAssignments.length, 2);
});

test('an unassigned Lil Monsta contributes to role Elo and win rates but not player ratings', () => {
    const modified = games.map((game, index) => index < 2 ? { ...game, modifiers: { unassigned_roles: [{role: "Lil'_Monsta", team: 'Evil'}] } } : game);
    const analytics = new StorytellerAnalytics(modified);
    const row = analytics.getCharacterStats().find(item => item.character === "Lil'_Monsta");
    const detail = getCharacterScriptBreakdown(modified, "Lil'_Monsta");
    assert.equal(row.games, 2);
    assert.equal(row.wins, 1);
    assert.equal(detail.totalGames, 2);
    assert.equal(detail.totalWins, 1);
    assert.deepEqual(detail.players, []);
    assert.equal(calculateCharacterElo(modified)["Lil'_Monsta"].games, 2);
    assert.equal(calculateCharacterElo(modified)["Lil'_Monsta"].wins, 1);
    assert.deepEqual(recalcAll(modified), recalcAll(games));
});

test('starting role follows the player final team for wins, losses and role Elo', () => {
    const g = [{game_id: 1, game_mode:'Small', winning_team:'Evil', players:[
        {name:'A', role:'Vortox', roles:['Snake_Charmer','Vortox'], team:'Evil', initial_team:'Good'},
        {name:'B', role:'Artist', team:'Good', initial_team:'Good'}
    ]}];
    const analytics = new StorytellerAnalytics(g);
    const roles = analytics.getCharacterStats();
    assert.deepEqual(roles.find(x=>x.character==='Snake_Charmer'), {character:'Snake_Charmer', role_type:'Townsfolk', games:1,wins:1,win_pct:100});
    assert.equal(roles.some(x=>x.character==='Vortox'),false);
    assert.deepEqual(analytics.getPlayerStats('A').roles, {'Snake_Charmer': {games:1,wins:1}});
    assert.equal(getCharacterScriptBreakdown(g,'Snake_Charmer').totalWins,1);
    assert.equal(getCharacterScriptBreakdown(g,'Vortox').totalGames,0);
    const elo=calculateCharacterElo(g);
    assert.equal(elo.Snake_Charmer.games,1);
    assert(elo.Snake_Charmer.rating>1500);
    assert.equal(elo.Vortox,undefined);
    const lost = [{...g[0],winning_team:'Good'}];
    assert.equal(new StorytellerAnalytics(lost).getCharacterStats().find(x=>x.character==='Snake_Charmer').wins,0);
    assert.equal(getCharacterScriptBreakdown(lost,'Snake_Charmer').totalLosses,1);
    assert(calculateCharacterElo(lost).Snake_Charmer.rating<1500);
});

test('starting simultaneous roles and separately aligned seats are all counted', () => {
    const seats = [{game_id:1, game_mode:'Small', winning_team:'Good', players:[
        {name:'A',role:'Libertine',roles:['Libertine'],roles_in_play:['Libertine','Truther'],team:'Good'},
        {name:'Chair',role:'Courtier',role_assignments:[{role:'Courtier',team:'Good'},{role:'Goblin',team:'Evil'}],team:'Both'}
    ]}];
    const stats=new StorytellerAnalytics(seats).getCharacterStats();
    for(const role of ['Libertine','Truther','Courtier','Goblin']) assert(stats.some(item=>item.character===role));
    assert.equal(stats.find(x=>x.character==='Courtier').wins,1);
    assert.equal(stats.find(x=>x.character==='Goblin').wins,0);
    const elo=calculateCharacterElo(seats);
    assert(elo.Libertine && elo.Truther && elo.Courtier && elo.Goblin);
});

test('Yaga is grouped and classified as Pit-Hag', () => {
    const g = [{ game_id: 1, game_mode: 'Small', winning_team: 'Evil', players: [{name:'A', role:'Yaga', team:'Evil'}] }];
    const row = new StorytellerAnalytics(g).getCharacterStats()[0];
    assert.equal(row.character, 'Pit-Hag');
    assert.equal(row.role_type, 'Minions');
});

test('homebrew character types come from the supplied scripts and Emotions reference', () => {
    for (const [name, type] of Object.entries({Faith:'Demons', Hope:'Demons', Love:'Demons',
        Gratitude:'Minions', Happiness:'Minions', Joy:'Minions', Boredom:'Outsiders',
        Disappointment:'Outsiders', Guilt:'Townsfolk', Sadness:'Townsfolk', Fear:'Townsfolk',
        Scrounger:'Townsfolk', Occultist:'Outsiders', Miasma:'Minions', "Au'Wre":'Demons',
        Defector:'Townsfolk', Internal_Wiretap:'Townsfolk', Haruspex:'Minions',
        Spartacus:'Outsiders', Cleopatra:'Demons', Aristocrat:'Townsfolk'})) {
        assert.equal(getCharacterRoleType(name), type, name);
    }
});

test('good Minions in Hope games retain their type and win with their actual team', () => {
    const g=[{game_id:1, game_mode:'Emotions', winning_team:'Good', players:[
        {name:'A',role:'Gratitude',team:'Good'}, {name:'B',role:'Hope',team:'Evil'}]}];
    const row=new StorytellerAnalytics(g).getCharacterStats().find(item=>item.character==='Gratitude');
    assert.equal(row.role_type,'Minions');
    assert.equal(row.wins,1);
});

test('Travellers are excluded from character Elo team averages while still updating their own Elo', () => {
    // Give Beggar a high rating first via prior games
    const prior = [1, 2, 3].map(id => ({
        game_id: id,
        game_mode: 'Trouble Brewing',
        winning_team: 'Good',
        players: [
            { name: 'A', role: 'Chef', team: 'Good' },
            { name: 'B', role: 'Beggar', team: 'Good' },
            { name: 'C', role: 'Po', team: 'Evil' },
        ],
    }));
    // In game 4, fresh Artist (1500) vs fresh Imp (1500) plus high-rated Beggar Traveller on Good
    const game4 = {
        game_id: 4,
        game_mode: 'Trouble Brewing',
        winning_team: 'Good',
        players: [
            { name: 'A', role: 'Artist', team: 'Good' },
            { name: 'B', role: 'Beggar', team: 'Good' },
            { name: 'C', role: 'Imp', team: 'Evil' },
        ],
    };
    const ratings = calculateCharacterElo([...prior, game4]);
    // Because Beggar is excluded from team averages, Artist vs Imp is 1500 vs 1500 (53% Good baseline)
    assert.ok(Math.abs(ratings.Artist.rating - (1500 + 32 * 0.47)) < 1e-9);
    assert.ok(Math.abs(ratings.Imp.rating - (1500 - 32 * 0.47)) < 1e-9);
    // Beggar itself still received its game 4 update
    assert.equal(ratings.Beggar.games, 4);
});

