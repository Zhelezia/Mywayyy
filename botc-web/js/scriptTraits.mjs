const LEGACY_CHAOTIC = new Set([
    'these are the glorious days',
    'totally normal clocktower',
    'nobody fucking moves',
    'me and my two best friends',
]);

export function isChaoticScript(name, scripts = []) {
    const key = String(name || '').trim().toLowerCase();
    const script = scripts.find(item => String(item.name || '').trim().toLowerCase() === key);
    return typeof script?.is_chaotic === 'boolean' ? script.is_chaotic : LEGACY_CHAOTIC.has(key);
}
