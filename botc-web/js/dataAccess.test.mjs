import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('./supabase.js', import.meta.url), 'utf8');
const code = source.slice(source.indexOf('export async function fetchGames()'), source.indexOf('export async function validateAccessCode('))
    .replace('export async function', 'async function');

test('loads all pages instead of stopping at the database row limit', async () => {
    const records = Array.from({ length: 1001 }, (_, i) => ({ game_id: i + 1, players: [], winning_team: 'Good' }));
    const ranges = [];
    const query = { select() { return this; }, order() { return this; },
        async range(start, end) { ranges.push([start, end]); return { data: records.slice(start, end + 1), error: null }; } };
    const context = { IS_DEMO: false, async initSupabase() {}, supabase: { from() { return query; } }, console };
    vm.runInNewContext(code, context);
    const games = await context.fetchGames();
    assert.equal(games.length, 1001);
    assert.equal(games[1000].game_id, 1001);
    assert.deepEqual(ranges, [[0, 499], [500, 999], [1000, 1499]]);
});

test('retries a concurrent game ID collision with a fresh ID', async () => {
    const submitCode = source.slice(source.indexOf('export async function submitGame('), source.indexOf('export function getStoredCode('))
        .replace('export async function', 'async function');
    const inserted = [];
    let lastId = 10;
    const query = {
        select() { return this; }, order() { return this; },
        async limit() { return { data: [{ game_id: lastId }], error: null }; },
        insert(value) { inserted.push(value.game_id); return this; },
        async single() {
            if (inserted.length === 1) {
                lastId = 11;
                return { data: null, error: { code: '23505', message: 'games_game_id_key' } };
            }
            return { data: { game_id: inserted.at(-1) }, error: null };
        }
    };
    const context = { IS_DEMO: false, async validateAccessCode() { return true; },
        async initSupabase() {}, supabase: { from() { return query; } }, console };
    vm.runInNewContext(submitCode, context);
    const result = await context.submitGame({ players: [], winning_team: 'Good' }, 'code');
    assert.deepEqual(inserted, [11, 12]);
    assert.equal(result.game_id, 12);
});

test('createRestClient builds PostgREST GET, Range, Prefer, RPC, and error responses cleanly', async () => {
    const { createRestClient } = await import('./supabase.js');
    const calls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
        calls.push({ url, init });
        if (url.includes('/rpc/validate_code')) {
            return { ok: true, status: 200, text: async () => JSON.stringify(true) };
        }
        if (url.includes('fail_table')) {
            return { ok: false, status: 409, text: async () => JSON.stringify({ code: '23505', message: 'duplicate' }) };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify([{ game_id: 7 }]) };
    };

    try {
        const client = createRestClient('https://example.supabase.co/', 'anon-key-123');
        const res = await client
            .from('games')
            .select('game_id,date')
            .order('game_id', { ascending: true })
            .range(0, 499);

        assert.equal(res.error, null);
        assert.deepEqual(res.data, [{ game_id: 7 }]);
        assert.equal(calls[0].url, 'https://example.supabase.co/rest/v1/games?select=game_id%2Cdate&order=game_id.asc');
        assert.equal(calls[0].init.headers.apikey, 'anon-key-123');
        assert.equal(calls[0].init.headers.Range, '0-499');
        assert.equal(calls[0].init.headers['Range-Unit'], 'items');

        const rpcRes = await client.rpc('validate_code', { input_code: 'abc' });
        assert.equal(rpcRes.error, null);
        assert.equal(rpcRes.data, true);
        assert.equal(calls[1].url, 'https://example.supabase.co/rest/v1/rpc/validate_code');
        assert.equal(calls[1].init.method, 'POST');
        assert.equal(calls[1].init.body, JSON.stringify({ input_code: 'abc' }));

        const errRes = await client.from('fail_table').insert({ game_id: 1 }).select().single();
        assert.equal(errRes.data, null);
        assert.equal(errRes.error.code, '23505');
        assert.equal(calls[2].init.headers.Accept, 'application/vnd.pgrst.object+json');
        assert.equal(calls[2].init.headers.Prefer, 'return=representation');
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('createRestClient retries GET requests automatically on transient AbortError', async () => {
    const { createRestClient, isAbortError } = await import('./supabase.js');
    let attempts = 0;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
        attempts += 1;
        if (attempts === 1) {
            const abortErr = new Error('The operation was aborted.');
            abortErr.name = 'AbortError';
            throw abortErr;
        }
        return { ok: true, status: 200, text: async () => JSON.stringify([{ game_id: 99 }]) };
    };

    try {
        assert.equal(isAbortError({ name: 'AbortError', message: 'The operation was aborted.' }), true);
        assert.equal(isAbortError({ name: 'TypeError', message: 'Failed to fetch' }), false);

        const client = createRestClient('https://example.supabase.co/', 'anon-key-123');
        const res = await client.from('games').select('game_id').range(0, 499);
        assert.equal(attempts, 2);
        assert.equal(res.error, null);
        assert.deepEqual(res.data, [{ game_id: 99 }]);
    } finally {
        globalThis.fetch = originalFetch;
    }
});



