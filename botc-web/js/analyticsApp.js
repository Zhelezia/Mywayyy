/**
 * Analytics Application - Main entry point for the analytics dashboard.
 */

import { fetchGames, fetchScripts, isDemoMode, isNavigationAbort } from './supabase.js?v=2026-12-19';
import { setScriptCategories } from './config.js?v=2026-12-19';
import SITE_CONFIG from './site-config.js?v=2026-12-13';
import { localizeChart, tr, getLanguage } from './i18n.mjs?v=2026-12-19';
import { isChaoticScript, getChaoticScriptNames } from './scriptTraits.mjs?v=chaotic-names-2026-12-03';
import { characterRoleKey } from './roleNames.mjs?v=2026-12-19';
import { gameSeatCount, expectedGoodWinPct, evilTeamLabel } from './gameSize.mjs?v=2026-12-19';
import { replayGames } from './elo.js?v=2026-12-19';
import {
    computeBiggestUpsets,
    computeRoleMatchups,
    computeStorytellerBreakdowns,
    computeGlobalPlayerPairs,
    computeMetaTrends,
} from './advancedStats.mjs?v=2026-12-19';
import {
    StorytellerAnalytics,
    extractStorytellers,
    categorizeScript,
    getCharacterRoleType,
    analyzeHeadToHead,
    calculateCharacterElo,
    getCharacterScriptBreakdown, unassignedRoles, startingRoleSeats
} from './analytics.js?v=2026-12-19';
import { ensureChartJs } from './chartLoader.mjs?v=2026-12-19';

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function playerHasRole(player, targetRole) {
    return startingRoleSeats(player).some(seat => characterRoleKey(seat.role) === targetRole);
}

function updateStartingRoleLabels() {
    const ru = getLanguage() === 'ru';
    const startingRolesNote = document.getElementById('starting-roles-note');
    if (startingRolesNote) {
        startingRolesNote.textContent = ru
            ? 'Статистика ролей учитывает начальные роли и стороны, на которых игроки закончили игру.'
            : 'Character statistics use starting roles and the teams players finished on.';
    }
    const gameSizeNote = document.getElementById('game-size-method-note');
    if (gameSizeNote) {
        gameSizeNote.textContent = ru
            ? 'Ожидаемые значения — упрощённая модель: случайная казнь каждый день, пропуск при четырёх живых и отсутствие способностей. В играх на 5–6 человек Демон выбирает случайного живого игрока, кроме себя (в том числе Приспешника); в играх от 7 — случайного доброго. Странники не учитываются в размере игры. На реальные результаты влияют сценарий, способности и решения игроков.'
            : 'Expected rates use a simplified model: random daily executions, a skip at four alive, and no character abilities. With 5–6 players, the Demon targets a random living player other than themselves (including the Minion); with 7+, a random good player. Travellers are excluded from game size. Actual results depend on the script, abilities, and players’ decisions.';
    }
    const matchupsNote = document.getElementById('role-matchups-note');
    if (matchupsNote) {
        matchupsNote.textContent = ru
            ? 'Пары начальных ролей отсортированы по разнице с базовым винрейтом добра/зла на тех же сценариях с учётом числа игр. Нажмите на строку, чтобы открыть игры.'
            : 'Starting-role matchups ranked by lift over each script’s baseline Good/Evil win rate, weighted by games played. Click any row to inspect those games.';
    }
    const upsetsNote = document.getElementById('upsets-note');
    if (upsetsNote) {
        upsetsNote.textContent = ru
            ? 'Игры, в которых победил аутсайдер по Эло до игры (средний Эло добра против среднего Эло зла). Нажмите на строку, чтобы открыть детали игры.'
            : 'Games where the pregame Elo underdog won (computed from each side\'s pregame Good Elo vs. Evil Elo average). Click any row to open game details.';
    }
    const pairsNote = document.getElementById('pairs-note');
    if (pairsNote) {
        pairsNote.textContent = ru
            ? 'Лучшие дуэты и противостояния отсортированы по разнице с ожидаемым винрейтом пары (на основе личных винрейтов игроков за добро и зло) с учётом числа игр. Нажмите на строку, чтобы открыть разбор 1 на 1.'
            : 'Top teammate duos and rivalries ranked by lift over each pair’s expected win rate (based on their individual Good/Evil win rates), weighted by games played. Click any row to open their full Head-to-Head breakdown.';
    }
    const trendsNote = document.getElementById('trends-note');
    if (trendsNote) {
        trendsNote.textContent = ru
            ? 'Отслеживайте, как со временем меняются баланс добра и зла, активность группы и средний размер партий.'
            : 'Track how your group’s Good vs. Evil balance, play frequency, and table sizes evolve over time.';
    }
}
window.addEventListener('botc:languagechange', updateStartingRoleLabels);
window.addEventListener('botc:languagechange', updateChaoticFilterExplanation);
window.addEventListener('botc:languagechange', () => {
    if (!currentAnalytics) return;
    dirtyTabs.add('role-matchups');
    dirtyTabs.add('pairs');
    dirtyTabs.add('meta-trends');
    if (['role-matchups', 'pairs', 'meta-trends'].includes(activeTab)) {
        renderTabIfDirty(activeTab);
    }
});

// ==========================================
// STATE
// ==========================================

let allGames = [];
let scriptsForTraits = [];
let currentAnalytics = null;
let currentAnalyticsGames = [];
let characterEloRatings = null;  // Lazily calculated when Characters tab is viewed
let currentReplayResult = null;  // Lazily calculated { players, gameOdds }
let currentStorytellerBreakdowns = null; // Lazily calculated for Storytellers tab/modal
let trendsRollingChart = null;
let trendsMonthlyChart = null;
let activeTab = 'pairs';
const LAZY_TABS = ['pairs', 'meta-trends', 'scripts', 'characters', 'role-matchups', 'upsets', 'modifiers', 'game-size', 'storytellers'];
let dirtyTabs = new Set(LAZY_TABS);
let currentSortColumn = {};
let currentSortAscending = {};

function markAllTabsDirty() {
    dirtyTabs = new Set(LAZY_TABS);
}

function ensureCharacterElo() {
    if (!characterEloRatings) {
        characterEloRatings = calculateCharacterElo(currentAnalyticsGames);
    }
    return characterEloRatings;
}

function ensureReplayResult() {
    if (!currentReplayResult) {
        currentReplayResult = replayGames(currentAnalytics?.games || currentAnalyticsGames, allGames);
    }
    return currentReplayResult;
}

function ensureGameOdds() {
    return ensureReplayResult().gameOdds;
}

function ensureEloPlayers() {
    return ensureReplayResult().players;
}

function ensureStorytellerBreakdowns() {
    if (!currentStorytellerBreakdowns && currentAnalytics) {
        currentStorytellerBreakdowns = computeStorytellerBreakdowns(currentAnalytics.games);
    }
    return currentStorytellerBreakdowns || {};
}

function renderTabIfDirty(tabId) {
    if (!currentAnalytics || !dirtyTabs.has(tabId)) return;
    dirtyTabs.delete(tabId);
    switch (tabId) {
        case 'pairs': updatePairsTab(); break;
        case 'meta-trends': updateMetaTrendsTab(); break;
        case 'scripts': updateScriptsTab(); break;
        case 'characters': updateCharactersTab(); break;
        case 'role-matchups': updateRoleMatchupsTab(); break;
        case 'upsets': updateUpsetsTab(); break;
        case 'modifiers': updateModifiersTab(); break;
        case 'game-size': updateGameSizeTab(); break;
        case 'storytellers': updateStorytellersTab(); break;
    }
}

// ==========================================
// INITIALIZATION
// ==========================================

async function initAnalyticsPage() {
    try {
        updateStartingRoleLabels();
        await loadData();
        setupEventListeners();
        showContent();
    } catch (error) {
        if (isNavigationAbort(error)) return;
        console.error('Failed to initialize analytics:', error);
        showError(error?.message);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAnalyticsPage, { once: true });
} else {
    initAnalyticsPage();
}

/**
 * Load game data from Supabase.
 */
async function loadData() {
    // Apply community name from config
    const h1 = document.querySelector('header h1');
    if (h1 && SITE_CONFIG.communityName) {
        h1.textContent = SITE_CONFIG.communityName + ' Analytics';
    }

    // Show demo banner if in demo mode
    if (isDemoMode()) {
        const banner = document.createElement('div');
        banner.className = 'demo-banner';
        banner.innerHTML = 'Demo Mode — showing sample data. <a href="https://github.com/RossFW/botc-stats#quick-start-5-steps" target="_blank">Set up your own</a>';
        document.querySelector('.container').prepend(banner);
    }

    const [scripts, games] = await Promise.all([
        fetchScripts().catch(e => {
            console.warn('Could not load scripts for categorization:', e);
            return [];
        }),
        fetchGames(),
    ]);
    scriptsForTraits = scripts;
    setScriptCategories(scripts);
    allGames = games;
    updateChaoticFilterExplanation();

    // Initialize analytics with all games (heavy derived caches stay lazy per tab)
    currentAnalyticsGames = getAnalyticsGames();
    currentAnalytics = new StorytellerAnalytics(currentAnalyticsGames, 'All');
    characterEloRatings = null;
    currentReplayResult = null;
    currentStorytellerBreakdowns = null;
    markAllTabsDirty();

    const activeBtn = document.querySelector('.tab-btn.active');
    if (activeBtn?.dataset.tab) activeTab = activeBtn.dataset.tab;

    // Populate dropdowns
    populateStorytellerDropdown();
    populatePlayerDropdowns();
    populateScriptFilterDropdown();
    populateGameSizePlayerFilter();

    // Update summary and only the currently visible tab
    updateSummary();
    renderTabIfDirty(activeTab);
}

/**
 * Set up event listeners.
 */
function setupEventListeners() {
    // Tab switching
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Storyteller filter
    document.getElementById('storyteller-filter').addEventListener('change', onFilterChange);
    document.getElementById('exclude-chaotic-analytics')?.addEventListener('change', onFilterChange);
    document.getElementById('exclude-chaotic-analytics')?.addEventListener('change', updateChaoticFilterExplanation);

    // Game type filter
    document.getElementById('game-type-filter').addEventListener('change', onFilterChange);

    // Modifier filter
    document.getElementById('modifier-filter').addEventListener('change', onFilterChange);

    // Character & Role Matchup filters
    document.getElementById('script-filter').addEventListener('change', updateCharactersTab);
    document.getElementById('role-type-filter').addEventListener('change', updateCharactersTab);
    document.getElementById('hide-scripts-under-5-games').addEventListener('change', updateScriptsTab);
    document.getElementById('hide-roles-under-5-games').addEventListener('change', updateCharactersTab);
    document.getElementById('matchup-type-filter')?.addEventListener('change', updateRoleMatchupsTab);
    document.getElementById('hide-matchups-under-3-games')?.addEventListener('change', updateRoleMatchupsTab);
    document.getElementById('hide-pairs-under-5-games')?.addEventListener('change', updatePairsTab);
    document.getElementById('trends-window-select')?.addEventListener('change', updateMetaTrendsTab);

    // Head-to-head analyze button
    document.getElementById('h2h-analyze-btn').addEventListener('click', analyzeH2H);

    // Game size player filter
    const gameSizeFilter = document.getElementById('game-size-player-filter');
    if (gameSizeFilter) gameSizeFilter.addEventListener('change', updateGameSizeTab);

    // Table sorting
    document.querySelectorAll('.analytics-table th[data-sort]').forEach(th => {
        th.addEventListener('click', () => handleSort(th));
    });

    // ESC key to close modals
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeGameDetail();
            closeScriptDetail();
            closeCharacterDetail();
            closeStorytellerDetail();
        }
    });

    // Script detail modal close
    const scriptModal = document.getElementById('script-detail-modal');
    if (scriptModal) {
        scriptModal.querySelector('.modal-close').onclick = closeScriptDetail;
        scriptModal.addEventListener('click', (e) => {
            if (e.target === scriptModal) closeScriptDetail();
        });
    }

    // Game detail modal close
    const gameModal = document.getElementById('game-detail-modal');
    if (gameModal) {
        gameModal.querySelector('.modal-close').onclick = closeGameDetail;
        gameModal.addEventListener('click', (e) => {
            if (e.target === gameModal) closeGameDetail();
        });
    }

    // Storyteller detail modal close
    const stModal = document.getElementById('storyteller-detail-modal');
    if (stModal) {
        stModal.querySelector('.modal-close').onclick = closeStorytellerDetail;
        stModal.addEventListener('click', (e) => {
            if (e.target === stModal) closeStorytellerDetail();
        });
    }

    // Silently apply fresh data if background stale-while-revalidate finishes with newer records
    window.addEventListener('botc:data-refreshed', (event) => {
        const detail = event.detail || {};
        if (detail.key === 'scripts' && Array.isArray(detail.data)) {
            scriptsForTraits = detail.data;
            setScriptCategories(detail.data);
            updateChaoticFilterExplanation();
            onFilterChange();
        } else if (detail.key === 'games' && Array.isArray(detail.data)) {
            allGames = detail.data;
            updateChaoticFilterExplanation();
            populateStorytellerDropdown();
            onFilterChange();
        }
    });
}

/**
 * Show main content and hide loading.
 */
function showContent() {
    document.getElementById('loading').style.display = 'none';
    document.getElementById('content').style.display = 'block';
}

/**
 * Show error state.
 */
function showError(message) {
    document.getElementById('loading').style.display = 'none';
    const errorEl = document.getElementById('error');
    errorEl.style.display = 'block';
    const textEl = errorEl.querySelector('.error-text');
    if (textEl) {
        textEl.textContent = message ? `Failed to load data: ${message}` : 'Failed to load data';
    }
}

// ==========================================
// TAB MANAGEMENT
// ==========================================

/**
 * Switch to a different tab.
 * @param {string} tabId - Tab ID to switch to
 */
function switchTab(tabId) {
    activeTab = tabId;

    // Update tab buttons
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabId);
    });

    // Update tab content
    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.toggle('active', content.id === `${tabId}-tab`);
    });

    // Lazily render this tab on first visit after load or filter change
    renderTabIfDirty(tabId);
}

// ==========================================
// DROPDOWN POPULATION
// ==========================================

/**
 * Populate the storyteller dropdown.
 */
function populateStorytellerDropdown() {
    const select = document.getElementById('storyteller-filter');
    const selected = select.value || 'All';
    const storytellers = extractStorytellers(allGames);

    select.innerHTML = '<option value="All">All Games</option>';
    const frag = document.createDocumentFragment();
    storytellers.forEach(st => {
        const option = document.createElement('option');
        option.value = st;
        option.textContent = st.replace(/_/g, ' ');
        frag.appendChild(option);
    });
    select.appendChild(frag);
    select.value = storytellers.includes(selected) ? selected : 'All';
}

/**
 * Populate player dropdowns (H2H).
 */
function populatePlayerDropdowns() {
    const playerNames = currentAnalytics.getPlayerNames();

    // H2H dropdowns
    const h2hPlayer1 = document.getElementById('h2h-player1');
    const h2hPlayer2 = document.getElementById('h2h-player2');

    playerNames.forEach(name => {
        const opt1 = document.createElement('option');
        opt1.value = name;
        opt1.textContent = name.replace(/_/g, ' ');
        h2hPlayer1.appendChild(opt1);

        const opt2 = document.createElement('option');
        opt2.value = name;
        opt2.textContent = name.replace(/_/g, ' ');
        h2hPlayer2.appendChild(opt2);
    });
}

/**
 * Populate the script filter dropdown in characters tab.
 */
function populateScriptFilterDropdown() {
    const select = document.getElementById('script-filter');
    const selected = select.value;
    const fixedOptions = new Set([...select.options]
        .filter(option => !option.hasAttribute('data-script-option'))
        .map(option => option.value));
    select.querySelectorAll('[data-script-option]').forEach(option => option.remove());
    const scriptNames = new Set([
        ...Object.keys(currentAnalytics.scriptStats),
        ...allGames.map(game => game.game_mode).filter(Boolean),
        ...scriptsForTraits.map(script => script.name).filter(Boolean),
    ]);
    const scripts = [...scriptNames].sort((a, b) =>
        a.toLowerCase().localeCompare(b.toLowerCase())
    );

    scripts.forEach(script => {
        const option = document.createElement('option');
        option.dataset.scriptOption = '';
        option.value = script;
        option.textContent = script || '(Unknown)';
        select.appendChild(option);
    });
    select.value = scripts.includes(selected) || fixedOptions.has(selected) ? selected : 'All';
}

// ==========================================
// STORYTELLER CHANGE
// ==========================================

/**
 * Handle storyteller filter change.
 */
function onFilterChange() {
    const storyteller = document.getElementById('storyteller-filter').value;
    const modifierFilter = document.getElementById('modifier-filter').value;
    const gameTypeFilter = document.getElementById('game-type-filter').value;
    currentAnalyticsGames = getAnalyticsGames();
    currentAnalytics = new StorytellerAnalytics(currentAnalyticsGames, storyteller, modifierFilter, gameTypeFilter);
    characterEloRatings = null;
    currentReplayResult = null;
    currentStorytellerBreakdowns = null;
    markAllTabsDirty();
    populateScriptFilterDropdown();
    populateGameSizePlayerFilter();

    // Update summary and only the currently active tab; hidden tabs render lazily on switch
    updateSummary();
    renderTabIfDirty(activeTab);

    document.getElementById('h2h-results').style.display = 'none';
    document.getElementById('h2h-no-results').style.display = 'block';

    // Repopulate player dropdowns for filtered analytics
    repopulatePlayerDropdowns();
}

function getAnalyticsGames() {
    const excludeChaotic = document.getElementById('exclude-chaotic-analytics')?.checked;
    return excludeChaotic
        ? allGames.filter(game => !isChaoticScript(game.game_mode, scriptsForTraits))
        : allGames;
}

function updateChaoticFilterExplanation() {
    const note = document.getElementById('chaotic-analytics-note');
    if (!note) return;
    const names = getChaoticScriptNames(scriptsForTraits, allGames.map(game => game.game_mode));
    const excluded = !!document.getElementById('exclude-chaotic-analytics')?.checked;
    const ru = getLanguage() === 'ru';
    note.textContent = names.length
        ? (ru
            ? `${excluded ? 'Исключены из статистики и отмечены ✕ в фильтре сценариев рейтинга' : 'Сейчас включены'}: ${names.join(', ')}.`
            : `${excluded ? 'Excluded from analytics and marked ✕ in the leaderboard Script filter' : 'Currently included'}: ${names.join(', ')}.`)
        : (ru ? 'Сценарии пока не отмечены как хаотичные.' : 'No scripts are currently marked as chaotic.');
}

/**
 * Repopulate player dropdowns after storyteller change.
 */
function repopulatePlayerDropdowns() {
    const playerNames = currentAnalytics.getPlayerNames();

    // Clear and repopulate H2H dropdowns
    const h2hPlayer1 = document.getElementById('h2h-player1');
    const h2hPlayer2 = document.getElementById('h2h-player2');

    h2hPlayer1.innerHTML = '<option value="">-- Select player --</option>';
    h2hPlayer2.innerHTML = '<option value="">-- Select player --</option>';

    playerNames.forEach(name => {
        const opt1 = document.createElement('option');
        opt1.value = name;
        opt1.textContent = name.replace(/_/g, ' ');
        h2hPlayer1.appendChild(opt1);

        const opt2 = document.createElement('option');
        opt2.value = name;
        opt2.textContent = name.replace(/_/g, ' ');
        h2hPlayer2.appendChild(opt2);
    });
}

// ==========================================
// SUMMARY UPDATE
// ==========================================

/**
 * Update the summary statistics display.
 */
function updateSummary() {
    const summary = currentAnalytics.getSummary();

    document.getElementById('summary-games').textContent = `${summary.totalGames} games`;
    document.getElementById('summary-good').textContent = `Good: ${summary.goodPct}%`;
    document.getElementById('summary-evil').textContent = `Evil: ${summary.evilPct}%`;
}

// ==========================================
// SCRIPTS TAB
// ==========================================

/**
 * Update the scripts tab table.
 */
function updateScriptsTab() {
    const tbody = document.getElementById('scripts-body');
    tbody.innerHTML = '';

    const sortCol = currentSortColumn['scripts-table'] || 'good_pct';
    const sortAsc = currentSortAscending['scripts-table'] || false;

    const entries = currentAnalytics.getScriptStatsArray(sortCol, sortAsc);
    const hideLowCountScripts = document.getElementById('hide-scripts-under-5-games').checked;

    const frag = document.createDocumentFragment();

    // Add script rows
    for (const [script, stats] of entries.filter(([, stats]) => !hideLowCountScripts || stats.games >= 5)) {
        const row = document.createElement('tr');
        row.style.cursor = 'pointer';
        const modLabel = stats.mod_games > 0 ? stats.mod_games : '-';
        row.innerHTML = `
            <td>${escapeHtml(script || '(Unknown)')}</td>
            <td><span class="category-badge ${stats.category.toLowerCase()}">${stats.category}</span></td>
            <td class="good-text">${stats.good_pct.toFixed(1)}%</td>
            <td class="evil-text">${stats.evil_pct.toFixed(1)}%</td>
            <td>${stats.good_wins}</td>
            <td>${stats.evil_wins}</td>
            <td>${stats.games}</td>
            <td class="mod-count">${modLabel}</td>
        `;
        row.addEventListener('click', () => showScriptDetail(script));
        frag.appendChild(row);
    }

    // Add separator
    const sepRow = document.createElement('tr');
    sepRow.className = 'separator-row';
    sepRow.innerHTML = '<td colspan="8"></td>';
    frag.appendChild(sepRow);

    // Add category totals
    for (const [cat, totals] of Object.entries(currentAnalytics.categoryTotals)) {
        if (totals.games === 0) continue;

        const goodPct = (totals.good_wins / totals.games * 100).toFixed(1);
        const evilPct = (totals.evil_wins / totals.games * 100).toFixed(1);

        const row = document.createElement('tr');
        row.className = 'total-row';
        row.style.cursor = 'pointer';
        row.innerHTML = `
            <td><strong>${cat} Total</strong></td>
            <td><span class="category-badge ${cat.toLowerCase()}">${cat}</span></td>
            <td class="good-text"><strong>${goodPct}%</strong></td>
            <td class="evil-text"><strong>${evilPct}%</strong></td>
            <td><strong>${totals.good_wins}</strong></td>
            <td><strong>${totals.evil_wins}</strong></td>
            <td><strong>${totals.games}</strong></td>
            <td></td>
        `;
        row.addEventListener('click', () => {
            const games = currentAnalytics.games.filter(g => {
                const scriptStats = currentAnalytics.scriptStats[g.game_mode];
                return scriptStats && scriptStats.category === cat;
            });
            showGameHistory(`${cat} Total`, `${games.length} games`, games);
        });
        frag.appendChild(row);
    }

    tbody.appendChild(frag);
}

// ==========================================
// CHARACTERS TAB
// ==========================================

/**
 * Update the characters tab table.
 */
function updateCharactersTab() {
    const tbody = document.getElementById('characters-body');
    tbody.innerHTML = '';

    const scriptFilter = document.getElementById('script-filter').value;
    const roleTypeFilter = document.getElementById('role-type-filter').value;

    const characters = currentAnalytics.getCharacterStats(scriptFilter, roleTypeFilter);
    const hideLowCountRoles = document.getElementById('hide-roles-under-5-games').checked;
    const visibleCharacters = characters.filter(char => !hideLowCountRoles || char.games >= 5);

    // Add ELO ratings to each character (computed lazily on first view)
    const charElo = ensureCharacterElo();
    const charactersWithElo = visibleCharacters.map(char => {
        const eloData = charElo[char.character];
        return {
            ...char,
            elo: eloData ? Math.round(eloData.rating) : null
        };
    });

    // Sort by ELO by default if current sort is elo
    const sortCol = currentSortColumn['characters-table'];
    if (sortCol === 'elo') {
        const ascending = currentSortAscending['characters-table'];
        charactersWithElo.sort((a, b) => ascending ? a.elo - b.elo : b.elo - a.elo);
    }

    const frag = document.createDocumentFragment();
    for (const char of charactersWithElo) {
        const row = document.createElement('tr');
        row.dataset.character = char.character;
        row.dataset.roleType = char.role_type;
        row.dataset.elo = char.elo;

        // Color-code ELO: green if above 1500, red if below
        const eloClass = char.elo === null ? '' : char.elo >= 1500 ? 'elo-positive' : 'elo-negative';

        row.innerHTML = `
            <td>${escapeHtml(char.character)}</td>
            <td><span class="role-type-badge ${char.role_type.toLowerCase()}">${char.role_type}</span></td>
            <td class="${eloClass}">${char.elo ?? '—'}</td>
            <td>${char.win_pct.toFixed(1)}%</td>
            <td>${char.wins}</td>
            <td>${char.games}</td>
        `;

        // Add click handler to show character detail
        row.addEventListener('click', () => {
            showCharacterDetail(char.character, char.role_type, char.elo);
        });

        frag.appendChild(row);
    }
    tbody.appendChild(frag);

    if (hideLowCountRoles && charactersWithElo.length === 0) {
        const row = document.createElement('tr');
        row.innerHTML = '<td colspan="6" class="analytics-empty">No roles have 5 or more games in this selection.</td>';
        tbody.appendChild(row);
    }

    if (sortCol && sortCol !== 'elo' && charactersWithElo.length > 0) {
        sortCharactersTable(sortCol, currentSortAscending['characters-table']);
    }
}

// ==========================================
// ROLE MATCHUPS TAB
// ==========================================

function updateRoleMatchupsTab() {
    const tbody = document.getElementById('role-matchups-body');
    if (!tbody) return;
    tbody.innerHTML = '';

    const type = document.getElementById('matchup-type-filter')?.value || 'all';
    const minGames = document.getElementById('hide-matchups-under-3-games')?.checked ? 3 : 1;
    const matchups = computeRoleMatchups(currentAnalytics.games, { type, minGames });

    const sortCol = currentSortColumn['role-matchups-table'];
    if (sortCol) {
        const asc = currentSortAscending['role-matchups-table'];
        matchups.sort((a, b) => {
            let aVal, bVal;
            switch (sortCol) {
                case 'roleA': aVal = a.roleA.toLowerCase(); bVal = b.roleA.toLowerCase(); break;
                case 'roleB': aVal = a.roleB.toLowerCase(); bVal = b.roleB.toLowerCase(); break;
                case 'type': aVal = a.type; bVal = b.type; break;
                case 'good_pct': aVal = a.goodWinPct; bVal = b.goodWinPct; break;
                case 'evil_pct': aVal = a.evilWinPct; bVal = b.evilWinPct; break;
                case 'score': aVal = a.weightedLift; bVal = b.weightedLift; break;
                default: aVal = a.games; bVal = b.games;
            }
            if (asc) return aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
            return aVal > bVal ? -1 : aVal < bVal ? 1 : 0;
        });
    }

    if (matchups.length === 0) {
        const row = document.createElement('tr');
        row.innerHTML = '<td colspan="7" class="analytics-empty">No role matchups meet this filter.</td>';
        tbody.appendChild(row);
        return;
    }

    const gamesById = new Map(currentAnalytics.games.map(g => [g.game_id, g]));
    const ru = getLanguage() === 'ru';
    const fmtSigned = val => `${val >= 0 ? '+' : '−'}${Math.abs(val).toFixed(1)}%`;

    const frag = document.createDocumentFragment();
    for (const m of matchups) {
        const row = document.createElement('tr');
        row.style.cursor = 'pointer';
        const isDuo = m.type === 'evil-duo';
        const badgeLabel = isDuo ? 'Evil Duo' : 'Demon vs Good';
        const badgeClass = isDuo ? 'evil-duo-badge' : 'counter-badge';
        const liftClass = isDuo
            ? (m.weightedLift > 0.05 ? 'evil-text' : m.weightedLift < -0.05 ? 'good-text' : '')
            : (m.weightedLift > 0.05 ? 'good-text' : m.weightedLift < -0.05 ? 'evil-text' : '');
        const sideLabel = isDuo ? (ru ? 'зло' : 'Evil') : (ru ? 'добро' : 'Good');
        const baseLabel = ru ? 'база' : 'base';
        const liftTooltip = ru
            ? `Факт (${sideLabel}): ${m.primaryWinPct.toFixed(1)}% против ${m.expectedPrimaryPct.toFixed(1)}% по сценариям (разница ${fmtSigned(m.rawLift)}, с учётом ${m.games} игр: ${fmtSigned(m.weightedLift)})`
            : `Actual (${sideLabel}): ${m.primaryWinPct.toFixed(1)}% vs ${m.expectedPrimaryPct.toFixed(1)}% script baseline (raw ${fmtSigned(m.rawLift)}, sample-weighted over ${m.games} games: ${fmtSigned(m.weightedLift)})`;

        row.innerHTML = `
            <td>${escapeHtml(m.roleA)}</td>
            <td>${escapeHtml(m.roleB)}</td>
            <td><span class="role-type-badge ${badgeClass}">${badgeLabel}</span></td>
            <td class="good-text">${m.goodWinPct.toFixed(1)}% <span class="matchup-count">(${m.goodWins})</span></td>
            <td class="evil-text">${m.evilWinPct.toFixed(1)}% <span class="matchup-count">(${m.evilWins})</span></td>
            <td class="${liftClass}" title="${escapeHtml(liftTooltip)}" data-i18n-skip>${fmtSigned(m.weightedLift)} <span class="matchup-count">(${baseLabel} ${m.expectedPrimaryPct.toFixed(1)}%)</span></td>
            <td>${m.games}</td>
        `;
        row.addEventListener('click', () => {
            const matchedGames = m.gameIds.map(id => gamesById.get(id)).filter(Boolean);
            const sep = isDuo ? ' + ' : ' vs ';
            showGameHistory(`${m.roleA.replace(/_/g, ' ')}${sep}${m.roleB.replace(/_/g, ' ')}`, `${matchedGames.length} games`, matchedGames);
        });
        frag.appendChild(row);
    }
    tbody.appendChild(frag);
}

// ==========================================
// BIGGEST UPSETS TAB
// ==========================================

function updateUpsetsTab() {
    const tbody = document.getElementById('upsets-body');
    if (!tbody) return;
    tbody.innerHTML = '';

    const upsets = computeBiggestUpsets(currentAnalytics.games, ensureGameOdds(), { limit: 40 });
    const sortCol = currentSortColumn['upsets-table'];
    if (sortCol) {
        const asc = currentSortAscending['upsets-table'];
        upsets.sort((a, b) => {
            let aVal, bVal;
            switch (sortCol) {
                case 'game_id': aVal = a.gameId; bVal = b.gameId; break;
                case 'date': aVal = a.date ? Date.parse(a.date) || 0 : 0; bVal = b.date ? Date.parse(b.date) || 0 : 0; break;
                case 'script': aVal = a.script.toLowerCase(); bVal = b.script.toLowerCase(); break;
                case 'winner': aVal = a.winningTeam; bVal = b.winningTeam; break;
                case 'elo_gap': aVal = a.eloGap; bVal = b.eloGap; break;
                case 'storyteller': aVal = a.storyteller.toLowerCase(); bVal = b.storyteller.toLowerCase(); break;
                default: aVal = a.winnerExpectedPct; bVal = b.winnerExpectedPct;
            }
            if (asc) return aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
            return aVal > bVal ? -1 : aVal < bVal ? 1 : 0;
        });
    }

    if (upsets.length === 0) {
        const row = document.createElement('tr');
        row.innerHTML = '<td colspan="7" class="analytics-empty">No upset games in this selection.</td>';
        tbody.appendChild(row);
        return;
    }

    const dateLocale = getLanguage() === 'ru' ? 'ru-RU' : undefined;
    const frag = document.createDocumentFragment();
    for (const u of upsets) {
        const row = document.createElement('tr');
        row.style.cursor = 'pointer';
        const winnerClass = u.winningTeam === 'Good' ? 'good-text' : 'evil-text';
        const deficitStr = `-${Math.round(u.eloGap)}`;
        row.innerHTML = `
            <td><strong>#${u.gameId}</strong></td>
            <td>${u.date ? new Date(u.date).toLocaleDateString(dateLocale) : '-'}</td>
            <td>${escapeHtml(u.script)}</td>
            <td class="${winnerClass}"><strong>${escapeHtml(u.winningTeam)}</strong></td>
            <td class="upset-odds-cell">${u.winnerExpectedPct.toFixed(1)}%</td>
            <td class="upset-gap-cell">${deficitStr}</td>
            <td>${escapeHtml((u.storyteller || '-').replace(/_/g, ' ').replace(/\+/g, ', '))}</td>
        `;
        row.addEventListener('click', () => showGameDetail(u.game));
        frag.appendChild(row);
    }
    tbody.appendChild(frag);
}

// ==========================================
// DUOS & RIVALRIES TAB
// ==========================================

/**
 * Switch to the Head-to-Head tab, prefill both players, and immediately run analysis.
 */
function openHeadToHead(player1, player2) {
    const p1Select = document.getElementById('h2h-player1');
    const p2Select = document.getElementById('h2h-player2');
    if (!p1Select || !p2Select) return;

    p1Select.value = player1;
    p2Select.value = player2;
    switchTab('head-to-head');
    analyzeH2H();

    const tabEl = document.getElementById('head-to-head-tab');
    if (tabEl) {
        tabEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function updatePairsTab() {
    const duosBody = document.getElementById('best-duos-body');
    const rivalsBody = document.getElementById('fiercest-rivalries-body');
    if (!duosBody || !rivalsBody || !currentAnalytics) return;

    duosBody.innerHTML = '';
    rivalsBody.innerHTML = '';

    const minGames = document.getElementById('hide-pairs-under-5-games')?.checked ? 5 : 2;
    const { bestDuos, fiercestRivals } = computeGlobalPlayerPairs(currentAnalytics.games, {
        minGames,
        limit: 15,
    });
    const ru = getLanguage() === 'ru';
    const h2hBtnLabel = ru ? '1 на 1 →' : 'H2H →';
    const baseLabel = ru ? 'база' : 'base';
    const fmtSigned = val => `${val >= 0 ? '+' : '−'}${Math.abs(val).toFixed(1)}%`;

    if (bestDuos.length === 0) {
        duosBody.innerHTML = '<tr><td colspan="7" class="analytics-empty">No player pairs meet this filter.</td></tr>';
    } else {
        const duosFrag = document.createDocumentFragment();
        bestDuos.forEach((d, idx) => {
            const row = document.createElement('tr');
            row.style.cursor = 'pointer';
            const nameA = d.playerA.replace(/_/g, ' ');
            const nameB = d.playerB.replace(/_/g, ' ');
            const recordStr = ru ? `${d.wins}В–${d.losses}П` : `${d.wins}W–${d.losses}L`;
            const liftClass = d.weightedLift > 0.05 ? 'good-text' : d.weightedLift < -0.05 ? 'evil-text' : '';
            row.title = ru
                ? `Факт: ${d.winPct.toFixed(1)}% против ожидаемых ${d.expectedWinPct.toFixed(1)}% (разница ${fmtSigned(d.rawLift)}, с учётом ${d.games} игр: ${fmtSigned(d.weightedLift)}) · За добро: ${d.bothGoodGames}, за зло: ${d.bothEvilGames}`
                : `Actual: ${d.winPct.toFixed(1)}% vs ${d.expectedWinPct.toFixed(1)}% expected from individual win rates (raw ${fmtSigned(d.rawLift)}, weighted over ${d.games} games: ${fmtSigned(d.weightedLift)}) · Both Good: ${d.bothGoodGames}, Both Evil: ${d.bothEvilGames}`;
            row.innerHTML = `
                <td>${idx + 1}</td>
                <td><strong>${escapeHtml(nameA)}</strong> &amp; <strong>${escapeHtml(nameB)}</strong></td>
                <td data-i18n-skip>${recordStr}</td>
                <td class="good-text"><strong>${d.winPct.toFixed(1)}%</strong></td>
                <td class="${liftClass}" data-i18n-skip><strong>${fmtSigned(d.weightedLift)}</strong> <span class="matchup-count">(${baseLabel} ${d.expectedWinPct.toFixed(1)}%)</span></td>
                <td>${d.games}</td>
                <td><button type="button" class="h2h-jump-link" data-i18n-skip>${h2hBtnLabel}</button></td>
            `;
            row.addEventListener('click', () => openHeadToHead(d.playerA, d.playerB));
            duosFrag.appendChild(row);
        });
        duosBody.appendChild(duosFrag);
    }

    if (fiercestRivals.length === 0) {
        rivalsBody.innerHTML = '<tr><td colspan="7" class="analytics-empty">No player pairs meet this filter.</td></tr>';
    } else {
        const rivalsFrag = document.createDocumentFragment();
        fiercestRivals.forEach((r, idx) => {
            const row = document.createElement('tr');
            row.style.cursor = 'pointer';
            const leaderName = r.leader.replace(/_/g, ' ');
            const oppName = r.opponent.replace(/_/g, ' ');
            const recordStr = ru ? `${r.leaderWins}В–${r.opponentWins}П` : `${r.leaderWins}W–${r.opponentWins}L`;
            row.title = ru
                ? `${leaderName} против ${oppName}: ${r.leaderWinPct.toFixed(1)}% против ожидаемых ${r.expectedWinPct.toFixed(1)}% (разница ${fmtSigned(r.rawLift)}, с учётом ${r.games} игр: ${fmtSigned(r.weightedLift)})`
                : `${leaderName} vs ${oppName}: ${r.leaderWinPct.toFixed(1)}% vs ${r.expectedWinPct.toFixed(1)}% expected from individual win rates (raw ${fmtSigned(r.rawLift)}, weighted over ${r.games} games: ${fmtSigned(r.weightedLift)})`;
            row.innerHTML = `
                <td>${idx + 1}</td>
                <td><strong>${escapeHtml(leaderName)}</strong> <span class="matchup-count">vs</span> ${escapeHtml(oppName)}</td>
                <td data-i18n-skip>${recordStr}</td>
                <td class="evil-text"><strong>${r.leaderWinPct.toFixed(1)}%</strong></td>
                <td class="evil-text" data-i18n-skip><strong>${fmtSigned(r.weightedLift)}</strong> <span class="matchup-count">(${baseLabel} ${r.expectedWinPct.toFixed(1)}%)</span></td>
                <td>${r.games}</td>
                <td><button type="button" class="h2h-jump-link" data-i18n-skip>${h2hBtnLabel}</button></td>
            `;
            row.addEventListener('click', () => openHeadToHead(r.leader, r.opponent));
            rivalsFrag.appendChild(row);
        });
        rivalsBody.appendChild(rivalsFrag);
    }
}

// ==========================================
// META TRENDS TAB
// ==========================================

function formatMonthLabel(monthKey, ru) {
    const [year, month] = monthKey.split('-').map(Number);
    if (!year || !month) return monthKey;
    const d = new Date(Date.UTC(year, month - 1, 1));
    return d.toLocaleDateString(ru ? 'ru-RU' : 'en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function updateMetaTrendsTab() {
    if (!currentAnalytics) return;
    const windowSize = Number(document.getElementById('trends-window-select')?.value || 10);
    const trends = computeMetaTrends(currentAnalytics.games, { rollingWindow: windowSize });
    const ru = getLanguage() === 'ru';

    // Update KPI summary cards
    const recentGoodEl = document.getElementById('trends-recent-good');
    const recentLabelEl = document.getElementById('trends-recent-label');
    const recentDetailEl = document.getElementById('trends-recent-detail');
    if (recentLabelEl) {
        recentLabelEl.textContent = ru
            ? `Добро (последние ${trends.windowSize} игр)`
            : `Last ${trends.windowSize} Games (Good %)`;
    }
    if (recentGoodEl && recentDetailEl) {
        if (trends.latestRolling) {
            recentGoodEl.textContent = `${trends.latestRolling.goodWinPct.toFixed(1)}%`;
            recentDetailEl.textContent = ru
                ? `Добро ${trends.latestRolling.goodWins} · Зло ${trends.latestRolling.evilWins}`
                : `Good ${trends.latestRolling.goodWins} · Evil ${trends.latestRolling.evilWins}`;
        } else {
            recentGoodEl.textContent = '-';
            recentDetailEl.textContent = '-';
        }
    }

    const avgPlayersEl = document.getElementById('trends-avg-players');
    const totalGamesEl = document.getElementById('trends-total-games');
    if (avgPlayersEl) avgPlayersEl.textContent = trends.avgPlayers > 0 ? trends.avgPlayers.toFixed(1) : '-';
    if (totalGamesEl) {
        totalGamesEl.textContent = ru
            ? `Всего игр: ${trends.totalGames}`
            : `Across ${trends.totalGames} games`;
    }

    const busiestEl = document.getElementById('trends-busiest-month');
    const busiestCountEl = document.getElementById('trends-busiest-count');
    if (busiestEl && busiestCountEl) {
        if (trends.busiestMonth) {
            busiestEl.textContent = formatMonthLabel(trends.busiestMonth.monthKey, ru);
            busiestCountEl.textContent = ru
                ? `Игр: ${trends.busiestMonth.games}`
                : `${trends.busiestMonth.games} games`;
        } else {
            busiestEl.textContent = '-';
            busiestCountEl.textContent = '-';
        }
    }

    const uniqueScriptsEl = document.getElementById('trends-unique-scripts');
    const monthsCountEl = document.getElementById('trends-months-count');
    if (uniqueScriptsEl) uniqueScriptsEl.textContent = String(trends.uniqueScriptsCount);
    if (monthsCountEl) {
        monthsCountEl.textContent = ru
            ? `Месяцев с играми: ${trends.monthly.length}`
            : `${trends.monthly.length} active months`;
    }

    const rollingTitleEl = document.getElementById('trends-rolling-title');
    if (rollingTitleEl) {
        rollingTitleEl.textContent = ru
            ? `Скользящий винрейт добра (окно ${trends.windowSize} игр)`
            : `Rolling Good Win % (${trends.windowSize}-Game Window)`;
    }

    // Monthly Breakdown Table
    const tbody = document.getElementById('trends-monthly-body');
    if (tbody) {
        tbody.innerHTML = '';
        if (!trends.monthly.length) {
            tbody.innerHTML = '<tr><td colspan="6" class="analytics-empty">No dated games in this selection.</td></tr>';
        } else {
            const gamesById = new Map(currentAnalytics.games.map(g => [g.game_id, g]));
            const frag = document.createDocumentFragment();
            for (const m of [...trends.monthly].reverse()) {
                const row = document.createElement('tr');
                row.style.cursor = 'pointer';
                const monthLabel = formatMonthLabel(m.monthKey, ru);
                const topLabel = m.topScript
                    ? `${escapeHtml(m.topScript)} <span class="matchup-count">(${m.topScriptGames})</span>`
                    : '-';
                row.innerHTML = `
                    <td><strong>${escapeHtml(monthLabel)}</strong></td>
                    <td>${m.games}</td>
                    <td class="good-text">${m.goodWinPct.toFixed(1)}% <span class="matchup-count">(${m.goodWins})</span></td>
                    <td class="evil-text">${m.evilWinPct.toFixed(1)}% <span class="matchup-count">(${m.evilWins})</span></td>
                    <td>${m.avgPlayers > 0 ? m.avgPlayers.toFixed(1) : '-'}</td>
                    <td>${topLabel}</td>
                `;
                row.addEventListener('click', () => {
                    const matched = m.gameIds.map(id => gamesById.get(id)).filter(Boolean);
                    showGameHistory(monthLabel, `${matched.length} games`, matched);
                });
                frag.appendChild(row);
            }
            tbody.appendChild(frag);
        }
    }

    // Render Charts lazily via ensureChartJs()
    renderMetaTrendsCharts(trends, ru);
}

async function renderMetaTrendsCharts(trends, ru) {
    const rollingCanvas = document.getElementById('trends-rolling-chart');
    const monthlyCanvas = document.getElementById('trends-monthly-chart');
    if (!rollingCanvas || !monthlyCanvas) return;

    if (trendsRollingChart) {
        trendsRollingChart.destroy();
        trendsRollingChart = null;
    }
    if (trendsMonthlyChart) {
        trendsMonthlyChart.destroy();
        trendsMonthlyChart = null;
    }

    let ChartCtor;
    try {
        ChartCtor = await ensureChartJs();
    } catch (error) {
        console.warn('Could not load Chart.js:', error);
        return;
    }

    if (activeTab !== 'meta-trends') return;

    const rollingLabels = trends.rollingSeries.map(pt => `#${pt.gameId}`);
    const rollingGoodData = trends.rollingSeries.map(pt => Number(pt.goodWinPct.toFixed(1)));

    trendsRollingChart = new ChartCtor(rollingCanvas, {
        type: 'line',
        data: {
            labels: rollingLabels,
            datasets: [
                {
                    label: 'Good Win %',
                    data: rollingGoodData,
                    borderColor: '#4ade80',
                    backgroundColor: 'rgba(74, 222, 128, 0.12)',
                    fill: true,
                    tension: 0.22,
                    pointRadius: rollingLabels.length > 50 ? 1.5 : 3,
                    borderWidth: 2,
                },
                {
                    label: '50% Balance Line',
                    data: rollingLabels.map(() => 50),
                    borderColor: 'rgba(167, 139, 250, 0.65)',
                    borderDash: [5, 5],
                    borderWidth: 1.5,
                    pointRadius: 0,
                    fill: false,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            scales: {
                y: {
                    min: 0,
                    max: 100,
                    ticks: { color: '#a0a0a0', callback: v => `${v}%` },
                    grid: { color: 'rgba(255, 255, 255, 0.06)' },
                },
                x: {
                    ticks: { color: '#a0a0a0', maxTicksLimit: 12 },
                    grid: { color: 'rgba(255, 255, 255, 0.04)' },
                },
            },
            plugins: {
                legend: { labels: { color: '#eaeaea' } },
                tooltip: {
                    backgroundColor: '#1a1a2e',
                    titleColor: '#eaeaea',
                    bodyColor: '#cbd5e1',
                    borderColor: '#2d3748',
                    borderWidth: 1,
                    callbacks: {
                        afterBody(items) {
                            const idx = items?.[0]?.dataIndex;
                            const pt = trends.rollingSeries[idx];
                            if (!pt) return '';
                            return ru
                                ? `Сценарий: ${pt.script} · Окно: Д ${pt.goodWins} / З ${pt.evilWins}`
                                : `Script: ${pt.script} · Window: G ${pt.goodWins} / E ${pt.evilWins}`;
                        },
                    },
                },
            },
        },
    });
    localizeChart(trendsRollingChart);

    const monthLabels = trends.monthly.map(m => formatMonthLabel(m.monthKey, ru));
    trendsMonthlyChart = new ChartCtor(monthlyCanvas, {
        type: 'bar',
        data: {
            labels: monthLabels,
            datasets: [
                {
                    type: 'bar',
                    label: 'Good Wins',
                    data: trends.monthly.map(m => m.goodWins),
                    backgroundColor: 'rgba(74, 222, 128, 0.72)',
                    stack: 'games',
                    yAxisID: 'y',
                },
                {
                    type: 'bar',
                    label: 'Evil Wins',
                    data: trends.monthly.map(m => m.evilWins),
                    backgroundColor: 'rgba(248, 113, 113, 0.72)',
                    stack: 'games',
                    yAxisID: 'y',
                },
                {
                    type: 'line',
                    label: 'Avg Players',
                    data: trends.monthly.map(m => Number(m.avgPlayers.toFixed(1))),
                    borderColor: '#60a5fa',
                    backgroundColor: '#60a5fa',
                    yAxisID: 'y1',
                    tension: 0.2,
                    pointRadius: 3,
                    borderWidth: 2,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            scales: {
                x: {
                    stacked: true,
                    ticks: { color: '#a0a0a0' },
                    grid: { color: 'rgba(255, 255, 255, 0.04)' },
                },
                y: {
                    stacked: true,
                    beginAtZero: true,
                    position: 'left',
                    title: { display: true, text: 'Games', color: '#a0a0a0' },
                    ticks: { color: '#a0a0a0', precision: 0 },
                    grid: { color: 'rgba(255, 255, 255, 0.06)' },
                },
                y1: {
                    beginAtZero: false,
                    position: 'right',
                    title: { display: true, text: 'Avg Players', color: '#60a5fa' },
                    ticks: { color: '#60a5fa' },
                    grid: { drawOnChartArea: false },
                },
            },
            plugins: {
                legend: { labels: { color: '#eaeaea' } },
                tooltip: {
                    backgroundColor: '#1a1a2e',
                    titleColor: '#eaeaea',
                    bodyColor: '#cbd5e1',
                    borderColor: '#2d3748',
                    borderWidth: 1,
                },
            },
        },
    });
    localizeChart(trendsMonthlyChart);
}

// ==========================================
// HEAD-TO-HEAD TAB
// ==========================================

/**
 * Analyze head-to-head matchup between two players.
 */
function analyzeH2H() {
    const player1 = document.getElementById('h2h-player1').value;
    const player2 = document.getElementById('h2h-player2').value;

    const resultsDiv = document.getElementById('h2h-results');
    const noResultsDiv = document.getElementById('h2h-no-results');

    if (!player1 || !player2) {
        alert(tr('Please select both players.'));
        return;
    }

    if (player1 === player2) {
        alert(tr('Please select two different players.'));
        return;
    }

    // Use filtered games from current analytics
    const results = analyzeHeadToHead(currentAnalytics.games, player1, player2);

    // Update display
    document.getElementById('h2h-player1-name').textContent = player1.replace(/_/g, ' ');
    document.getElementById('h2h-player2-name').textContent = player2.replace(/_/g, ' ');
    document.getElementById('h2h-total-games').textContent = results.total_together;
    document.getElementById('h2h-mixed-games').textContent = results.unclassified_games
        ? `${results.unclassified_games} game(s) involve mixed or unknown teams and are omitted from team comparisons.` : '';

    // Same team stats
    document.getElementById('same-team-games').textContent = results.same_team.games;
    document.getElementById('same-team-wins').textContent = results.same_team.wins;
    document.getElementById('same-team-pct').textContent = results.same_team.win_pct;

    document.getElementById('both-good-games').textContent = results.same_team.both_good.games;
    document.getElementById('both-good-wins').textContent = results.same_team.both_good.wins;
    document.getElementById('both-good-pct').textContent = results.same_team.both_good.win_pct;

    document.getElementById('both-evil-games').textContent = results.same_team.both_evil.games;
    document.getElementById('both-evil-wins').textContent = results.same_team.both_evil.wins;
    document.getElementById('both-evil-pct').textContent = results.same_team.both_evil.win_pct;

    // Opposite teams stats
    document.getElementById('opp-total-games').textContent = results.opposite_teams.games;

    document.getElementById('opp-p1-name').textContent = player1.replace(/_/g, ' ');
    document.getElementById('p1-opp-wins').textContent = results.opposite_teams[player1].wins;
    document.getElementById('p1-opp-pct').textContent = results.opposite_teams[player1].win_pct;
    document.getElementById('p1-good-games').textContent = results.opposite_teams[player1].when_good.games;
    document.getElementById('p1-good-wins').textContent = results.opposite_teams[player1].when_good.wins;
    document.getElementById('p1-good-pct').textContent = results.opposite_teams[player1].when_good.win_pct;
    document.getElementById('p1-evil-games').textContent = results.opposite_teams[player1].when_evil.games;
    document.getElementById('p1-evil-wins').textContent = results.opposite_teams[player1].when_evil.wins;
    document.getElementById('p1-evil-pct').textContent = results.opposite_teams[player1].when_evil.win_pct;

    document.getElementById('opp-p2-name').textContent = player2.replace(/_/g, ' ');
    document.getElementById('p2-opp-wins').textContent = results.opposite_teams[player2].wins;
    document.getElementById('p2-opp-pct').textContent = results.opposite_teams[player2].win_pct;
    document.getElementById('p2-good-games').textContent = results.opposite_teams[player2].when_good.games;
    document.getElementById('p2-good-wins').textContent = results.opposite_teams[player2].when_good.wins;
    document.getElementById('p2-good-pct').textContent = results.opposite_teams[player2].when_good.win_pct;
    document.getElementById('p2-evil-games').textContent = results.opposite_teams[player2].when_evil.games;
    document.getElementById('p2-evil-wins').textContent = results.opposite_teams[player2].when_evil.wins;
    document.getElementById('p2-evil-pct').textContent = results.opposite_teams[player2].when_evil.win_pct;

    // Game IDs

    // Make H2H stat cards clickable
    const bothIn = g => g.players && g.players.some(p => p.name === player1) && g.players.some(p => p.name === player2);
    const getTeam = (g, name) => {
        const teams = new Set(g.players.filter(p => p.name === name).flatMap(p => {
            const seats = (p.role_assignments || []).filter(a => a && (a.team === 'Good' || a.team === 'Evil'));
            return seats.length ? seats.map(a => a.team) : (p.team === 'Good' || p.team === 'Evil' ? [p.team] : []);
        }));
        return teams.size === 1 ? [...teams][0] : null;
    };
    const p1Name = player1.replace(/_/g, ' ');
    const p2Name = player2.replace(/_/g, ' ');

    function makeClickable(el, label, filterFn) {
        if (!el) return;
        el.style.cursor = 'pointer';
        el.onclick = () => {
            const games = currentAnalytics.games.filter(g => bothIn(g) && filterFn(g));
            showGameHistory(label, `${games.length} games`, games);
        };
    }

    // Same team cards
    makeClickable(
        document.querySelector('#h2h-same-team-content .h2h-stats-row .h2h-stat-card:first-child'),
        `${p1Name} & ${p2Name} — Same Team`,
        g => getTeam(g, player1) !== null && getTeam(g, player1) === getTeam(g, player2)
    );
    makeClickable(
        document.querySelector('#h2h-same-team-content .h2h-stat-card.good'),
        `${p1Name} & ${p2Name} — Both Good`,
        g => getTeam(g, player1) === 'Good' && getTeam(g, player2) === 'Good'
    );
    makeClickable(
        document.querySelector('#h2h-same-team-content .h2h-stat-card.evil'),
        `${p1Name} & ${p2Name} — Both Evil`,
        g => getTeam(g, player1) === 'Evil' && getTeam(g, player2) === 'Evil'
    );

    // Opposite teams — all cards
    const oppPlayers = document.querySelectorAll('.h2h-opp-player');
    const oppFilter = g => getTeam(g, player1) !== null && getTeam(g, player2) !== null && getTeam(g, player1) !== getTeam(g, player2);

    // P1 and P2 overall cards
    if (oppPlayers[0]) {
        makeClickable(oppPlayers[0].querySelector('.h2h-stat-card:not(.good):not(.evil)'),
            `${p1Name} vs ${p2Name} — Opposite Teams`, oppFilter);
    }
    if (oppPlayers[1]) {
        makeClickable(oppPlayers[1].querySelector('.h2h-stat-card:not(.good):not(.evil)'),
            `${p1Name} vs ${p2Name} — Opposite Teams`, oppFilter);
    }

    // P1 As Good / P2 As Evil (same row = same games: P1 is Good, P2 is Evil)
    const p1GoodFilter = g => getTeam(g, player1) === 'Good' && getTeam(g, player2) === 'Evil';
    const p1EvilFilter = g => getTeam(g, player1) === 'Evil' && getTeam(g, player2) === 'Good';

    if (oppPlayers[0]) {
        makeClickable(oppPlayers[0].querySelector('.h2h-stat-card.good'),
            `${p1Name} (Good) vs ${p2Name} (Evil)`, p1GoodFilter);
        makeClickable(oppPlayers[0].querySelector('.h2h-stat-card.evil'),
            `${p1Name} (Evil) vs ${p2Name} (Good)`, p1EvilFilter);
    }
    if (oppPlayers[1]) {
        // P2's cards are inverted: Evil first (aligns with P1 Good), Good second (aligns with P1 Evil)
        makeClickable(oppPlayers[1].querySelector('.h2h-stat-card.evil'),
            `${p1Name} (Good) vs ${p2Name} (Evil)`, p1GoodFilter);
        makeClickable(oppPlayers[1].querySelector('.h2h-stat-card.good'),
            `${p1Name} (Evil) vs ${p2Name} (Good)`, p1EvilFilter);
    }

    // Show results
    resultsDiv.style.display = 'block';
    noResultsDiv.style.display = 'none';
}

// ==========================================
// SCRIPT DETAIL MODAL
// ==========================================

/**
 * Show a game history modal for any filtered set of games.
 * Reusable across Scripts, Players, Characters, and Modifiers.
 * @param {string} title - Modal title (e.g., "Trouble Brewing", "Sarah — Imp")
 * @param {string} badge - Badge text (e.g., "Normal", "Townsfolk", "13 games")
 * @param {Array} games - Filtered game objects to display
 */
function showGameHistory(title, badge, games) {
    const modal = document.getElementById('script-detail-modal');
    if (!modal) return;

    document.getElementById('script-detail-name').textContent = title;
    document.getElementById('script-detail-category').textContent = badge;

    const gamesBody = document.getElementById('script-detail-games-body');
    gamesBody.innerHTML = '';

    if (games.length === 0) {
        const row = document.createElement('tr');
        row.innerHTML = '<td colspan="5" style="text-align:center; opacity:0.5;">No games found</td>';
        gamesBody.appendChild(row);
    } else {
        const frag = document.createDocumentFragment();
        for (const g of [...games].sort((a, b) => b.game_id - a.game_id)) {
            const row = document.createElement('tr');
            row.style.cursor = 'pointer';
            const modTags = [];
            if (g.modifiers) {
                for (const f of (g.modifiers.fabled || [])) modTags.push(f.replace(/_/g, ' '));
                for (const l of (g.modifiers.lorics || [])) modTags.push(l.replace(/_/g, ' '));
            }
            row.innerHTML = `
                <td>#${g.game_id}</td>
                <td>${g.date ? new Date(g.date).toLocaleDateString() : '-'}</td>
                <td class="${g.winning_team === 'Good' ? 'good-text' : 'evil-text'}">${escapeHtml(g.winning_team)}</td>
                <td>${escapeHtml((g.story_teller || '-').replace(/_/g, ' ').replace(/\+/g, ', '))}</td>
                <td>${escapeHtml(modTags.length > 0 ? modTags.join(', ') : '-')}</td>
            `;
            row.addEventListener('click', () => showGameDetail(g));
            frag.appendChild(row);
        }
        gamesBody.appendChild(frag);
    }

    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

/**
 * Show script game history (convenience wrapper).
 */
function showScriptDetail(scriptName) {
    const stats = currentAnalytics.scriptStats[scriptName];
    const games = currentAnalytics.games.filter(g => g.game_mode === scriptName);
    showGameHistory(scriptName, stats ? stats.category : 'Unknown', games);
}

/**
 * Show the game detail modal with full player/role breakdown.
 */
function showGameDetail(game) {
    const modal = document.getElementById('game-detail-modal');
    if (!modal || !game) return;

    document.getElementById('game-detail-title').textContent = `Game #${game.game_id}`;
    document.getElementById('game-detail-script').textContent = game.game_mode || 'Unknown';
    document.getElementById('game-detail-date').textContent = game.date ? new Date(game.date).toLocaleDateString() : '-';

    // Render storyteller(s) as clickable spans
    const stEl = document.getElementById('game-detail-st');
    stEl.innerHTML = '';
    const stVal = game.story_teller || '';
    if (!stVal) {
        stEl.textContent = '-';
    } else {
        const names = stVal.split('+').map(p => p.trim()).filter(p => p);
        names.forEach((name, i) => {
            const span = document.createElement('span');
            span.textContent = name.replace(/_/g, ' ');
            span.className = 'clickable-st';
            span.style.cursor = 'pointer';
            span.style.textDecoration = 'underline';
            span.addEventListener('click', () => {
                closeGameDetail();
                showStorytellerDetail(name);
            });
            stEl.appendChild(span);
            if (i < names.length - 1) {
                stEl.appendChild(document.createTextNode(', '));
            }
        });
    }

    const winnerEl = document.getElementById('game-detail-winner');
    winnerEl.textContent = game.winning_team;
    winnerEl.className = 'stat-value ' + (game.winning_team === 'Good' ? 'good-text' : 'evil-text');

    const oddsEl = document.getElementById('game-detail-odds');
    if (oddsEl) {
        const odds = ensureGameOdds().get(game.game_id);
        if (odds && odds.hasOdds) {
            const ru = getLanguage() === 'ru';
            const gPct = Math.round(odds.goodExpectedPct);
            const ePct = 100 - gPct;
            oddsEl.textContent = ru ? `Д ${gPct}% / З ${ePct}%` : `G ${gPct}% / E ${ePct}%`;
            oddsEl.className = 'stat-value' + (odds.isNotableUpset ? ' upset-odds-cell' : '');
        } else {
            oddsEl.textContent = '-';
            oddsEl.className = 'stat-value';
        }
    }

    // Modifiers
    const modSection = document.getElementById('game-detail-modifiers');
    const modList = document.getElementById('game-detail-mod-list');
    const fabled = game.modifiers ? (game.modifiers.fabled || []) : [];
    const lorics = game.modifiers ? (game.modifiers.lorics || []) : [];

    if (fabled.length === 0 && lorics.length === 0) {
        modSection.style.display = 'none';
    } else {
        modSection.style.display = 'block';
        const tags = [];
        for (const f of fabled) tags.push(`<span class="char-player-chip"><small class="mod-type-label">Fabled:</small> ${escapeHtml(f.replace(/_/g, ' '))}</span>`);
        for (const l of lorics) tags.push(`<span class="char-player-chip"><small class="mod-type-label">Loric:</small> ${escapeHtml(l.replace(/_/g, ' '))}</span>`);
        modList.innerHTML = tags.join('');
    }

    // Render players into a tbody
    function renderPlayers(tbody, players, alignment) {
        tbody.innerHTML = '';
        for (const p of players) {
            const row = document.createElement('tr');
            const teamAssignments = Array.isArray(p.role_assignments)
                ? p.role_assignments.filter(item => item.team === alignment)
                : [];
            const roles = teamAssignments.length
                ? teamAssignments.map(item => item.role).join(' + ')
                : (p.roles_in_play && p.roles_in_play.length > 1
                    ? p.roles_in_play.join(' + ')
                    : ((p.roles && p.roles.length > 0) ? p.roles.join(' → ') : (p.role || '-')));
            let nameHtml = escapeHtml((p.name || '-').replace(/_/g, ' '));

            // Flag team change
            if (p.initial_team && p.initial_team !== p.team) {
                nameHtml += ` <span class="team-change-badge">${escapeHtml(p.initial_team)} → ${escapeHtml(p.team)}</span>`;
            }

            // Show role progression if multiple roles
            let rolesHtml = escapeHtml(roles.replace(/_/g, ' '));
            if (!teamAssignments.length && p.roles && p.roles.length > 1) {
                rolesHtml = p.roles.map(r => escapeHtml(r.replace(/_/g, ' '))).join(' <span class="role-arrow">→</span> ');
            }

            row.innerHTML = `<td>${nameHtml}</td><td>${rolesHtml}</td>`;
            tbody.appendChild(row);
        }
    }

    renderPlayers(document.getElementById('game-detail-good-body'), (game.players || []).filter(p =>
        p.team === 'Good' || (p.role_assignments || []).some(item => item.team === 'Good')), 'Good');
    renderPlayers(document.getElementById('game-detail-evil-body'), (game.players || []).filter(p =>
        p.team === 'Evil' || (p.role_assignments || []).some(item => item.team === 'Evil')), 'Evil');

    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

/**
 * Close the game detail modal.
 */
function closeGameDetail() {
    const modal = document.getElementById('game-detail-modal');
    if (modal) {
        modal.classList.remove('active');
        document.body.style.overflow = '';
    }
}

/**
 * Close the script detail modal.
 */
function closeScriptDetail() {
    const modal = document.getElementById('script-detail-modal');
    if (modal) {
        modal.classList.remove('active');
        document.body.style.overflow = '';
    }
}

// ==========================================
// MODIFIERS TAB
// ==========================================

/**
 * Update the modifiers tab.
 */
function updateModifiersTab() {
    const storyteller = document.getElementById('storyteller-filter').value;
    const summary = currentAnalytics.getModifierSummary(getAnalyticsGames(), storyteller);
    const noData = document.getElementById('modifiers-no-data');
    const content = document.getElementById('modifiers-content');

    if (summary.totalMod === 0) {
        noData.style.display = 'block';
        content.style.display = 'none';
        return;
    }

    noData.style.display = 'none';
    content.style.display = 'block';

    // Summary cards
    document.getElementById('mod-total-games').textContent = summary.totalMod;
    document.getElementById('mod-fabled-games').textContent = summary.fabledCount;
    document.getElementById('mod-lorics-games').textContent = summary.loricsCount;

    // Fabled table
    renderModifierTable('fabled-body', currentAnalytics.modifierStats.fabled, 'fabled');

    // Lorics table
    renderModifierTable('lorics-body', currentAnalytics.modifierStats.lorics, 'lorics');
}

/**
 * Render a modifier stats table.
 */
function renderModifierTable(tbodyId, stats, modType) {
    const tbody = document.getElementById(tbodyId);
    tbody.innerHTML = '';

    const entries = Object.entries(stats).sort((a, b) => b[1].games - a[1].games);

    if (entries.length === 0) {
        const row = document.createElement('tr');
        row.innerHTML = '<td colspan="6" style="text-align:center; opacity:0.5;">No data yet</td>';
        tbody.appendChild(row);
        return;
    }

    for (const [name, data] of entries) {
        const goodPct = data.games > 0 ? (data.good_wins / data.games * 100).toFixed(1) : '0.0';
        const evilPct = data.games > 0 ? (data.evil_wins / data.games * 100).toFixed(1) : '0.0';

        const row = document.createElement('tr');
        row.style.cursor = 'pointer';
        row.innerHTML = `
            <td>${escapeHtml(name.replace(/_/g, ' '))}</td>
            <td class="good-text">${goodPct}%</td>
            <td class="evil-text">${evilPct}%</td>
            <td>${data.good_wins}</td>
            <td>${data.evil_wins}</td>
            <td>${data.games}</td>
        `;
        row.addEventListener('click', () => {
            const games = currentAnalytics.modifierGames.filter(g => {
                if (!g.modifiers) return false;
                const list = modType === 'fabled' ? (g.modifiers.fabled || []) : (g.modifiers.lorics || []);
                return list.includes(name);
            });
            const typeLabel = modType === 'fabled' ? 'Fabled' : 'Loric';
            showGameHistory(name.replace(/_/g, ' '), typeLabel, games);
        });
        tbody.appendChild(row);
    }
    const table = tbody.closest('table');
    if (currentSortColumn[table.id]) {
        sortGenericTable(table, currentSortColumn[table.id], currentSortAscending[table.id]);
    }
}

// ==========================================
// GAME SIZE TAB
// ==========================================

/**
 * Update the game size tab.
 */
function updateGameSizeTab() {
    const playerFilter = document.getElementById('game-size-player-filter').value;
    const tbody = document.getElementById('game-size-body');
    tbody.innerHTML = '';

    // Count games by player count
    const bySize = {};
    for (const g of currentAnalytics.games) {
        if (!g.players) continue;

        // Apply player filter
        if (playerFilter !== 'All' && !g.players.some(p => p.name === playerFilter)) continue;

        const size = gameSeatCount(g);
        if (!bySize[size]) bySize[size] = { games: 0, good_wins: 0, evil_wins: 0 };
        bySize[size].games++;
        if (g.winning_team === 'Good') bySize[size].good_wins++;
        else bySize[size].evil_wins++;
    }

    // Sort by player count
    const sizes = Object.keys(bySize).map(Number).sort((a, b) => a - b);

    if (sizes.length === 0) {
        const row = document.createElement('tr');
        row.innerHTML = '<td colspan="7" style="text-align:center; opacity:0.5;">No games found</td>';
        tbody.appendChild(row);
        return;
    }

    for (const size of sizes) {
        const data = bySize[size];
        const goodPct = data.games > 0 ? (data.good_wins / data.games * 100).toFixed(1) : '0.0';
        const evilPct = data.games > 0 ? (data.evil_wins / data.games * 100).toFixed(1) : '0.0';
        const expectedGood = expectedGoodWinPct(size);
        const expectedEvil = expectedGood != null ? (100 - expectedGood) : null;
        const evilTeam = evilTeamLabel(size);

        const row = document.createElement('tr');
        row.style.cursor = 'pointer';

        // Highlight deviation from expected
        let goodClass = 'good-text';
        let evilClass = 'evil-text';

        row.innerHTML = `
            <td><strong>${size}</strong></td>
            <td>${evilTeam}</td>
            <td>${data.games}</td>
            <td class="${goodClass}">${goodPct}%</td>
            <td class="${evilClass}">${evilPct}%</td>
            <td style="opacity:0.6">${expectedGood != null ? expectedGood + '%' : '-'}</td>
            <td style="opacity:0.6">${expectedEvil != null ? expectedEvil + '%' : '-'}</td>
        `;

        row.addEventListener('click', () => {
            const games = currentAnalytics.games.filter(g => {
                if (!g.players || gameSeatCount(g) !== size) return false;
                if (playerFilter !== 'All' && !g.players.some(p => p.name === playerFilter)) return false;
                return true;
            });
            const label = playerFilter !== 'All'
                ? `${playerFilter.replace(/_/g, ' ')} — ${size}-player games`
                : `${size}-player games`;
            showGameHistory(label, `${games.length} games`, games);
        });

        tbody.appendChild(row);
    }
}

/**
 * Populate the game size player filter dropdown.
 */
function populateGameSizePlayerFilter() {
    const select = document.getElementById('game-size-player-filter');
    if (!select) return;

    const playerNames = currentAnalytics.getPlayerNames();
    // Keep "All Players" option, clear the rest
    select.innerHTML = '<option value="All">All Players</option>';
    playerNames.forEach(name => {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name.replace(/_/g, ' ');
        select.appendChild(option);
    });
}

// ==========================================
// STORYTELLERS TAB
// ==========================================

let stWinRateChart = null;

/**
 * Update the Storytellers tab.
 */
function updateStorytellersTab() {
    const tbody = document.getElementById('storytellers-body');
    if (!tbody) return;
    tbody.innerHTML = '';

    const rawStats = currentAnalytics.getStorytellerStats();
    const breakdowns = ensureStorytellerBreakdowns();
    const stats = rawStats.map(s => {
        const breakdown = breakdowns[s.name] || { avgPlayers: 0, topScript: null, topScriptGames: 0 };
        return {
            ...s,
            avg_players: breakdown.avgPlayers,
            top_script: breakdown.topScript || '-',
            top_script_games: breakdown.topScriptGames || 0,
        };
    });

    if (stats.length === 0) {
        const row = document.createElement('tr');
        row.innerHTML = '<td colspan="7" style="text-align:center; opacity:0.5;">No storytellers found</td>';
        tbody.appendChild(row);
        return;
    }

    // Apply sort
    const sortCol = currentSortColumn['storytellers-table'] || 'games';
    const sortAsc = currentSortAscending['storytellers-table'] || false;

    stats.sort((a, b) => {
        let aVal = a[sortCol], bVal = b[sortCol];
        if (sortCol === 'name' || sortCol === 'top_script') {
            aVal = String(aVal || '').toLowerCase();
            bVal = String(bVal || '').toLowerCase();
        }
        if (sortAsc) return aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
        return aVal > bVal ? -1 : aVal < bVal ? 1 : 0;
    });

    const frag = document.createDocumentFragment();
    for (const s of stats) {
        const row = document.createElement('tr');
        row.style.cursor = 'pointer';
        const topScriptLabel = s.top_script && s.top_script !== '-'
            ? `${escapeHtml(s.top_script)} <span class="matchup-count">(${s.top_script_games})</span>`
            : '-';
        row.innerHTML = `
            <td>${escapeHtml(s.name.replace(/_/g, ' '))}</td>
            <td>${s.games}</td>
            <td>${s.avg_players > 0 ? s.avg_players.toFixed(1) : '-'}</td>
            <td>${topScriptLabel}</td>
            <td class="good-text">${s.good_pct.toFixed(1)}%</td>
            <td class="evil-text">${s.evil_pct.toFixed(1)}%</td>
            <td>${s.balance.toFixed(1)}</td>
        `;
        row.addEventListener('click', () => showStorytellerDetail(s.name));
        frag.appendChild(row);
    }
    tbody.appendChild(frag);
}

/**
 * Show the storyteller detail modal.
 */
function showStorytellerDetail(storytellerName) {
    const modal = document.getElementById('storyteller-detail-modal');
    if (!modal) return;

    const stats = currentAnalytics.getStorytellerStats().find(s => s.name === storytellerName);
    if (!stats) return;
    const breakdown = ensureStorytellerBreakdowns()[storytellerName] || { avgPlayers: 0, scripts: [], sizes: [] };

    document.getElementById('st-detail-name').textContent = storytellerName.replace(/_/g, ' ');
    document.getElementById('st-detail-badge').textContent = 'Storyteller';
    document.getElementById('st-detail-games').textContent = stats.games;
    const avgPlayersEl = document.getElementById('st-detail-avg-players');
    if (avgPlayersEl) avgPlayersEl.textContent = breakdown.avgPlayers > 0 ? breakdown.avgPlayers.toFixed(1) : '-';
    document.getElementById('st-detail-good').textContent = `${stats.good_pct.toFixed(1)}%`;
    document.getElementById('st-detail-evil').textContent = `${stats.evil_pct.toFixed(1)}%`;
    document.getElementById('st-detail-balance').textContent = stats.balance.toFixed(1);

    // Render the Good Win % over time chart
    const history = currentAnalytics.getStorytellerHistory(storytellerName);
    renderStorytellerChart(history);

    const stGames = currentAnalytics.games.filter(g => {
        const stVal = g.story_teller || '';
        return stVal.split('+').map(p => p.trim()).includes(storytellerName);
    });
    const stDisplayName = storytellerName.replace(/_/g, ' ');

    // Scripts Run breakdown table
    const scriptsBody = document.getElementById('st-scripts-body');
    if (scriptsBody) {
        scriptsBody.innerHTML = '';
        if (!breakdown.scripts.length) {
            scriptsBody.innerHTML = '<tr><td colspan="4" style="text-align:center; opacity:0.5;">No data yet</td></tr>';
        } else {
            for (const sc of breakdown.scripts) {
                const row = document.createElement('tr');
                row.style.cursor = 'pointer';
                row.innerHTML = `
                    <td>${escapeHtml(sc.script)}</td>
                    <td>${sc.games}</td>
                    <td class="good-text">${sc.goodPct.toFixed(1)}%</td>
                    <td class="evil-text">${sc.evilPct.toFixed(1)}%</td>
                `;
                row.addEventListener('click', () => {
                    closeStorytellerDetail();
                    const matched = stGames.filter(g => (g.game_mode || 'Unknown') === sc.script);
                    showGameHistory(`${stDisplayName} — ${sc.script}`, `${matched.length} games`, matched);
                });
                scriptsBody.appendChild(row);
            }
        }
    }

    // Game Size breakdown table
    const sizesBody = document.getElementById('st-sizes-body');
    if (sizesBody) {
        sizesBody.innerHTML = '';
        if (!breakdown.sizes.length) {
            sizesBody.innerHTML = '<tr><td colspan="4" style="text-align:center; opacity:0.5;">No data yet</td></tr>';
        } else {
            for (const sz of breakdown.sizes) {
                const row = document.createElement('tr');
                row.style.cursor = 'pointer';
                row.innerHTML = `
                    <td><strong>${sz.size}</strong></td>
                    <td>${sz.games}</td>
                    <td class="good-text">${sz.goodPct.toFixed(1)}%</td>
                    <td class="evil-text">${sz.evilPct.toFixed(1)}%</td>
                `;
                row.addEventListener('click', () => {
                    closeStorytellerDetail();
                    const matched = stGames.filter(g => gameSeatCount(g) === sz.size);
                    showGameHistory(`${stDisplayName} — ${sz.size}-player games`, `${matched.length} games`, matched);
                });
                sizesBody.appendChild(row);
            }
        }
    }

    // Wire up game history button
    const gamesBtn = document.getElementById('st-detail-games-btn');
    if (gamesBtn) {
        gamesBtn.onclick = () => {
            closeStorytellerDetail();
            showGameHistory(stDisplayName, 'Storyteller', stGames);
        };
    }

    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

/**
 * Close the storyteller detail modal.
 */
function closeStorytellerDetail() {
    const modal = document.getElementById('storyteller-detail-modal');
    if (modal) {
        modal.classList.remove('active');
        document.body.style.overflow = '';
        if (stWinRateChart) {
            stWinRateChart.destroy();
            stWinRateChart = null;
        }
    }
}

/**
 * Render the ST Good Win % over time chart.
 */
async function renderStorytellerChart(history) {
    const canvas = document.getElementById('st-winrate-chart');
    if (!canvas) return;

    if (stWinRateChart) {
        stWinRateChart.destroy();
        stWinRateChart = null;
    }

    let ChartCtor;
    try {
        ChartCtor = await ensureChartJs();
    } catch (error) {
        console.warn('Could not load Chart.js:', error);
        return;
    }

    const modal = document.getElementById('storyteller-detail-modal');
    if (modal && !modal.classList.contains('active')) return;

    const labels = history.map(h => `#${h.game_id}`);
    const data = history.map(h => h.good_win_pct);

    stWinRateChart = new ChartCtor(canvas, {
        type: 'line',
        data: {
            labels,
            datasets: [{
                label: 'Good Win %',
                data,
                borderColor: '#4ade80',
                backgroundColor: 'rgba(74, 222, 128, 0.1)',
                fill: true,
                tension: 0.2,
                pointRadius: 3
            }, {
                label: '50% Balance Line',
                data: labels.map(() => 50),
                borderColor: 'rgba(167, 139, 250, 0.6)',
                borderDash: [5, 5],
                borderWidth: 1,
                pointRadius: 0,
                fill: false
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    min: 0,
                    max: 100,
                    ticks: { color: '#a0a0a0', callback: v => v + '%' },
                    grid: { color: 'rgba(255, 255, 255, 0.05)' }
                },
                x: {
                    ticks: { color: '#a0a0a0' },
                    grid: { color: 'rgba(255, 255, 255, 0.05)' }
                }
            },
            plugins: {
                legend: { labels: { color: '#eaeaea' } }
            }
        }
    });
    localizeChart(stWinRateChart);
}

// ==========================================
// TABLE SORTING
// ==========================================

/**
 * Handle table header click for sorting.
 * @param {HTMLElement} th - Table header element
 */
function handleSort(th) {
    const table = th.closest('table');
    const tableId = table.id;
    const sortKey = th.dataset.sort;

    // Toggle sort direction
    if (currentSortColumn[tableId] === sortKey) {
        currentSortAscending[tableId] = !currentSortAscending[tableId];
    } else {
        currentSortColumn[tableId] = sortKey;
        currentSortAscending[tableId] = false; // Default to descending
    }

    // Update visual indicators
    table.querySelectorAll('th').forEach(header => {
        header.classList.remove('sorted-asc', 'sorted-desc');
    });
    th.classList.add(currentSortAscending[tableId] ? 'sorted-asc' : 'sorted-desc');

    // Re-render appropriate tab
    if (tableId === 'scripts-table') {
        updateScriptsTab();
    } else if (tableId === 'storytellers-table') {
        updateStorytellersTab();
    } else if (tableId === 'role-matchups-table') {
        updateRoleMatchupsTab();
    } else if (tableId === 'upsets-table') {
        updateUpsetsTab();
    } else if (tableId === 'characters-table') {
        sortCharactersTable(sortKey, currentSortAscending[tableId]);
    } else if (['fabled-table', 'lorics-table'].includes(tableId)) {
        sortGenericTable(table, sortKey, currentSortAscending[tableId]);
    }
}

/**
 * Sort the characters table.
 * @param {string} sortKey - Column to sort by
 * @param {boolean} ascending - Sort direction
 */
function sortCharactersTable(sortKey, ascending) {
    const tbody = document.getElementById('characters-body');
    const rows = Array.from(tbody.querySelectorAll('tr'));

    const colIndex = {
        'character': 0,
        'role_type': 1,
        'elo': 2,
        'win_pct': 3,
        'wins': 4,
        'games': 5
    }[sortKey];

    rows.sort((a, b) => {
        let aVal = a.cells[colIndex].textContent.trim();
        let bVal = b.cells[colIndex].textContent.trim();

        // Handle percentage values
        if (aVal.endsWith('%')) aVal = parseFloat(aVal);
        if (bVal.endsWith('%')) bVal = parseFloat(bVal);

        // Handle numeric values
        if (!isNaN(aVal) && !isNaN(bVal)) {
            aVal = parseFloat(aVal);
            bVal = parseFloat(bVal);
        }

        if (ascending) {
            return aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
        } else {
            return aVal > bVal ? -1 : aVal < bVal ? 1 : 0;
        }
    });

    // Re-append sorted rows
    rows.forEach(row => tbody.appendChild(row));
}

/**
 * Sort a generic table.
 * @param {HTMLElement} table - Table element
 * @param {string} sortKey - Column to sort by
 * @param {boolean} ascending - Sort direction
 */
function sortGenericTable(table, sortKey, ascending) {
    const tbody = table.querySelector('tbody');
    const rows = Array.from(tbody.querySelectorAll('tr:not(.total-row)'));
    const totalRows = Array.from(tbody.querySelectorAll('tr.total-row'));

    const headers = Array.from(table.querySelectorAll('th[data-sort]'));
    const colIndex = headers.findIndex(h => h.dataset.sort === sortKey);

    if (colIndex === -1) return;

    rows.sort((a, b) => {
        let aVal = a.cells[colIndex].textContent.trim();
        let bVal = b.cells[colIndex].textContent.trim();

        // Handle percentage values
        if (aVal.endsWith('%')) aVal = parseFloat(aVal);
        if (bVal.endsWith('%')) bVal = parseFloat(bVal);

        // Handle numeric values
        if (!isNaN(aVal) && !isNaN(bVal)) {
            aVal = parseFloat(aVal);
            bVal = parseFloat(bVal);
        }

        if (ascending) {
            return aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
        } else {
            return aVal > bVal ? -1 : aVal < bVal ? 1 : 0;
        }
    });

    // Clear and re-append: total rows first, then sorted rows
    tbody.innerHTML = '';
    totalRows.forEach(row => tbody.appendChild(row));
    rows.forEach(row => tbody.appendChild(row));
}

// ==========================================
// CHARACTER DETAIL MODAL
// ==========================================

/**
 * Show the character detail modal with breakdown data.
 * @param {string} characterName - Name of the character
 * @param {string} roleType - Role type (Townsfolk, Minion, etc.)
 * @param {number} elo - Current ELO rating
 */
function showCharacterDetail(characterName, roleType, elo) {
    const modal = document.getElementById('character-detail-modal');
    if (!modal) return;

    // Use the same script selection as the character table.
    const gamesInSelection = currentAnalytics.getCharacterGames(document.getElementById('script-filter').value);
    const breakdown = getCharacterScriptBreakdown(gamesInSelection, characterName);

    // Populate header
    document.getElementById('char-detail-name').textContent = characterName.replace(/_/g, ' ');

    const typeEl = document.getElementById('char-detail-type');
    typeEl.textContent = roleType;
    typeEl.className = `role-type-badge ${roleType.toLowerCase()}`;

    // Populate summary stats
    document.getElementById('char-detail-elo').textContent = elo ?? '—';
    document.getElementById('char-detail-winpct').textContent = `${breakdown.winPct}%`;
    document.getElementById('char-detail-record').textContent = `${breakdown.totalWins}-${breakdown.totalLosses}`;
    document.getElementById('char-detail-games').textContent = breakdown.totalGames;

    // Populate wins by script
    const winsList = document.getElementById('char-detail-wins-list');
    winsList.innerHTML = '';
    if (breakdown.winsByScript.length === 0) {
        const li = document.createElement('li');
        li.className = 'no-data';
        li.textContent = 'No wins yet';
        winsList.appendChild(li);
    } else {
        for (const [script, count] of breakdown.winsByScript) {
            const li = document.createElement('li');
            const nameSpan = document.createElement('span');
            nameSpan.className = 'script-name';
            nameSpan.textContent = script;
            const countSpan = document.createElement('span');
            countSpan.className = 'script-count';
            countSpan.textContent = count;
            li.appendChild(nameSpan);
            li.appendChild(countSpan);
            winsList.appendChild(li);
        }
    }

    // Populate losses by script
    const lossesList = document.getElementById('char-detail-losses-list');
    lossesList.innerHTML = '';
    if (breakdown.lossesByScript.length === 0) {
        const li = document.createElement('li');
        li.className = 'no-data';
        li.textContent = 'No losses yet';
        lossesList.appendChild(li);
    } else {
        for (const [script, count] of breakdown.lossesByScript) {
            const li = document.createElement('li');
            const nameSpan = document.createElement('span');
            nameSpan.className = 'script-name';
            nameSpan.textContent = script;
            const countSpan = document.createElement('span');
            countSpan.className = 'script-count';
            countSpan.textContent = count;
            li.appendChild(nameSpan);
            li.appendChild(countSpan);
            lossesList.appendChild(li);
        }
    }

    // Populate players who played this character
    const playersDiv = document.getElementById('char-detail-players');
    playersDiv.innerHTML = '';
    if (breakdown.players.length === 0) {
        playersDiv.textContent = 'No players found';
    } else {
        for (const [player, count] of breakdown.players) {
            const tag = document.createElement('span');
            tag.className = 'char-player-tag';
            tag.innerHTML = `${escapeHtml(player.replace(/_/g, ' '))}<span class="play-count">(${count})</span>`;
            playersDiv.appendChild(tag);
        }
    }

    // Wire up game history button — close character modal first
    const gamesBtn = document.getElementById('char-detail-games-btn');
    if (gamesBtn) {
        gamesBtn.onclick = () => {
            closeCharacterDetail();
            const targetRole = characterRoleKey(characterName);
            const games = gamesInSelection.filter(g =>
                (g.players || []).some(p => playerHasRole(p, targetRole)) ||
                unassignedRoles(g).some(item => characterRoleKey(item.role) === targetRole));
            showGameHistory(characterName.replace(/_/g, ' '), roleType, games);
        };
    }

    // Show modal
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Set up close handlers
    const closeBtn = modal.querySelector('.modal-close');
    closeBtn.onclick = closeCharacterDetail;
    modal.onclick = (e) => {
        if (e.target === modal) closeCharacterDetail();
    };
}

/**
 * Close the character detail modal.
 */
function closeCharacterDetail() {
    const modal = document.getElementById('character-detail-modal');
    if (modal) {
        modal.classList.remove('active');
        document.body.style.overflow = '';
    }
}

