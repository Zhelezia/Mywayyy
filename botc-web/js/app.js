/**
 * Blood on the Clocktower Stats - Main Application
 */

import { recalcAll, getLeaderboard, pctToStr, getRatingDelta } from './elo.js?v=2026-12-18';
import { fetchGames, fetchScripts, isDemoMode, isNavigationAbort } from './supabase.js?v=2026-12-18';
import { categorizeScript, setScriptCategories } from './config.js?v=2026-12-18';
import { filterGames, getFilterOptions } from './leaderboardFilters.mjs?v=2026-12-18';
import { isChaoticScript, getChaoticScriptNames } from './scriptTraits.mjs?v=chaotic-names-2026-12-03';
import SITE_CONFIG from './site-config.js?v=2026-12-13';
import { localizeChart, getLanguage } from './i18n.mjs?v=2026-12-18';
import { ensureChartJs } from './chartLoader.mjs?v=2026-12-18';

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

// Global state
let gameLog = [];
let currentFilteredGames = [];
let trackedCountsByPlayer = new Map();
let scriptsForTraits = [];
let players = {};
let leaderboard = [];
let currentSort = { column: 'rating', ascending: false };
let gameEntryModule = null;
let gameEntryPromise = null;

function getUniquePlayerNames() {
    const names = new Set();
    for (const game of gameLog) {
        for (const p of (game.players || [])) {
            if (p.name) names.add(p.name);
        }
    }
    return [...names].sort();
}

function rebuildTrackedCounts() {
    const counts = new Map();
    for (const game of gameLog) {
        const seen = new Set();
        for (const player of (game.players || [])) {
            if (player.name && !seen.has(player.name)) {
                seen.add(player.name);
                counts.set(player.name, (counts.get(player.name) || 0) + 1);
            }
        }
    }
    trackedCountsByPlayer = counts;
}

async function ensureGameEntry() {
    if (gameEntryModule) return gameEntryModule;
    if (!gameEntryPromise) {
        gameEntryPromise = import('./gameEntry.js?v=2026-12-18').then(mod => {
            gameEntryModule = mod;
            mod.initGameEntry(refreshData, getUniquePlayerNames());
            return mod;
        }).catch(err => {
            gameEntryPromise = null;
            throw err;
        });
    }
    return gameEntryPromise;
}

function setupLazyGameEntryTriggers() {
    for (const id of ['add-game-btn', 'edit-game-btn']) {
        const btn = document.getElementById(id);
        if (!btn) continue;
        const onFirstClick = async () => {
            if (gameEntryModule) return;
            btn.disabled = true;
            try {
                await ensureGameEntry();
                btn.disabled = false;
                btn.click();
            } catch (error) {
                btn.disabled = false;
                console.error('Failed to load game entry module:', error);
            }
        };
        btn.addEventListener('click', onFirstClick, { once: true });
    }
}

// DOM Elements
const loadingEl = document.getElementById('loading');
const errorEl = document.getElementById('error');
const contentEl = document.getElementById('content');
const tableBodyEl = document.getElementById('leaderboard-body');
const gameRangeInput = document.getElementById('game-range');
const clearRangeBtn = document.getElementById('clear-range');
const gameTypeFilterEl = document.getElementById('game-type-filter');
const scriptFilterEl = document.getElementById('script-filter');
const storytellerFilterEl = document.getElementById('storyteller-filter');
const playerFilterEl = document.getElementById('player-filter');
const roleFilterEl = document.getElementById('role-filter');
const leaderboardFilterEls = [gameTypeFilterEl, scriptFilterEl, storytellerFilterEl, playerFilterEl, roleFilterEl].filter(Boolean);
const resetFiltersBtn = document.getElementById('reset-leaderboard-filters');
const filterResultCountEl = document.getElementById('filter-result-count');
const hideUnder20GamesEl = document.getElementById('hide-under-20-games');
const excludeChaoticEl = document.getElementById('exclude-chaotic-scripts');
const chaoticFilterNoteEl = document.getElementById('chaotic-filter-note');

// Stats elements
const totalGamesEl = document.getElementById('total-games');
const totalPlayersEl = document.getElementById('total-players');
const goodWinsEl = document.getElementById('good-wins');
const evilWinsEl = document.getElementById('evil-wins');
const goodWinsCountEl = document.getElementById('good-wins-count');
const evilWinsCountEl = document.getElementById('evil-wins-count');
const winBarGoodEl = document.getElementById('win-bar-good');
const winBarEvilEl = document.getElementById('win-bar-evil');

/**
 * Initialize the application
 */
async function init() {
    try {
        showLoading();

        // Apply community name from config
        const h1 = document.querySelector('header h1');
        if (h1 && SITE_CONFIG.communityName) {
            h1.textContent = SITE_CONFIG.communityName;
        }

        // Show demo banner if in demo mode
        if (isDemoMode()) {
            const banner = document.createElement('div');
            banner.className = 'demo-banner';
            banner.innerHTML = 'Demo Mode — showing sample data. <a href="https://github.com/RossFW/botc-stats#quick-start-5-steps" target="_blank">Set up your own</a>';
            document.querySelector('.container').prepend(banner);
        }

        // Fetch scripts and game data in parallel
        const [scripts, games] = await Promise.all([
            fetchScripts().catch(e => {
                console.warn('Could not load scripts for categorization:', e);
                return [];
            }),
            fetchGames(),
        ]);
        setScriptCategories(scripts);
        scriptsForTraits = scripts;
        gameLog = games;
        rebuildTrackedCounts();
        populateLeaderboardFilters();

        // Calculate ELO ratings based on current filter
        recalcForFilter();

        // Update stats summary
        updateStatsSummary();

        // Render the leaderboard
        renderLeaderboard();

        // Set up event listeners and lazy game-entry triggers
        setupEventListeners();
        setupLazyGameEntryTriggers();

        showContent();
    } catch (error) {
        if (isNavigationAbort(error)) return;
        console.error('Failed to initialize:', error);
        showError(error.message);
    }
}

/**
 * Show loading state
 */
function showLoading() {
    loadingEl.style.display = 'flex';
    errorEl.style.display = 'none';
    contentEl.style.display = 'none';
}

/**
 * Show error state
 */
function showError(message) {
    loadingEl.style.display = 'none';
    errorEl.style.display = 'block';
    errorEl.querySelector('.error-text').textContent = message;
    contentEl.style.display = 'none';

    // A "Failed to fetch" / network error usually means Supabase is unreachable —
    // most often a paused free project or a wrong URL/key. Add guidance.
    const isConnError = /failed to fetch|networkerror|load failed/i.test(message || '');
    let hint = errorEl.querySelector('.error-hint');
    if (isConnError) {
        if (!hint) {
            hint = document.createElement('div');
            hint.className = 'error-hint';
            hint.style.cssText = 'margin-top:14px;font-size:0.9rem;color:var(--text-secondary);line-height:1.6;text-align:left;max-width:560px;';
            errorEl.appendChild(hint);
        }
        hint.innerHTML =
            "Couldn't reach your Supabase project. Common causes:" +
            '<ul style="margin:8px 0 0;padding-left:20px;">' +
            '<li><strong>Project paused</strong> — free Supabase projects pause after ~1 week of inactivity. Open your Supabase dashboard and resume it.</li>' +
            '<li><strong>Wrong URL or key</strong> — double-check your Project URL and anon key in <code>site-config.js</code>.</li>' +
            '</ul>';
    } else if (hint) {
        hint.remove();
    }
}

/**
 * Show main content
 */
function showContent() {
    loadingEl.style.display = 'none';
    errorEl.style.display = 'none';
    contentEl.style.display = 'block';
}

/**
 * Refresh data from the database (called after game is added)
 */
async function refreshData() {
    try {
        // Force-refetch scripts and games in parallel after mutations
        const [scripts, games] = await Promise.all([
            fetchScripts({ force: true }).catch(e => {
                console.warn('Could not refresh scripts:', e);
                return null;
            }),
            fetchGames({ force: true }),
        ]);

        if (scripts !== null) {
            setScriptCategories(scripts);
            scriptsForTraits = scripts;
        }

        gameLog = games;
        rebuildTrackedCounts();
        populateLeaderboardFilters();

        // Recalculate ELO ratings based on current filter
        recalcForFilter();

        // Update display
        updateStatsSummary();
        renderLeaderboard();

        // Update autocomplete with any new player names if game entry is loaded
        if (gameEntryModule) {
            gameEntryModule.updatePlayerNames(getUniquePlayerNames());
        }
    } catch (error) {
        console.error('Failed to refresh data:', error);
    }
}

/**
 * Filter games using all selected leaderboard filters.
 * @returns {Array} Filtered game log
 */
function getFilteredGames() {
    return filterGames(gameLog, {
        gameType: getFilterSelection(gameTypeFilterEl),
        script: getFilterSelection(scriptFilterEl),
        storyteller: getFilterSelection(storytellerFilterEl),
        player: getFilterSelection(playerFilterEl),
        role: getFilterSelection(roleFilterEl),
        excludeChaotic: !!excludeChaoticEl?.checked,
    }, categorizeScript, name => isChaoticScript(name, scriptsForTraits));
}

/**
 * Fill three-state choices from the loaded history, preserving valid selections.
 */
function populateLeaderboardFilters() {
    const options = getFilterOptions(gameLog);
    setFilterOptions(gameTypeFilterEl, [
        { value: 'Normal', label: 'Full scripts' },
        { value: 'Teensyville', label: 'Teensyville' },
    ]);
    const allScriptNames = new Set([...options.scripts, ...scriptsForTraits.map(script => script.name).filter(Boolean)]);
    setFilterOptions(scriptFilterEl, [...allScriptNames]
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
        .map(value => ({ value, label: value })));
    setFilterOptions(storytellerFilterEl, options.storytellers.map(value => ({ value, label: formatPlayerName(value) })));
    setFilterOptions(playerFilterEl, options.players.map(value => ({ value, label: formatPlayerName(value) })));
    setFilterOptions(roleFilterEl, options.roles.map(value => ({ value, label: formatPlayerName(value) })));
    updateChaoticFilterNote();
    updateNewcomerFilterNote();
    updateFilterSummaries();
}

function updateChaoticFilterNote() {
    if (!chaoticFilterNoteEl) return;
    const names = getChaoticScriptNames(scriptsForTraits, gameLog.map(game => game.game_mode));
    const excluded = !!excludeChaoticEl?.checked;
    const ru = getLanguage() === 'ru';
    chaoticFilterNoteEl.textContent = names.length
        ? (ru
            ? `${excluded ? 'Исключены этим фильтром и отмечены ✕ в фильтре сценариев' : 'Сейчас включены'}: ${names.join(', ')}.`
            : `${excluded ? 'Excluded by this filter and marked ✕ in the Script filter' : 'Currently included'}: ${names.join(', ')}.`)
        : (ru ? 'Сценарии пока не отмечены как хаотичные.' : 'No scripts are currently marked as chaotic.');
}

function updateNewcomerFilterNote() {
    const note = document.getElementById('leaderboard-newcomer-note');
    if (!note) return;
    note.textContent = getLanguage() === 'ru'
        ? 'Игроки с 4 или менее записанными играми всегда скрыты. Флажок дополнительно скрывает игроков с менее чем 20 играми.'
        : 'Players with 4 or fewer tracked games are always hidden. The checkbox also hides players with fewer than 20 games.';
}

function setFilterOptions(filterEl, options) {
    const optionsEl = filterEl?.querySelector('[data-filter-options]');
    if (!optionsEl) return;

    const previousStates = new Map([...optionsEl.querySelectorAll('[data-filter-value]')]
        .map(option => [option.dataset.filterValue, option.dataset.manualFilterState || option.dataset.filterState]));
    const isScriptFilter = filterEl.id === 'script-filter';
    const frag = document.createDocumentFragment();
    options.forEach(option => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'filter-option';
        button.dataset.filterValue = option.value;
        button.dataset.filterLabel = option.label;

        const mark = document.createElement('span');
        mark.className = 'filter-option-mark';
        mark.setAttribute('aria-hidden', 'true');

        const name = document.createElement('span');
        name.className = 'filter-option-name';
        name.textContent = option.label;

        button.append(mark, name);
        setFilterOptionState(button, previousStates.get(option.value) || 'neutral', isScriptFilter);
        frag.appendChild(button);
    });
    optionsEl.replaceChildren(frag);
    applyFilterSearch(filterEl);
}

function setFilterOptionState(optionEl, state, isScriptFilter = null) {
    const states = {
        neutral: { mark: '', label: 'Any', next: 'include' },
        include: { mark: '✓', label: 'Included', next: 'exclude' },
        exclude: { mark: '✕', label: 'Excluded', next: 'clear' },
    };
    const manualState = states[state] ? state : 'neutral';
    optionEl.dataset.manualFilterState = manualState;
    const inScriptFilter = isScriptFilter !== null ? isScriptFilter : !!optionEl.closest('#script-filter');
    const autoExcluded = inScriptFilter
        && !!excludeChaoticEl?.checked
        && isChaoticScript(optionEl.dataset.filterValue, scriptsForTraits);
    const effectiveState = autoExcluded ? 'exclude' : manualState;
    const current = states[effectiveState];
    optionEl.dataset.filterState = effectiveState;
    optionEl.disabled = !!autoExcluded;
    optionEl.querySelector('.filter-option-mark').textContent = current.mark;
    const label = optionEl.dataset.filterLabel || optionEl.querySelector('.filter-option-name').textContent;
    const description = autoExcluded
        ? `${label}: Excluded by the chaotic scripts filter. Turn off that filter to edit this option.`
        : `${label}: ${current.label}. Click to ${current.next}.`;
    optionEl.setAttribute('aria-label', description);
    optionEl.title = description;
}

function getFilterSelection(filterEl) {
    if (!filterEl) return { include: [], exclude: [] };
    const matchControl = filterEl.querySelector('[data-filter-match]');
    const valuesFor = state => [...filterEl.querySelectorAll(`[data-filter-state="${state}"]`)]
        .map(option => option.dataset.filterValue);
    return {
        match: matchControl ? matchControl.value : 'any',
        include: valuesFor('include'),
        exclude: valuesFor('exclude'),
    };
}

function applyFilterSearch(filterEl) {
    const query = filterEl?.querySelector('[data-filter-search]')?.value.trim().toLocaleLowerCase() || '';
    filterEl?.querySelectorAll('.filter-option').forEach(optionEl => {
        const label = optionEl.querySelector('.filter-option-name').textContent.toLocaleLowerCase();
        const original = (optionEl.dataset.filterValue || '').replace(/_/g, ' ').toLocaleLowerCase();
        optionEl.hidden = !label.includes(query) && !original.includes(query);
    });
    const options = [...filterEl.querySelectorAll('.filter-option')];
    const empty = filterEl.querySelector('[data-filter-empty]');
    if (empty) empty.hidden = options.some(option => !option.hidden);
    filterEl.querySelectorAll('[data-filter-action$="-visible"]').forEach(button => {
        button.disabled = !options.some(option => !option.hidden);
    });
}

function updateFilterSummaries() {
    leaderboardFilterEls.forEach(filterEl => {
        const { include, exclude } = getFilterSelection(filterEl);
        const summary = filterEl.querySelector('[data-filter-summary]');
        if (summary) {
            summary.textContent = [include.length ? `✓ ${include.length}` : '', exclude.length ? `✕ ${exclude.length}` : '']
                .filter(Boolean).join(' · ') || 'All';
            summary.setAttribute('aria-label', include.length || exclude.length
                ? `${include.length} included, ${exclude.length} excluded` : 'All');
        }
        filterEl.classList.toggle('has-selection', include.length + exclude.length > 0);
    });
}

function updateFilterResultCount() {
    if (!filterResultCountEl) return;
    const visiblePlayers = getVisibleLeaderboard().length;
    const playerLabel = visiblePlayers === 1 ? 'player ranked' : 'players ranked';
    filterResultCountEl.textContent = `Showing ${currentFilteredGames.length} of ${gameLog.length} games · ${visiblePlayers} ${playerLabel}`;
}

function getVisibleLeaderboard() {
    const visible = leaderboard.filter(player => {
        const trackedGames = trackedCountsByPlayer.get(player.name) || 0;
        return trackedGames >= 5 && (!hideUnder20GamesEl?.checked || trackedGames >= 20);
    });
    const ratingOrder = [...visible].sort((a, b) => b.rating - a.rating);
    const rankByName = new Map(ratingOrder.map((player, index) => [player.name, index + 1]));
    return visible.map(player => ({ ...player, rank: rankByName.get(player.name) }));
}

/**
 * Recalculate ELO and leaderboard based on current game type filter.
 */
function recalcForFilter() {
    currentFilteredGames = getFilteredGames();
    players = recalcAll(currentFilteredGames, gameLog);
    leaderboard = getLeaderboard(players, 1);
    updateFilterSummaries();
    updateFilterResultCount();
}

/**
 * Update the stats summary cards
 */
function updateStatsSummary() {
    const filteredGames = currentFilteredGames;
    const totalGames = filteredGames.length;
    const noGamesMsg = document.getElementById('no-games-msg');

    if (totalGames === 0) {
        totalGamesEl.textContent = 0;
        totalPlayersEl.textContent = 0;
        goodWinsEl.textContent = '0%';
        evilWinsEl.textContent = '0%';
        if (goodWinsCountEl) goodWinsCountEl.textContent = '0';
        if (evilWinsCountEl) evilWinsCountEl.textContent = '0';
        if (winBarGoodEl) winBarGoodEl.style.display = 'none';
        if (winBarEvilEl) winBarEvilEl.style.display = 'none';
        if (noGamesMsg) {
            noGamesMsg.textContent = gameLog.length ? 'No games match the selected filters' : 'No games logged yet';
            noGamesMsg.style.display = 'block';
        }
        return;
    }

    // Hide message
    if (noGamesMsg) {
        noGamesMsg.textContent = 'No games logged yet';
        noGamesMsg.style.display = 'none';
    }

    const goodWins = filteredGames.filter(g => g.winning_team === 'Good').length;
    const evilWins = filteredGames.filter(g => g.winning_team === 'Evil').length;
    const uniquePlayers = new Set(filteredGames.flatMap(g => g.players.map(p => p.name))).size;

    totalGamesEl.textContent = totalGames;
    totalPlayersEl.textContent = uniquePlayers;
    const goodPct = ((goodWins / totalGames) * 100).toFixed(1);
    const evilPct = ((evilWins / totalGames) * 100).toFixed(1);
    goodWinsEl.textContent = `${goodPct}%`;
    evilWinsEl.textContent = `${evilPct}%`;
    if (goodWinsCountEl) goodWinsCountEl.textContent = goodWins;
    if (evilWinsCountEl) evilWinsCountEl.textContent = evilWins;

    // Hide bar segment when 0%, show when > 0%
    if (winBarGoodEl) {
        winBarGoodEl.style.display = goodWins > 0 ? '' : 'none';
        winBarGoodEl.style.width = `${goodPct}%`;
    }
    if (winBarEvilEl) {
        winBarEvilEl.style.display = evilWins > 0 ? '' : 'none';
        winBarEvilEl.style.width = `${evilPct}%`;
    }
}

/**
 * Parse game range input
 * @returns {{start: number|null, end: number|null}}
 */
function parseGameRange() {
    const rangeStr = gameRangeInput.value.trim();
    if (!rangeStr) {
        return { start: null, end: null };
    }

    try {
        if (rangeStr.includes('-')) {
            const parts = rangeStr.split('-');
            if (parts.length === 2) {
                const start = parts[0].trim() ? parseInt(parts[0].trim()) : null;
                const end = parts[1].trim() ? parseInt(parts[1].trim()) : null;
                return { start, end };
            }
        } else {
            const gameNum = parseInt(rangeStr);
            return { start: gameNum, end: gameNum };
        }
    } catch {
        return { start: null, end: null };
    }

    return { start: null, end: null };
}

/**
 * Render the leaderboard table
 */
function renderLeaderboard() {
    const { start, end } = parseGameRange();

    // Sort the leaderboard
    const sortedLeaderboard = getVisibleLeaderboard().sort((a, b) => {
        let aVal, bVal;

        switch (currentSort.column) {
            case 'rank':
                aVal = a.rank;
                bVal = b.rank;
                break;
            case 'name':
                aVal = a.name.toLowerCase();
                bVal = b.name.toLowerCase();
                return currentSort.ascending
                    ? aVal.localeCompare(bVal)
                    : bVal.localeCompare(aVal);
            case 'rating':
                aVal = a.rating;
                bVal = b.rating;
                break;
            case 'good_elo':
                aVal = a.goodRating ?? 1500;
                bVal = b.goodRating ?? 1500;
                break;
            case 'evil_elo':
                aVal = a.evilRating ?? 1500;
                bVal = b.evilRating ?? 1500;
                break;
            case 'overall':
                aVal = a.overallWinPct || 0;
                bVal = b.overallWinPct || 0;
                break;
            case 'good':
                aVal = a.goodWinPct || 0;
                bVal = b.goodWinPct || 0;
                break;
            case 'evil':
                aVal = a.evilWinPct || 0;
                bVal = b.evilWinPct || 0;
                break;
            case 'games':
                aVal = a.gamesPlayed;
                bVal = b.gamesPlayed;
                break;
            default:
                aVal = a.rating;
                bVal = b.rating;
        }

        return currentSort.ascending ? aVal - bVal : bVal - aVal;
    });

    // Clear existing rows
    tableBodyEl.innerHTML = '';

    if (!sortedLeaderboard.length) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 10;
        cell.className = 'leaderboard-empty';
        const ru = getLanguage() === 'ru';
        cell.textContent = hideUnder20GamesEl?.checked
            ? (ru ? 'Нет игроков с 20 или более записанными играми в выбранных играх.' : 'No players with 20 or more tracked games match this selection.')
            : (ru ? 'Нет игроков с 5 или более записанными играми в выбранных играх.' : 'No players with 5 or more tracked games match this selection.');
        row.appendChild(cell);
        tableBodyEl.appendChild(row);
    }

    // Add rows in a single DOM insertion
    const frag = document.createDocumentFragment();
    sortedLeaderboard.forEach((player) => {
        const delta = getRatingDelta(player, start, end);
        const deltaStr = delta !== null ? (delta >= 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)) : '-';
        const deltaClass = delta !== null ? (delta > 0 ? 'delta-positive' : delta < 0 ? 'delta-negative' : '') : '';
        const deltaTextClass = delta !== null ? (delta > 0 ? 'delta-positive-text' : delta < 0 ? 'delta-negative-text' : '') : '';

        const row = document.createElement('tr');
        row.className = `clickable ${deltaClass}`;
        row.dataset.playerName = player.name;

        // Rank styling
        let rankClass = '';
        if (player.rank === 1) rankClass = 'rank-1';
        else if (player.rank === 2) rankClass = 'rank-2';
        else if (player.rank === 3) rankClass = 'rank-3';

        const goodElo = (player.goodRating ?? player.rating).toFixed(1);
        const evilElo = (player.evilRating ?? player.rating).toFixed(1);

        row.innerHTML = `
            <td class="rank ${rankClass}">${player.rank}</td>
            <td class="player-name">${escapeHtml(formatPlayerName(player.name))}</td>
            <td class="rating">${player.rating.toFixed(1)}</td>
            <td class="rating good-elo">${goodElo}</td>
            <td class="rating evil-elo">${evilElo}</td>
            <td class="delta ${deltaTextClass}">${deltaStr}</td>
            <td class="pct">
                <div class="pct-bar">
                    <span>${pctToStr(player.overallWinPct)}%</span>
                    <div class="bar">
                        <div class="bar-fill overall" style="width: ${player.overallWinPct || 0}%"></div>
                    </div>
                </div>
            </td>
            <td class="pct">
                <div class="pct-bar">
                    <span>${pctToStr(player.goodWinPct)}%</span>
                    <div class="bar">
                        <div class="bar-fill good" style="width: ${player.goodWinPct || 0}%"></div>
                    </div>
                </div>
            </td>
            <td class="pct">
                <div class="pct-bar">
                    <span>${pctToStr(player.evilWinPct)}%</span>
                    <div class="bar">
                        <div class="bar-fill evil" style="width: ${player.evilWinPct || 0}%"></div>
                    </div>
                </div>
            </td>
            <td class="games">${player.gamesPlayed}</td>
        `;

        row.addEventListener('click', () => showPlayerModal(player));
        frag.appendChild(row);
    });
    tableBodyEl.appendChild(frag);

    // Update column headers for sort indicators
    updateSortIndicators();
}

/**
 * Format player name for display (replace underscores with spaces)
 */
function formatPlayerName(name) {
    return name.replace(/_/g, ' ');
}

/**
 * Update sort indicators on column headers
 */
function updateSortIndicators() {
    document.querySelectorAll('.leaderboard-table th[data-sort]').forEach(th => {
        th.classList.remove('sorted-asc', 'sorted-desc');
        if (th.dataset.sort === currentSort.column) {
            th.classList.add(currentSort.ascending ? 'sorted-asc' : 'sorted-desc');
        }
    });
}

/**
 * Set up event listeners
 */
function setupEventListeners() {
    window.addEventListener('botc:languagechange', updateChaoticFilterNote);
    window.addEventListener('botc:languagechange', updateNewcomerFilterNote);
    excludeChaoticEl?.addEventListener('change', updateChaoticFilterNote);
    window.addEventListener('botc:languagechange', () => leaderboardFilterEls.forEach(applyFilterSearch));
    window.addEventListener('botc:data-refreshed', (event) => {
        const detail = event.detail || {};
        if (detail.key === 'scripts' && Array.isArray(detail.data)) {
            setScriptCategories(detail.data);
            scriptsForTraits = detail.data;
        } else if (detail.key === 'games' && Array.isArray(detail.data)) {
            gameLog = detail.data;
            rebuildTrackedCounts();
            if (gameEntryModule) gameEntryModule.updatePlayerNames(getUniquePlayerNames());
        } else {
            return;
        }
        populateLeaderboardFilters();
        recalcForFilter();
        updateStatsSummary();
        renderLeaderboard();
    });
    // Game range input
    gameRangeInput.addEventListener('input', () => {
        renderLeaderboard();
    });

    // Clear range button
    clearRangeBtn.addEventListener('click', () => {
        gameRangeInput.value = '';
        renderLeaderboard();
    });

    // Recalculate ratings, summary cards, and leaderboard whenever filters change.
    leaderboardFilterEls.forEach(filterEl => {
        filterEl.addEventListener('change', event => {
            if (!event.target.matches('[data-filter-match]')) return;
            recalcForFilter();
            updateStatsSummary();
            renderLeaderboard();
        });

        filterEl.querySelector('[data-filter-search]')?.addEventListener('input', () => applyFilterSearch(filterEl));

        filterEl.addEventListener('click', event => {
            const option = event.target.closest('[data-filter-value]');
            const action = event.target.closest('[data-filter-action]')?.dataset.filterAction;
            if (!option && !action) return;

            if (option) {
                const nextState = { neutral: 'include', include: 'exclude', exclude: 'neutral' };
                setFilterOptionState(option, nextState[option.dataset.filterState]);
            } else {
                filterEl.querySelectorAll('[data-filter-value]').forEach(optionEl => {
                    if (action === 'clear') setFilterOptionState(optionEl, 'neutral');
                    else if (!optionEl.hidden && !optionEl.disabled) setFilterOptionState(optionEl, action === 'include-visible' ? 'include' : 'exclude');
                });
            }

            recalcForFilter();
            updateStatsSummary();
            renderLeaderboard();
        });

        filterEl.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            filterEl.open = false;
            filterEl.querySelector('summary').focus();
        });

        filterEl.addEventListener('toggle', () => {
            if (filterEl.open) leaderboardFilterEls.forEach(other => {
                if (other !== filterEl) other.open = false;
            });
        });
    });

    document.addEventListener('click', event => {
        leaderboardFilterEls.forEach(filterEl => {
            if (!filterEl.contains(event.target)) filterEl.open = false;
        });
    });

    resetFiltersBtn?.addEventListener('click', () => {
        leaderboardFilterEls.forEach(filterEl => {
            const match = filterEl.querySelector('[data-filter-match]');
            if (match) match.value = 'all';
            const search = filterEl.querySelector('[data-filter-search]');
            if (search) search.value = '';
            filterEl.querySelectorAll('[data-filter-value]').forEach(option => {
                setFilterOptionState(option, 'neutral');
            });
            filterEl.open = false;
            applyFilterSearch(filterEl);
        });
        if (hideUnder20GamesEl) hideUnder20GamesEl.checked = false;
        if (excludeChaoticEl) excludeChaoticEl.checked = true;
        populateLeaderboardFilters();
        gameRangeInput.value = '';
        recalcForFilter();
        updateStatsSummary();
        renderLeaderboard();
    });

    excludeChaoticEl?.addEventListener('change', () => {
        populateLeaderboardFilters();
        recalcForFilter();
        updateStatsSummary();
        renderLeaderboard();
    });

    hideUnder20GamesEl?.addEventListener('change', () => {
        updateFilterResultCount();
        renderLeaderboard();
    });

    // Column sorting
    document.querySelectorAll('.leaderboard-table th[data-sort]').forEach(th => {
        th.addEventListener('click', () => {
            const column = th.dataset.sort;
            if (currentSort.column === column) {
                currentSort.ascending = !currentSort.ascending;
            } else {
                currentSort.column = column;
                currentSort.ascending = column === 'name'; // Default ascending for name
            }
            renderLeaderboard();
        });
    });

    // Modal close
    document.querySelector('.modal-close').addEventListener('click', closePlayerModal);
    document.querySelector('.modal-overlay').addEventListener('click', (e) => {
        if (e.target.classList.contains('modal-overlay')) {
            closePlayerModal();
        }
    });

    // ESC key to close modal
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closePlayerModal();
        }
    });
}

/**
 * Show player details modal with rating chart
 */
function showPlayerModal(player) {
    const modal = document.querySelector('.modal-overlay');
    const modalTitle = document.querySelector('.modal h3');
    const chartContainer = document.getElementById('rating-chart');

    modalTitle.textContent = `${formatPlayerName(player.name)} - Rating History`;

    // Show modal
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Render chart using Chart.js
    renderRatingChart(player, chartContainer);
}

/**
 * Close player modal
 */
function closePlayerModal() {
    const modal = document.querySelector('.modal-overlay');
    modal.classList.remove('active');
    document.body.style.overflow = '';

    // Destroy existing chart
    const chartContainer = document.getElementById('rating-chart');
    if (chartContainer.chart) {
        chartContainer.chart.destroy();
    }
}

/**
 * Render rating history chart
 */
async function renderRatingChart(player, container) {
    // Destroy existing chart if any
    if (container.chart) {
        container.chart.destroy();
    }

    let ChartCtor;
    try {
        ChartCtor = await ensureChartJs();
    } catch (error) {
        console.warn('Could not load Chart.js:', error);
        return;
    }

    const modal = document.querySelector('.modal-overlay');
    if (modal && !modal.classList.contains('active')) return;

    const history = (player.splitRatingHistory && player.splitRatingHistory.length)
        ? player.splitRatingHistory
        : player.ratingHistory;
    const gameNumbers = history.map(h => h.gameNumber);
    const avgRatings = history.map(h => h.avgRating ?? h.rating);
    const goodRatings = history.map(h => h.goodRating ?? h.rating);
    const evilRatings = history.map(h => h.evilRating ?? h.rating);
    const overallPcts = history.map(h => h.overallWinPct);
    const goodPcts = history.map(h => h.goodWinPct);
    const evilPcts = history.map(h => h.evilWinPct);

    const ctx = container.getContext('2d');

    container.chart = new ChartCtor(ctx, {
        type: 'line',
        data: {
            labels: gameNumbers,
            datasets: [
                {
                    label: 'Avg Elo',
                    data: avgRatings,
                    borderColor: '#60a5fa',
                    backgroundColor: 'rgba(96, 165, 250, 0.1)',
                    yAxisID: 'y',
                    tension: 0.1,
                    pointRadius: 3,
                    borderWidth: 2.5,
                },
                {
                    label: 'Good Elo',
                    data: goodRatings,
                    borderColor: '#4ade80',
                    backgroundColor: 'rgba(74, 222, 128, 0.08)',
                    yAxisID: 'y',
                    tension: 0.1,
                    pointRadius: 2,
                },
                {
                    label: 'Evil Elo',
                    data: evilRatings,
                    borderColor: '#f87171',
                    backgroundColor: 'rgba(248, 113, 113, 0.08)',
                    yAxisID: 'y',
                    tension: 0.1,
                    pointRadius: 2,
                },
                {
                    label: 'Overall Win %',
                    data: overallPcts,
                    borderColor: '#a78bfa',
                    borderDash: [5, 5],
                    yAxisID: 'y1',
                    tension: 0.1,
                    pointRadius: 2,
                    hidden: true,
                },
                {
                    label: 'Good Win %',
                    data: goodPcts,
                    borderColor: '#22c55e',
                    borderDash: [3, 4],
                    yAxisID: 'y1',
                    tension: 0.1,
                    pointRadius: 1.5,
                    hidden: true,
                },
                {
                    label: 'Evil Win %',
                    data: evilPcts,
                    borderColor: '#ef4444',
                    borderDash: [3, 4],
                    yAxisID: 'y1',
                    tension: 0.1,
                    pointRadius: 1.5,
                    hidden: true,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                mode: 'index',
                intersect: false,
            },
            plugins: {
                legend: {
                    labels: {
                        color: '#eaeaea',
                    },
                },
                tooltip: {
                    backgroundColor: '#1a1a2e',
                    titleColor: '#eaeaea',
                    bodyColor: '#a0a0a0',
                    borderColor: '#2d3748',
                    borderWidth: 1,
                },
            },
            scales: {
                x: {
                    title: {
                        display: true,
                        text: 'Game Number',
                        color: '#a0a0a0',
                    },
                    ticks: {
                        color: '#a0a0a0',
                    },
                    grid: {
                        color: '#2d3748',
                    },
                },
                y: {
                    type: 'linear',
                    display: true,
                    position: 'left',
                    title: {
                        display: true,
                        text: 'Rating',
                        color: '#60a5fa',
                    },
                    ticks: {
                        color: '#60a5fa',
                    },
                    grid: {
                        color: '#2d3748',
                    },
                },
                y1: {
                    type: 'linear',
                    display: true,
                    position: 'right',
                    title: {
                        display: true,
                        text: 'Win %',
                        color: '#a78bfa',
                    },
                    ticks: {
                        color: '#a78bfa',
                    },
                    grid: {
                        drawOnChartArea: false,
                    },
                    min: 0,
                    max: 100,
                },
            },
        },
    });
    localizeChart(container.chart);
}

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', init);

