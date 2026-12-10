import test from 'node:test';
import assert from 'node:assert/strict';
import {
    OFFICIAL_CHARACTERS,
    buildPlayedOfficialCharacters,
    findOfficialCharacter,
    officialCharacterIconUrl,
} from './officialCharacters.mjs';
import { translateRole } from './roleTranslations.mjs';

test('catalog contains all 156 official playable characters with exact team counts', () => {
    assert.equal(OFFICIAL_CHARACTERS.length, 156);
    const counts = OFFICIAL_CHARACTERS.reduce((acc, c) => {
        acc[c.team] = (acc[c.team] || 0) + 1;
        return acc;
    }, {});
    assert.deepEqual(counts, {
        Townsfolk: 69,
        Outsiders: 23,
        Minions: 27,
        Demons: 19,
        Travellers: 18,
    });
});

test('matches official role spelling variants and excludes homebrew or non-official roles', () => {
    assert.equal(findOfficialCharacter('Fortune_Teller')?.id, 'fortuneteller');
    assert.equal(findOfficialCharacter("Lil'_Monsta")?.id, 'lilmonsta');
    assert.equal(findOfficialCharacter('Al-hadikhia')?.id, 'alhadikhia');
    assert.equal(findOfficialCharacter("Devil's_Advocate")?.id, 'devilsadvocate');
    assert.equal(findOfficialCharacter('Yaga')?.id, 'pithag');
    assert.equal(findOfficialCharacter('Aristocrat')?.id, 'noble');

    // Homebrew, fan, Fabled, and Loric roles must not appear in official playable roster
    assert.equal(findOfficialCharacter('Blacklister'), null);
    assert.equal(findOfficialCharacter('Draconis'), null);
    assert.equal(findOfficialCharacter('Actor'), null);
    assert.equal(findOfficialCharacter('Djinn'), null);
    assert.equal(findOfficialCharacter('Bootlegger'), null);
});

test('generates valid official Pandemonium Institute icon URLs for every team', () => {
    assert.equal(
        officialCharacterIconUrl(findOfficialCharacter('Washerwoman')),
        'https://release.botc.app/resources/characters/tb/washerwoman_g.webp'
    );
    assert.equal(
        officialCharacterIconUrl(findOfficialCharacter('Butler')),
        'https://release.botc.app/resources/characters/tb/butler_g.webp'
    );
    assert.equal(
        officialCharacterIconUrl(findOfficialCharacter('Imp')),
        'https://release.botc.app/resources/characters/tb/imp_e.webp'
    );
    assert.equal(
        officialCharacterIconUrl(findOfficialCharacter('Apprentice')),
        'https://release.botc.app/resources/characters/bmr/apprentice.webp'
    );
});

test('aggregates played official characters, ignores homebrew, and sorts by alphabetical/plays/winrate', () => {
    const playerRoles = {
        Washerwoman: { games: 3, wins: 1 },
        Fortune_Teller: { games: 1, wins: 1 },
        'Fortune Teller': { games: 1, wins: 1 },
        Imp: { games: 2, wins: 2 },
        Blacklister: { games: 5, wins: 5 }, // homebrew — must be excluded
        Draconis: { games: 2, wins: 1 },    // homebrew — must be excluded
    };

    const byPlays = buildPlayedOfficialCharacters(playerRoles, 'plays', 'en');
    assert.equal(byPlays.totalOfficial, 156);
    assert.equal(byPlays.totalPlayed, 3);

    const townsfolk = byPlays.groups.find(g => g.key === 'Townsfolk');
    assert.equal(townsfolk.playedCount, 2);
    assert.equal(townsfolk.totalCount, 69);
    assert.equal(townsfolk.characters[0].id, 'washerwoman');
    assert.equal(townsfolk.characters[0].games, 3);
    assert.equal(townsfolk.characters[1].id, 'fortuneteller');
    assert.equal(townsfolk.characters[1].games, 2);
    assert.equal(townsfolk.characters[1].wins, 2);

    const byWinRate = buildPlayedOfficialCharacters(playerRoles, 'winrate', 'en');
    const tfWinRate = byWinRate.groups.find(g => g.key === 'Townsfolk');
    assert.equal(tfWinRate.characters[0].id, 'fortuneteller');
    assert.equal(tfWinRate.characters[0].winPct, 100);
    assert.equal(tfWinRate.characters[1].id, 'washerwoman');
    assert.equal(tfWinRate.characters[2].played, false);
});

test('default sort orders characters by edition: TB -> BMR -> S&V -> Experimental (including recommended Travellers)', () => {
    const data = buildPlayedOfficialCharacters({});
    const expectedOrder = ['tb', 'bmr', 'snv', 'carousel'];

    for (const group of data.groups) {
        assert.deepEqual(group.editions.map(ed => ed.key), expectedOrder);
        let lastOrder = -1;
        for (const char of group.characters) {
            assert.ok(char.editionOrder >= lastOrder, `${group.key}: ${char.name} out of edition order`);
            lastOrder = char.editionOrder;
        }
    }

    const travelers = data.groups.find(g => g.key === 'Travellers');
    assert.deepEqual(
        travelers.editions.map(ed => ({ key: ed.key, count: ed.totalCount })),
        [
            { key: 'tb', count: 5 },
            { key: 'bmr', count: 5 },
            { key: 'snv', count: 5 },
            { key: 'carousel', count: 3 },
        ]
    );
    assert.deepEqual(
        travelers.editions[0].characters.map(c => c.id),
        ['beggar', 'bureaucrat', 'gunslinger', 'scapegoat', 'thief']
    );
    assert.deepEqual(
        travelers.editions[1].characters.map(c => c.id),
        ['apprentice', 'bishop', 'judge', 'matron', 'voudon']
    );
    assert.deepEqual(
        travelers.editions[2].characters.map(c => c.id),
        ['barista', 'bonecollector', 'butcher', 'deviant', 'harlot']
    );
    assert.deepEqual(
        travelers.editions[3].characters.map(c => c.id),
        ['cacklejack', 'gangster', 'gnome']
    );
});

test('every official character has a Russian translation', () => {
    for (const char of OFFICIAL_CHARACTERS) {
        const ru = translateRole(char.name, 'ru');
        assert.notEqual(ru, char.name, `Missing Russian translation for ${char.name}`);
    }
});
