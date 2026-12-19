import {canonicalCharacterName, characterRoleKey} from './roleNames.mjs?v=2026-12-19';

function storytellerNames(value) {
    return String(value || '')
        .split('+')
        .map(name => name.trim())
        .filter(Boolean);
}

function rolesForPlayer(player) {
    const history = Array.isArray(player.roles) ? player.roles : [];
    const inPlay = Array.isArray(player.roles_in_play) ? player.roles_in_play : [];
    const assigned = Array.isArray(player.role_assignments)
        ? player.role_assignments.map(assignment => assignment.role)
        : [];
    return new Set([...history, ...inPlay, ...assigned, player.role]
        .filter(role => typeof role === 'string' && role.trim()));
}

function roleKey(role) {
    return characterRoleKey(role);
}

function roleFilterLabel(role) {
    return canonicalCharacterName(role);
}



/**
 * Build stable filter choices from all games, including roles in a player's
 * recorded role history and individual storytellers from co-ST games.
 */
export function getFilterOptions(games) {
    const scripts = new Set();
    const storytellers = new Set();
    const players = new Set();
    const roles = new Map();

    for (const game of games) {
        if (game.game_mode) scripts.add(game.game_mode);
        storytellerNames(game.story_teller).forEach(name => storytellers.add(name));
        for (const player of game.players || []) {
            if (player.name) players.add(player.name);
            rolesForPlayer(player).forEach(role => {
                const key = roleKey(role);
                if (!roles.has(key)) roles.set(key, roleFilterLabel(role));
            });
        }
    }

    const sort = values => [...values].sort((a, b) => a.localeCompare(b));
    return {
        scripts: sort(scripts),
        storytellers: sort(storytellers),
        players: sort(players),
        roles: sort(roles.values()),
    };
}

/**
 * Return games matching every active filter. Includes use OR by default, or AND
 * for an all-player selection. Any excluded value always rules a game out.
 */
export function filterGames(games, filters, categorizeScript, isChaoticScript = () => false) {
    const selections = {
        gameType: normalizeSelection(filters.gameType),
        script: normalizeSelection(filters.script),
        storyteller: normalizeSelection(filters.storyteller),
        player: normalizeSelection(filters.player),
        role: normalizeSelection(filters.role, roleKey),
    };

    const checkGameType = selections.gameType.active;
    const checkScript = selections.script.active;
    const checkStoryteller = selections.storyteller.active;
    const checkPlayer = selections.player.active;
    const checkRole = selections.role.active;
    const checkChaotic = !!filters.excludeChaotic;

    if (!checkChaotic && !checkGameType && !checkScript && !checkStoryteller && !checkPlayer && !checkRole) {
        return games.slice();
    }

    return games.filter(game => {
        if (checkChaotic && isChaoticScript(game.game_mode)) return false;
        if (checkGameType && !matchesSelection(selections.gameType, [categorizeScript(game.game_mode)])) return false;
        if (checkScript && !matchesSelection(selections.script, game.game_mode ? [game.game_mode] : [])) return false;
        if (checkStoryteller && !matchesSelection(selections.storyteller, storytellerNames(game.story_teller))) return false;

        if (checkPlayer || checkRole) {
            const gamePlayers = game.players || [];
            if (checkPlayer && !matchesSelection(selections.player, gamePlayers.map(gamePlayer => gamePlayer.name).filter(Boolean))) {
                return false;
            }
            if (checkRole) {
                const gameRoles = new Set();
                for (const gamePlayer of gamePlayers) {
                    for (const r of rolesForPlayer(gamePlayer)) gameRoles.add(roleKey(r));
                }
                if (!matchesSelection(selections.role, gameRoles)) return false;
            }
        }
        return true;
    });
}

function normalizeSelection(selection, normalize = value => value) {
    const rawInclude = Array.isArray(selection) ? selection : (Array.isArray(selection?.include) ? selection.include : []);
    const rawExclude = Array.isArray(selection) ? [] : (Array.isArray(selection?.exclude) ? selection.exclude : []);
    const include = rawInclude.map(normalize);
    const exclude = rawExclude.map(normalize);
    return {
        include,
        exclude,
        match: selection?.match === 'all' ? 'all' : 'any',
        active: include.length > 0 || exclude.length > 0,
    };
}

function matchesSelection(selection, gameValues) {
    const available = gameValues instanceof Set ? gameValues : new Set(gameValues);
    if (selection.exclude.some(value => available.has(value))) return false;
    if (!selection.include.length) return true;
    return selection.match === 'all'
        ? selection.include.every(value => available.has(value))
        : selection.include.some(value => available.has(value));
}
