const LEGACY_CHAOTIC = [
    'these are the glorious days',
    'totally normal clocktower',
    'nobody fucking moves',
    'me and my two best friends',
];

export function isChaoticScript(name, scripts = []) {
    const key = String(name || '').trim().toLowerCase();
    const script = scripts.find(item => String(item.name || '').trim().toLowerCase() === key);
    return typeof script?.is_chaotic === 'boolean' ? script.is_chaotic : LEGACY_CHAOTIC.includes(key);
}

export function getChaoticScriptNames(scripts = [], gameNames = []) {
    const names = new Map();
    for (const rawName of [...scripts.map(script => script.name), ...gameNames, ...LEGACY_CHAOTIC]) {
        const name = String(rawName || '').trim();
        const key = name.toLocaleLowerCase();
        if (name && !names.has(key) && isChaoticScript(name, scripts)) names.set(key, name);
    }
    return [...names.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

