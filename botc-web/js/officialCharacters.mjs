/**
 * Official Blood on the Clocktower character catalog (156 playable characters).
 *
 * Includes only official Townsfolk (69), Outsiders (23), Minions (27),
 * Demons (19), and Travellers (18). Homebrew, fan, Fabled, and Loric roles are
 * intentionally excluded.
 *
 * Official character artwork is served from The Pandemonium Institute's public
 * release CDN for non-commercial fan-made personal statistics pages.
 */

import { canonicalCharacterName, characterRoleKey } from './roleNames.mjs?v=monsta-2026-11-16';
import { translateRole } from './roleTranslations.mjs?v=2026-12-08';

export const OFFICIAL_ICON_BASE_URL = 'https://release.botc.app/resources/characters';

export const OFFICIAL_EDITIONS = [
    { key: 'tb', shortLabel: 'TB', label: 'Trouble Brewing', order: 0 },
    { key: 'bmr', shortLabel: 'BMR', label: 'Bad Moon Rising', order: 1 },
    { key: 'snv', shortLabel: 'S&V', label: 'Sects & Violets', order: 2 },
    { key: 'carousel', shortLabel: 'Experimental', label: 'Experimental', order: 3 },
];

const EDITION_BY_KEY = new Map(OFFICIAL_EDITIONS.map(ed => [ed.key, ed]));

export function getEditionMeta(editionKey) {
    return EDITION_BY_KEY.get(editionKey) || OFFICIAL_EDITIONS[3];
}

export const OFFICIAL_CHARACTER_GROUPS = [
    { key: 'Townsfolk', label: 'Townsfolk', columns: 7 },
    { key: 'Outsiders', label: 'Outsiders', columns: 3 },
    { key: 'Minions', label: 'Minions', columns: 3 },
    { key: 'Demons', label: 'Demons', columns: 3 },
    { key: 'Travellers', label: 'Travellers', columns: 3 },
];

export const OFFICIAL_CHARACTERS = [
    // Townsfolk (69)
    { id: 'acrobat', name: 'Acrobat', edition: 'carousel', team: 'Townsfolk' },
    { id: 'alchemist', name: 'Alchemist', edition: 'carousel', team: 'Townsfolk' },
    { id: 'alsaahir', name: 'Alsaahir', edition: 'carousel', team: 'Townsfolk' },
    { id: 'amnesiac', name: 'Amnesiac', edition: 'carousel', team: 'Townsfolk' },
    { id: 'artist', name: 'Artist', edition: 'snv', team: 'Townsfolk' },
    { id: 'atheist', name: 'Atheist', edition: 'carousel', team: 'Townsfolk' },
    { id: 'balloonist', name: 'Balloonist', edition: 'carousel', team: 'Townsfolk' },
    { id: 'banshee', name: 'Banshee', edition: 'carousel', team: 'Townsfolk' },
    { id: 'bountyhunter', name: 'Bounty Hunter', edition: 'carousel', team: 'Townsfolk' },
    { id: 'cannibal', name: 'Cannibal', edition: 'carousel', team: 'Townsfolk' },
    { id: 'chambermaid', name: 'Chambermaid', edition: 'bmr', team: 'Townsfolk' },
    { id: 'chef', name: 'Chef', edition: 'tb', team: 'Townsfolk' },
    { id: 'choirboy', name: 'Choirboy', edition: 'carousel', team: 'Townsfolk' },
    { id: 'clockmaker', name: 'Clockmaker', edition: 'snv', team: 'Townsfolk' },
    { id: 'courtier', name: 'Courtier', edition: 'bmr', team: 'Townsfolk' },
    { id: 'cultleader', name: 'Cult Leader', edition: 'carousel', team: 'Townsfolk' },
    { id: 'dreamer', name: 'Dreamer', edition: 'snv', team: 'Townsfolk' },
    { id: 'empath', name: 'Empath', edition: 'tb', team: 'Townsfolk' },
    { id: 'engineer', name: 'Engineer', edition: 'carousel', team: 'Townsfolk' },
    { id: 'exorcist', name: 'Exorcist', edition: 'bmr', team: 'Townsfolk' },
    { id: 'farmer', name: 'Farmer', edition: 'carousel', team: 'Townsfolk' },
    { id: 'fisherman', name: 'Fisherman', edition: 'carousel', team: 'Townsfolk' },
    { id: 'flowergirl', name: 'Flowergirl', edition: 'snv', team: 'Townsfolk' },
    { id: 'fool', name: 'Fool', edition: 'bmr', team: 'Townsfolk' },
    { id: 'fortuneteller', name: 'Fortune Teller', edition: 'tb', team: 'Townsfolk' },
    { id: 'gambler', name: 'Gambler', edition: 'bmr', team: 'Townsfolk' },
    { id: 'general', name: 'General', edition: 'carousel', team: 'Townsfolk' },
    { id: 'gossip', name: 'Gossip', edition: 'bmr', team: 'Townsfolk' },
    { id: 'grandmother', name: 'Grandmother', edition: 'bmr', team: 'Townsfolk' },
    { id: 'highpriestess', name: 'High Priestess', edition: 'carousel', team: 'Townsfolk' },
    { id: 'huntsman', name: 'Huntsman', edition: 'carousel', team: 'Townsfolk' },
    { id: 'innkeeper', name: 'Innkeeper', edition: 'bmr', team: 'Townsfolk' },
    { id: 'investigator', name: 'Investigator', edition: 'tb', team: 'Townsfolk' },
    { id: 'juggler', name: 'Juggler', edition: 'snv', team: 'Townsfolk' },
    { id: 'king', name: 'King', edition: 'carousel', team: 'Townsfolk' },
    { id: 'knight', name: 'Knight', edition: 'carousel', team: 'Townsfolk' },
    { id: 'librarian', name: 'Librarian', edition: 'tb', team: 'Townsfolk' },
    { id: 'lycanthrope', name: 'Lycanthrope', edition: 'carousel', team: 'Townsfolk' },
    { id: 'magician', name: 'Magician', edition: 'carousel', team: 'Townsfolk' },
    { id: 'mathematician', name: 'Mathematician', edition: 'snv', team: 'Townsfolk' },
    { id: 'mayor', name: 'Mayor', edition: 'tb', team: 'Townsfolk' },
    { id: 'minstrel', name: 'Minstrel', edition: 'bmr', team: 'Townsfolk' },
    { id: 'monk', name: 'Monk', edition: 'tb', team: 'Townsfolk' },
    { id: 'nightwatchman', name: 'Nightwatchman', edition: 'carousel', team: 'Townsfolk' },
    { id: 'noble', name: 'Noble', edition: 'carousel', team: 'Townsfolk' },
    { id: 'oracle', name: 'Oracle', edition: 'snv', team: 'Townsfolk' },
    { id: 'pacifist', name: 'Pacifist', edition: 'bmr', team: 'Townsfolk' },
    { id: 'philosopher', name: 'Philosopher', edition: 'snv', team: 'Townsfolk' },
    { id: 'pixie', name: 'Pixie', edition: 'carousel', team: 'Townsfolk' },
    { id: 'poppygrower', name: 'Poppy Grower', edition: 'carousel', team: 'Townsfolk' },
    { id: 'preacher', name: 'Preacher', edition: 'carousel', team: 'Townsfolk' },
    { id: 'princess', name: 'Princess', edition: 'carousel', team: 'Townsfolk' },
    { id: 'professor', name: 'Professor', edition: 'bmr', team: 'Townsfolk' },
    { id: 'ravenkeeper', name: 'Ravenkeeper', edition: 'tb', team: 'Townsfolk' },
    { id: 'sage', name: 'Sage', edition: 'snv', team: 'Townsfolk' },
    { id: 'sailor', name: 'Sailor', edition: 'bmr', team: 'Townsfolk' },
    { id: 'savant', name: 'Savant', edition: 'snv', team: 'Townsfolk' },
    { id: 'seamstress', name: 'Seamstress', edition: 'snv', team: 'Townsfolk' },
    { id: 'shugenja', name: 'Shugenja', edition: 'carousel', team: 'Townsfolk' },
    { id: 'slayer', name: 'Slayer', edition: 'tb', team: 'Townsfolk' },
    { id: 'snakecharmer', name: 'Snake Charmer', edition: 'snv', team: 'Townsfolk' },
    { id: 'soldier', name: 'Soldier', edition: 'tb', team: 'Townsfolk' },
    { id: 'steward', name: 'Steward', edition: 'carousel', team: 'Townsfolk' },
    { id: 'tealady', name: 'Tea Lady', edition: 'bmr', team: 'Townsfolk' },
    { id: 'towncrier', name: 'Town Crier', edition: 'snv', team: 'Townsfolk' },
    { id: 'undertaker', name: 'Undertaker', edition: 'tb', team: 'Townsfolk' },
    { id: 'villageidiot', name: 'Village Idiot', edition: 'carousel', team: 'Townsfolk' },
    { id: 'virgin', name: 'Virgin', edition: 'tb', team: 'Townsfolk' },
    { id: 'washerwoman', name: 'Washerwoman', edition: 'tb', team: 'Townsfolk' },

    // Outsiders (23)
    { id: 'barber', name: 'Barber', edition: 'snv', team: 'Outsiders' },
    { id: 'butler', name: 'Butler', edition: 'tb', team: 'Outsiders' },
    { id: 'damsel', name: 'Damsel', edition: 'carousel', team: 'Outsiders' },
    { id: 'drunk', name: 'Drunk', edition: 'tb', team: 'Outsiders' },
    { id: 'golem', name: 'Golem', edition: 'carousel', team: 'Outsiders' },
    { id: 'goon', name: 'Goon', edition: 'bmr', team: 'Outsiders' },
    { id: 'hatter', name: 'Hatter', edition: 'carousel', team: 'Outsiders' },
    { id: 'heretic', name: 'Heretic', edition: 'carousel', team: 'Outsiders' },
    { id: 'hermit', name: 'Hermit', edition: 'carousel', team: 'Outsiders' },
    { id: 'klutz', name: 'Klutz', edition: 'snv', team: 'Outsiders' },
    { id: 'lunatic', name: 'Lunatic', edition: 'bmr', team: 'Outsiders' },
    { id: 'moonchild', name: 'Moonchild', edition: 'bmr', team: 'Outsiders' },
    { id: 'mutant', name: 'Mutant', edition: 'snv', team: 'Outsiders' },
    { id: 'ogre', name: 'Ogre', edition: 'carousel', team: 'Outsiders' },
    { id: 'plaguedoctor', name: 'Plague Doctor', edition: 'carousel', team: 'Outsiders' },
    { id: 'politician', name: 'Politician', edition: 'carousel', team: 'Outsiders' },
    { id: 'puzzlemaster', name: 'Puzzlemaster', edition: 'carousel', team: 'Outsiders' },
    { id: 'recluse', name: 'Recluse', edition: 'tb', team: 'Outsiders' },
    { id: 'saint', name: 'Saint', edition: 'tb', team: 'Outsiders' },
    { id: 'snitch', name: 'Snitch', edition: 'carousel', team: 'Outsiders' },
    { id: 'sweetheart', name: 'Sweetheart', edition: 'snv', team: 'Outsiders' },
    { id: 'tinker', name: 'Tinker', edition: 'bmr', team: 'Outsiders' },
    { id: 'zealot', name: 'Zealot', edition: 'carousel', team: 'Outsiders' },

    // Minions (27)
    { id: 'assassin', name: 'Assassin', edition: 'bmr', team: 'Minions' },
    { id: 'baron', name: 'Baron', edition: 'tb', team: 'Minions' },
    { id: 'boffin', name: 'Boffin', edition: 'carousel', team: 'Minions' },
    { id: 'boomdandy', name: 'Boomdandy', edition: 'carousel', team: 'Minions' },
    { id: 'cerenovus', name: 'Cerenovus', edition: 'snv', team: 'Minions' },
    { id: 'devilsadvocate', name: "Devil's Advocate", edition: 'bmr', team: 'Minions' },
    { id: 'eviltwin', name: 'Evil Twin', edition: 'snv', team: 'Minions' },
    { id: 'fearmonger', name: 'Fearmonger', edition: 'carousel', team: 'Minions' },
    { id: 'goblin', name: 'Goblin', edition: 'carousel', team: 'Minions' },
    { id: 'godfather', name: 'Godfather', edition: 'bmr', team: 'Minions' },
    { id: 'harpy', name: 'Harpy', edition: 'carousel', team: 'Minions' },
    { id: 'marionette', name: 'Marionette', edition: 'carousel', team: 'Minions' },
    { id: 'mastermind', name: 'Mastermind', edition: 'bmr', team: 'Minions' },
    { id: 'mezepheles', name: 'Mezepheles', edition: 'carousel', team: 'Minions' },
    { id: 'organgrinder', name: 'Organ Grinder', edition: 'carousel', team: 'Minions' },
    { id: 'pithag', name: 'Pit-Hag', edition: 'snv', team: 'Minions' },
    { id: 'poisoner', name: 'Poisoner', edition: 'tb', team: 'Minions' },
    { id: 'psychopath', name: 'Psychopath', edition: 'carousel', team: 'Minions' },
    { id: 'scarletwoman', name: 'Scarlet Woman', edition: 'tb', team: 'Minions' },
    { id: 'spy', name: 'Spy', edition: 'tb', team: 'Minions' },
    { id: 'summoner', name: 'Summoner', edition: 'carousel', team: 'Minions' },
    { id: 'vizier', name: 'Vizier', edition: 'carousel', team: 'Minions' },
    { id: 'widow', name: 'Widow', edition: 'carousel', team: 'Minions' },
    { id: 'witch', name: 'Witch', edition: 'snv', team: 'Minions' },
    { id: 'wizard', name: 'Wizard', edition: 'carousel', team: 'Minions' },
    { id: 'wraith', name: 'Wraith', edition: 'carousel', team: 'Minions' },
    { id: 'xaan', name: 'Xaan', edition: 'carousel', team: 'Minions' },

    // Demons (19)
    { id: 'alhadikhia', name: 'Al-Hadikhia', edition: 'carousel', team: 'Demons' },
    { id: 'fanggu', name: 'Fang Gu', edition: 'snv', team: 'Demons' },
    { id: 'imp', name: 'Imp', edition: 'tb', team: 'Demons' },
    { id: 'kazali', name: 'Kazali', edition: 'carousel', team: 'Demons' },
    { id: 'legion', name: 'Legion', edition: 'carousel', team: 'Demons' },
    { id: 'leviathan', name: 'Leviathan', edition: 'carousel', team: 'Demons' },
    { id: 'lilmonsta', name: "Lil' Monsta", edition: 'carousel', team: 'Demons' },
    { id: 'lleech', name: 'Lleech', edition: 'carousel', team: 'Demons' },
    { id: 'lordoftyphon', name: 'Lord of Typhon', edition: 'carousel', team: 'Demons' },
    { id: 'nodashii', name: 'No Dashii', edition: 'snv', team: 'Demons' },
    { id: 'ojo', name: 'Ojo', edition: 'carousel', team: 'Demons' },
    { id: 'po', name: 'Po', edition: 'bmr', team: 'Demons' },
    { id: 'pukka', name: 'Pukka', edition: 'bmr', team: 'Demons' },
    { id: 'riot', name: 'Riot', edition: 'carousel', team: 'Demons' },
    { id: 'shabaloth', name: 'Shabaloth', edition: 'bmr', team: 'Demons' },
    { id: 'vigormortis', name: 'Vigormortis', edition: 'snv', team: 'Demons' },
    { id: 'vortox', name: 'Vortox', edition: 'snv', team: 'Demons' },
    { id: 'yaggababble', name: 'Yaggababble', edition: 'carousel', team: 'Demons' },
    { id: 'zombuul', name: 'Zombuul', edition: 'bmr', team: 'Demons' },

    // Travellers (18)
    { id: 'apprentice', name: 'Apprentice', edition: 'bmr', team: 'Travellers' },
    { id: 'barista', name: 'Barista', edition: 'snv', team: 'Travellers' },
    { id: 'beggar', name: 'Beggar', edition: 'tb', team: 'Travellers' },
    { id: 'bishop', name: 'Bishop', edition: 'bmr', team: 'Travellers' },
    { id: 'bonecollector', name: 'Bone Collector', edition: 'snv', team: 'Travellers' },
    { id: 'bureaucrat', name: 'Bureaucrat', edition: 'tb', team: 'Travellers' },
    { id: 'butcher', name: 'Butcher', edition: 'snv', team: 'Travellers' },
    { id: 'cacklejack', name: 'Cacklejack', edition: 'carousel', team: 'Travellers' },
    { id: 'deviant', name: 'Deviant', edition: 'snv', team: 'Travellers' },
    { id: 'gangster', name: 'Gangster', edition: 'carousel', team: 'Travellers' },
    { id: 'gnome', name: 'Gnome', edition: 'carousel', team: 'Travellers' },
    { id: 'gunslinger', name: 'Gunslinger', edition: 'tb', team: 'Travellers' },
    { id: 'harlot', name: 'Harlot', edition: 'snv', team: 'Travellers' },
    { id: 'judge', name: 'Judge', edition: 'bmr', team: 'Travellers' },
    { id: 'matron', name: 'Matron', edition: 'bmr', team: 'Travellers' },
    { id: 'scapegoat', name: 'Scapegoat', edition: 'tb', team: 'Travellers' },
    { id: 'thief', name: 'Thief', edition: 'tb', team: 'Travellers' },
    { id: 'voudon', name: 'Voudon', edition: 'bmr', team: 'Travellers' },
];

const OFFICIAL_BY_ID = new Map(OFFICIAL_CHARACTERS.map(char => [char.id, char]));

export function compactCharacterKey(name) {
    return canonicalCharacterName(name)
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
}

export function findOfficialCharacter(rawRoleName) {
    const key = compactCharacterKey(rawRoleName);
    return OFFICIAL_BY_ID.get(key) || null;
}

export function officialCharacterIconUrl(character) {
    const suffix = (character.team === 'Townsfolk' || character.team === 'Outsiders')
        ? '_g'
        : (character.team === 'Minions' || character.team === 'Demons')
            ? '_e'
            : '';
    return `${OFFICIAL_ICON_BASE_URL}/${character.edition}/${character.id}${suffix}.webp`;
}

/**
 * Build grouped, sorted official character completion records for a player.
 * Non-official / homebrew roles in playerRoles are ignored.
 *
 * @param {Object} playerRoles - Map of raw role name -> { games, wins }
 * @param {'edition'|'alphabetical'|'plays'|'winrate'} sortMode
 * @param {'en'|'ru'} language
 */
export function buildPlayedOfficialCharacters(playerRoles = {}, sortMode = 'edition', language = 'en') {
    const aggregated = new Map();

    for (const [rawRole, record] of Object.entries(playerRoles || {})) {
        const official = findOfficialCharacter(rawRole);
        if (!official) continue;
        const current = aggregated.get(official.id) || { games: 0, wins: 0, roleKeys: new Set() };
        current.games += record?.games || 0;
        current.wins += record?.wins || 0;
        current.roleKeys.add(characterRoleKey(rawRole));
        aggregated.set(official.id, current);
    }

    const locale = language === 'ru' ? 'ru' : 'en';
    const byGroup = new Map(OFFICIAL_CHARACTER_GROUPS.map(g => [g.key, []]));
    let totalPlayed = 0;

    for (const char of OFFICIAL_CHARACTERS) {
        const stats = aggregated.get(char.id);
        const games = stats ? stats.games : 0;
        const wins = stats ? stats.wins : 0;
        const played = games > 0;
        if (played) totalPlayed++;

        const editionMeta = getEditionMeta(char.edition);
        byGroup.get(char.team).push({
            ...char,
            editionOrder: editionMeta.order,
            editionShortLabel: editionMeta.shortLabel,
            editionLabel: editionMeta.label,
            displayName: translateRole(char.name, language),
            iconUrl: officialCharacterIconUrl(char),
            games,
            wins,
            winPct: games > 0 ? (wins / games) * 100 : 0,
            played,
            roleKeys: stats ? [...stats.roleKeys] : [characterRoleKey(char.name)],
        });
    }

    const compareAlpha = (a, b) => a.displayName.localeCompare(b.displayName, locale);
    const comparator = sortMode === 'edition'
        ? (a, b) => (a.editionOrder - b.editionOrder) || compareAlpha(a, b)
        : sortMode === 'plays'
            ? (a, b) => (b.games - a.games) || (b.wins - a.wins) || compareAlpha(a, b)
            : sortMode === 'winrate'
                ? (a, b) => (Number(b.played) - Number(a.played)) || (b.winPct - a.winPct) || (b.games - a.games) || compareAlpha(a, b)
                : compareAlpha;

    const groups = OFFICIAL_CHARACTER_GROUPS.map(group => {
        const characters = byGroup.get(group.key).sort(comparator);
        const playedCount = characters.filter(c => c.played).length;
        const editions = OFFICIAL_EDITIONS.map(ed => {
            const edChars = characters.filter(c => c.edition === ed.key);
            return {
                ...ed,
                playedCount: edChars.filter(c => c.played).length,
                totalCount: edChars.length,
                characters: edChars,
            };
        }).filter(ed => ed.totalCount > 0);
        return {
            ...group,
            playedCount,
            totalCount: characters.length,
            characters,
            editions,
        };
    });

    return {
        totalOfficial: OFFICIAL_CHARACTERS.length,
        totalPlayed,
        groups,
    };
}
