/**
 * Player Stats Application - Dedicated personal statistics page with
 * Clocktracker-style Played Official Characters panel.
 */

import { fetchGames, fetchScripts, isDemoMode } from './supabase.js?v=2026-12-13';
import { setScriptCategories } from './config.js?v=monsta-2026-11-16';
import SITE_CONFIG from './site-config.js?v=2026-12-13';
import { tr, getLanguage } from './i18n.mjs?v=2026-12-13b';
import { isChaoticScript, getChaoticScriptNames } from './scriptTraits.mjs?v=chaotic-names-2026-12-03';
import { characterRoleKey } from './roleNames.mjs?v=monsta-2026-11-16';
import { recalcAll } from './elo.js?v=2026-12-13b';
import { computePlayerFormAndElo, computePlayerConnections } from './advancedStats.mjs?v=2026-12-13b';
import {
    StorytellerAnalytics,
    extractStorytellers,
    getCharacterRoleType,
    startingRoleSeats,
} from './analytics.js?v=2026-12-13b';
import {
    buildPlayedOfficialCharacters,
    compactCharacterKey,
} from './officialCharacters.mjs?v=2026-12-08';

const SELECTED_PLAYER_STORAGE_KEY = 'botc_selected_player';
const SVG_NS = 'http://www.w3.org/2000/svg';

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    })[char]);
}

function playerHasRole(player, targetRole) {
    return startingRoleSeats(player).some(seat => characterRoleKey(seat.role) === targetRole);
}

function playerHasOfficialCharacter(player, officialId) {
    return startingRoleSeats(player).some(seat => compactCharacterKey(seat.role) === officialId);
}

// ==========================================
// STATE
// ==========================================

let allGames = [];
let scriptsForTraits = [];
let currentAnalytics = null;
let currentEloPlayers = {};
let currentCharSort = 'edition';
let currentSortColumn = {};
let currentSortAscending = {};
let copyResetTimer = null;

// ==========================================
// INITIALIZATION
// ==========================================

async function initPlayersPage() {
    try {
        updateLocalizedCopy();
        await loadData();
        setupEventListeners();
        restoreInitialPlayerSelection();
        updatePlayerView();
        showContent();
    } catch (error) {
        console.error('Failed to initialize player stats:', error);
        showError();
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPlayersPage, { once: true });
} else {
    initPlayersPage();
}

window.addEventListener('botc:languagechange', () => {
    updateLocalizedCopy();
    updateChaoticFilterExplanation();
    if (currentAnalytics) {
        updatePlayerView();
    }
});

function updateLocalizedCopy() {
    const ru = getLanguage() === 'ru';
    const heading = document.getElementById('starting-roles-heading');
    if (heading) heading.textContent = ru ? 'Начальные роли' : 'Starting Roles';

    const disclaimer = document.getElementById('fan-content-disclaimer');
    if (disclaimer) {
        disclaimer.textContent = ru
            ? 'Неофициальная фанатская страница личной статистики. Не связана с The Pandemonium Institute и не одобрена ими. Blood on the Clocktower, официальные названия и иконки ролей принадлежат © The Pandemonium Institute.'
            : 'Unofficial fan-made personal stats page. Not affiliated with or endorsed by The Pandemonium Institute. Blood on the Clocktower and all official character names and icons are © The Pandemonium Institute.';
    }
}

async function loadData() {
    const h1 = document.querySelector('header h1');
    if (h1 && SITE_CONFIG.communityName) {
        h1.textContent = `${SITE_CONFIG.communityName} Player Stats`;
    }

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

    currentAnalytics = new StorytellerAnalytics(getFilteredGames(), 'All');
    currentEloPlayers = recalcAll(currentAnalytics.games, allGames);

    populateStorytellerDropdown();
    populatePlayerDropdown();
}

function showContent() {
    document.getElementById('loading').style.display = 'none';
    document.getElementById('content').style.display = 'block';
}

function showError() {
    document.getElementById('loading').style.display = 'none';
    document.getElementById('error').style.display = 'block';
}

function getFilteredGames() {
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
            ? `${excluded ? 'Исключены из статистики' : 'Сейчас включены'}: ${names.join(', ')}.`
            : `${excluded ? 'Excluded from stats' : 'Currently included'}: ${names.join(', ')}.`)
        : (ru ? 'Сценарии пока не отмечены как хаотичные.' : 'No scripts are currently marked as chaotic.');
}

// ==========================================
// DROPDOWNS & SELECTION PERSISTENCE
// ==========================================

function populateStorytellerDropdown() {
    const select = document.getElementById('storyteller-filter');
    const storytellers = extractStorytellers(allGames);
    storytellers.forEach(st => {
        const option = document.createElement('option');
        option.value = st;
        option.textContent = st.replace(/_/g, ' ');
        select.appendChild(option);
    });
}

function populatePlayerDropdown(preserveSelection = '') {
    const playerNames = currentAnalytics.getPlayerNames();
    const select = document.getElementById('player-select');
    const previous = preserveSelection || select.value;

    select.innerHTML = `<option value="">${escapeHtml(tr('-- Choose a player --'))}</option>`;
    for (const name of playerNames) {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name.replace(/_/g, ' ');
        select.appendChild(option);
    }

    if (previous && playerNames.includes(previous)) {
        select.value = previous;
    } else {
        select.value = '';
    }
}

function restoreInitialPlayerSelection() {
    const select = document.getElementById('player-select');
    const params = new URLSearchParams(window.location.search);
    const urlPlayer = params.get('player');
    let savedPlayer = '';
    try {
        savedPlayer = localStorage.getItem(SELECTED_PLAYER_STORAGE_KEY) || '';
    } catch {
        savedPlayer = '';
    }

    const candidate = urlPlayer || savedPlayer;
    if (candidate && currentAnalytics.getPlayerNames().includes(candidate)) {
        select.value = candidate;
    }
}

function persistPlayerSelection(playerName) {
    try {
        if (playerName) {
            localStorage.setItem(SELECTED_PLAYER_STORAGE_KEY, playerName);
        } else {
            localStorage.removeItem(SELECTED_PLAYER_STORAGE_KEY);
        }
    } catch {
        // Ignore storage restrictions
    }

    const url = new URL(window.location.href);
    if (playerName) {
        url.searchParams.set('player', playerName);
    } else {
        url.searchParams.delete('player');
    }
    window.history.replaceState({}, '', url.toString());
}

// ==========================================
// EVENT LISTENERS
// ==========================================

function setupEventListeners() {
    document.getElementById('player-select').addEventListener('change', (e) => {
        persistPlayerSelection(e.target.value);
        updatePlayerView();
    });

    document.getElementById('copy-player-link')?.addEventListener('click', copyShareLink);

    document.getElementById('storyteller-filter').addEventListener('change', onFilterChange);
    document.getElementById('game-type-filter').addEventListener('change', onFilterChange);
    document.getElementById('modifier-filter').addEventListener('change', onFilterChange);
    document.getElementById('exclude-chaotic-analytics')?.addEventListener('change', () => {
        updateChaoticFilterExplanation();
        onFilterChange();
    });

    // Played Characters sort toggles
    document.querySelectorAll('.sort-toggle-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            currentCharSort = btn.dataset.charSort;
            document.querySelectorAll('.sort-toggle-btn').forEach(b => {
                b.classList.toggle('active', b === btn);
            });
            updatePlayedCharactersPanel();
        });
    });

    // Table sorting
    document.querySelectorAll('.analytics-table th[data-sort]').forEach(th => {
        th.addEventListener('click', () => handleSort(th));
    });

    // Modals close on ESC / backdrop / close button
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeGameDetail();
            closeScriptDetail();
            hideTooltip();
        }
    });

    const scriptModal = document.getElementById('script-detail-modal');
    if (scriptModal) {
        scriptModal.querySelector('.modal-close').onclick = closeScriptDetail;
        scriptModal.addEventListener('click', (e) => {
            if (e.target === scriptModal) closeScriptDetail();
        });
    }

    const gameModal = document.getElementById('game-detail-modal');
    if (gameModal) {
        gameModal.querySelector('.modal-close').onclick = closeGameDetail;
        gameModal.addEventListener('click', (e) => {
            if (e.target === gameModal) closeGameDetail();
        });
    }

    window.addEventListener('scroll', hideTooltip, { passive: true });
}

function onFilterChange() {
    const selectedPlayer = document.getElementById('player-select').value;
    const storyteller = document.getElementById('storyteller-filter').value;
    const modifierFilter = document.getElementById('modifier-filter').value;
    const gameTypeFilter = document.getElementById('game-type-filter').value;

    currentAnalytics = new StorytellerAnalytics(
        getFilteredGames(),
        storyteller,
        modifierFilter,
        gameTypeFilter
    );
    currentEloPlayers = recalcAll(currentAnalytics.games, allGames);

    populatePlayerDropdown(selectedPlayer);
    updatePlayerView();
}

// ==========================================
// PLAYER VIEW & PLAYED CHARACTERS PANEL
// ==========================================

function updatePlayerView() {
    const playerName = document.getElementById('player-select').value;
    const summarySection = document.getElementById('player-summary-section');
    const tablesContainer = document.getElementById('player-tables-container');
    const emptyPrompt = document.getElementById('player-empty-prompt');
    const shareBtn = document.getElementById('copy-player-link');

    const stats = playerName ? currentAnalytics.getPlayerStats(playerName) : null;

    if (shareBtn) {
        shareBtn.hidden = !stats;
        if (!shareBtn.classList.contains('is-copied')) {
            shareBtn.textContent = tr('Share link');
        }
    }

    if (!stats) {
        summarySection.style.display = 'none';
        tablesContainer.style.display = 'none';
        emptyPrompt.style.display = 'block';
        updatePlayedCharactersPanel(null, '');
        return;
    }

    emptyPrompt.style.display = 'none';
    summarySection.style.display = 'block';
    tablesContainer.style.display = 'block';

    const winPct = stats.decisive_games > 0 ? (stats.wins / stats.decisive_games * 100).toFixed(1) : '0.0';
    const goodPct = stats.good_games > 0 ? (stats.good_wins / stats.good_games * 100).toFixed(1) : '0.0';
    const evilPct = stats.evil_games > 0 ? (stats.evil_wins / stats.evil_games * 100).toFixed(1) : '0.0';

    document.getElementById('player-win-pct').textContent = `${winPct}%`;
    document.getElementById('player-good-pct').textContent = `${goodPct}%`;
    document.getElementById('player-good-games').textContent = `${stats.good_games} games`;
    document.getElementById('player-evil-pct').textContent = `${evilPct}%`;
    document.getElementById('player-evil-games').textContent = `${stats.evil_games} games`;
    document.getElementById('player-total-games').textContent = stats.games;

    const playedSummary = updatePlayedCharactersPanel(stats, playerName);

    document.getElementById('player-chars-played').textContent = `${playedSummary.totalPlayed}/${playedSummary.totalOfficial}`;
    const completionPct = playedSummary.totalOfficial > 0
        ? ((playedSummary.totalPlayed / playedSummary.totalOfficial) * 100).toFixed(1)
        : '0.0';
    document.getElementById('player-chars-pct').textContent = `${completionPct}%`;

    updatePlayerEloAndForm(playerName);
    updatePlayerConnections(playerName);
    updatePlayerScriptsTable(stats, playerName);
    updatePlayerRolesTable(stats, playerName);
}

function updatePlayerEloAndForm(playerName) {
    const ru = getLanguage() === 'ru';
    const eloRecord = currentEloPlayers[playerName] || null;
    const form = computePlayerFormAndElo(eloRecord);

    const fmtDiff = val => {
        if (val === null) return '—';
        const diff = val - 1500;
        const sign = diff >= 0 ? '+' : '';
        return ru ? `${sign}${diff.toFixed(1)} от 1500` : `${sign}${diff.toFixed(1)} vs 1500`;
    };

    document.getElementById('player-avg-elo').textContent = form.avgElo !== null ? form.avgElo.toFixed(1) : '—';
    document.getElementById('player-good-elo').textContent = form.goodElo !== null ? form.goodElo.toFixed(1) : '—';
    document.getElementById('player-evil-elo').textContent = form.evilElo !== null ? form.evilElo.toFixed(1) : '—';
    document.getElementById('player-good-elo-diff').textContent = fmtDiff(form.goodElo);
    document.getElementById('player-evil-elo-diff').textContent = fmtDiff(form.evilElo);

    const peakLowEl = document.getElementById('player-peak-low-detail');
    if (peakLowEl) {
        if (form.peakElo !== null && form.lowestElo !== null) {
            peakLowEl.textContent = ru
                ? `Пик ${form.peakElo.toFixed(1)} (#${form.peakGameId}) · Мин ${form.lowestElo.toFixed(1)} (#${form.lowestGameId})`
                : `Peak ${form.peakElo.toFixed(1)} (#${form.peakGameId}) · Low ${form.lowestElo.toFixed(1)} (#${form.lowestGameId})`;
        } else {
            peakLowEl.textContent = ru ? 'Пик — · Мин —' : 'Peak — · Low —';
        }
    }

    const streakEl = document.getElementById('player-current-streak');
    if (streakEl) {
        if (form.currentStreak) {
            const label = form.currentStreak.type === 'W'
                ? (ru ? `${form.currentStreak.count} В` : `${form.currentStreak.count}W`)
                : (ru ? `${form.currentStreak.count} П` : `${form.currentStreak.count}L`);
            streakEl.textContent = label;
            streakEl.className = `stat-value ${form.currentStreak.type === 'W' ? 'good-text' : 'evil-text'}`;
        } else {
            streakEl.textContent = '—';
            streakEl.className = 'stat-value';
        }
    }

    const bestStreaksEl = document.getElementById('player-best-streaks');
    if (bestStreaksEl) {
        bestStreaksEl.textContent = ru
            ? `Макс.: ${form.longestWinStreak} В · ${form.longestLossStreak} П`
            : `Best ${form.longestWinStreak}W · Worst ${form.longestLossStreak}L`;
    }

    const last10RecordEl = document.getElementById('player-last10-record');
    const last10ChipsEl = document.getElementById('player-last10-chips');
    if (last10RecordEl && last10ChipsEl) {
        if (form.last10.games > 0) {
            last10RecordEl.textContent = `${form.last10.wins}-${form.last10.losses} (${form.last10.winPct.toFixed(0)}%)`;
            last10ChipsEl.replaceChildren();
            for (const item of form.last10.results) {
                const chip = document.createElement('span');
                chip.className = `form-chip ${item.win ? 'win' : 'loss'}`;
                chip.textContent = item.win ? (ru ? 'В' : 'W') : (ru ? 'П' : 'L');
                chip.title = ru
                    ? `Игра #${item.gameNumber}: ${item.win ? 'Победа' : 'Поражение'}`
                    : `Game #${item.gameNumber}: ${item.win ? 'Win' : 'Loss'}`;
                last10ChipsEl.appendChild(chip);
            }
        } else {
            last10RecordEl.textContent = '—';
            last10ChipsEl.replaceChildren();
        }
    }
}

function updatePlayerConnections(playerName) {
    const ru = getLanguage() === 'ru';
    const { bestTeammates, biggestRivals, teammateMinGames, rivalMinGames } = computePlayerConnections(
        currentAnalytics.games,
        playerName,
        { minGames: 3, limit: 3 }
    );

    const gamesById = new Map(currentAnalytics.games.map(g => [g.game_id, g]));
    const displaySelf = playerName.replace(/_/g, ' ');

    const tmMeta = document.getElementById('player-teammates-meta');
    if (tmMeta) {
        tmMeta.textContent = bestTeammates.length
            ? (ru ? `В одной команде · с учётом числа игр (от ${teammateMinGames})` : `Same team · Wilson-weighted (min ${teammateMinGames})`)
            : '';
    }
    const rvMeta = document.getElementById('player-rivals-meta');
    if (rvMeta) {
        rvMeta.textContent = biggestRivals.length
            ? (ru ? `В разных командах · с учётом числа игр (от ${rivalMinGames})` : `Opposite teams · Wilson-weighted (min ${rivalMinGames})`)
            : '';
    }

    const renderList = (containerId, entries, mode) => {
        const container = document.getElementById(containerId);
        if (!container) return;
        container.replaceChildren();

        if (!entries.length) {
            const empty = document.createElement('p');
            empty.className = 'connection-empty';
            empty.textContent = ru ? 'Недостаточно совместных игр' : 'Not enough shared games yet';
            container.appendChild(empty);
            return;
        }

        entries.forEach((entry, idx) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `connection-row ${mode}`;
            const displayOther = entry.name.replace(/_/g, ' ');
            const pctClass = mode === 'teammate' ? 'good-text' : 'evil-text';
            const ruGamesWord = n => {
                const mod100 = Math.abs(n) % 100;
                const mod10 = mod100 % 10;
                if (mod100 > 10 && mod100 < 20) return 'игр';
                if (mod10 === 1) return 'игра';
                if (mod10 >= 2 && mod10 <= 4) return 'игры';
                return 'игр';
            };
            const recordLabel = ru
                ? `${entry.wins}–${entry.losses} (${entry.games} ${ruGamesWord(entry.games)})`
                : `${entry.wins}-${entry.losses} (${entry.games} games)`;
            const wilsonPct = ((entry.score ?? 0) * 100).toFixed(1);
            btn.title = mode === 'teammate'
                ? (ru ? `Нижняя граница Уилсона (95%): ${wilsonPct}%` : `95% Wilson lower bound: ${wilsonPct}%`)
                : (ru ? `Нижняя граница Уилсона для побед соперника (95%): ${wilsonPct}%` : `Rival win 95% Wilson lower bound: ${wilsonPct}%`);

            btn.innerHTML = `
                <span class="connection-rank">#${idx + 1}</span>
                <span class="connection-name">${escapeHtml(displayOther)}</span>
                <span class="connection-record">${escapeHtml(recordLabel)}</span>
                <span class="connection-pct ${pctClass}">${entry.winPct.toFixed(1)}%</span>
            `;

            btn.addEventListener('click', () => {
                const matchedGames = entry.gameIds.map(id => gamesById.get(id)).filter(Boolean);
                const title = mode === 'teammate'
                    ? (ru ? `${displaySelf} и ${displayOther} — в одной команде` : `${displaySelf} & ${displayOther} — Same Team`)
                    : (ru ? `${displaySelf} против ${displayOther}` : `${displaySelf} vs ${displayOther} — Opposite Teams`);
                showGameHistory(title, `${matchedGames.length} games`, matchedGames);
            });
            container.appendChild(btn);
        });
    };

    renderList('player-best-teammates', bestTeammates, 'teammate');
    renderList('player-biggest-rivals', biggestRivals, 'rival');
}

function updatePlayedCharactersPanel(statsArg, playerNameArg) {
    const playerName = playerNameArg !== undefined
        ? playerNameArg
        : document.getElementById('player-select').value;
    const stats = statsArg !== undefined
        ? statsArg
        : (playerName ? currentAnalytics.getPlayerStats(playerName) : null);

    const lang = getLanguage();
    const ru = lang === 'ru';
    const data = buildPlayedOfficialCharacters(stats?.roles || {}, currentCharSort, lang);

    const subtitle = document.getElementById('played-characters-subtitle');
    if (subtitle) {
        if (playerName && stats) {
            const displayPlayer = playerName.replace(/_/g, ' ');
            subtitle.textContent = ru
                ? `${displayPlayer} · ${data.totalPlayed} из ${data.totalOfficial} официальных ролей · Нажмите на сыгранную роль для истории игр`
                : `${displayPlayer} · ${data.totalPlayed} of ${data.totalOfficial} official characters · Click any played token to inspect game history`;
        } else {
            subtitle.textContent = ru
                ? `0 из ${data.totalOfficial} официальных ролей`
                : `0 of ${data.totalOfficial} official characters`;
        }
    }

    const grid = document.getElementById('played-characters-grid');
    grid.innerHTML = '';

    for (const group of data.groups) {
        const section = document.createElement('div');
        section.className = 'char-group-column';
        section.dataset.group = group.key;

        const heading = document.createElement('h3');
        heading.className = 'char-group-heading';
        const groupLabel = tr(group.label, lang);
        heading.innerHTML = `${escapeHtml(groupLabel)}<span class="char-group-count">(${group.playedCount}/${group.totalCount})</span>`;
        section.appendChild(heading);

        if (currentCharSort === 'edition') {
            const editionWrap = document.createElement('div');
            editionWrap.className = 'char-edition-groups';

            for (const ed of group.editions) {
                const edBlock = document.createElement('div');
                edBlock.className = 'char-edition-block';
                edBlock.dataset.edition = ed.key;

                const edHeading = document.createElement('div');
                edHeading.className = 'char-edition-heading';
                const edLabel = tr(ed.label, lang);
                edHeading.innerHTML = `<span>${escapeHtml(edLabel)}</span><span class="char-edition-count">${ed.playedCount}/${ed.totalCount}</span>`;
                edBlock.appendChild(edHeading);

                const tokenGrid = document.createElement('div');
                tokenGrid.className = 'char-token-grid';
                tokenGrid.dataset.columns = String(group.columns);

                for (const char of ed.characters) {
                    tokenGrid.appendChild(createCharacterToken(char, playerName, lang));
                }

                edBlock.appendChild(tokenGrid);
                editionWrap.appendChild(edBlock);
            }

            section.appendChild(editionWrap);
        } else {
            const tokenGrid = document.createElement('div');
            tokenGrid.className = 'char-token-grid';
            tokenGrid.dataset.columns = String(group.columns);

            for (const char of group.characters) {
                const tokenEl = createCharacterToken(char, playerName, lang);
                tokenGrid.appendChild(tokenEl);
            }

            section.appendChild(tokenGrid);
        }

        grid.appendChild(section);
    }

    return data;
}

async function copyShareLink() {
    const btn = document.getElementById('copy-player-link');
    if (!btn) return;
    const shareUrl = window.location.href;
    try {
        await navigator.clipboard.writeText(shareUrl);
    } catch {
        const temp = document.createElement('input');
        temp.value = shareUrl;
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        temp.remove();
    }
    btn.classList.add('is-copied');
    btn.textContent = tr('Link copied');
    clearTimeout(copyResetTimer);
    copyResetTimer = setTimeout(() => {
        btn.classList.remove('is-copied');
        btn.textContent = tr('Share link');
    }, 2000);
}

function createCharacterToken(char, playerName, lang) {
    const el = document.createElement(char.played ? 'button' : 'div');
    if (char.played) {
        el.type = 'button';
    } else {
        el.tabIndex = 0;
    }

    el.className = `char-token ${char.played ? 'is-played' : 'is-unplayed'}`;
    el.dataset.team = char.team;
    el.dataset.characterId = char.id;

    const statusLabel = char.played
        ? (lang === 'ru'
            ? `${char.displayName} — игр: ${char.games}, побед: ${char.wins} (${char.winPct.toFixed(0)}%)`
            : `${char.displayName} — ${char.games} ${char.games === 1 ? 'play' : 'plays'}, ${char.wins} ${char.wins === 1 ? 'win' : 'wins'} (${char.winPct.toFixed(0)}%)`)
        : `${char.displayName} — ${tr('Not played yet', lang)}`;
    el.setAttribute('aria-label', statusLabel);

    // Official icon
    const img = document.createElement('img');
    img.className = 'char-token-icon';
    img.src = char.iconUrl;
    img.alt = char.displayName;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => {
        el.classList.add('icon-failed');
    });
    el.appendChild(img);

    // Monogram fallback if icon fails to load
    const fallback = document.createElement('span');
    fallback.className = 'char-token-fallback';
    fallback.setAttribute('aria-hidden', 'true');
    fallback.textContent = char.displayName
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part[0] || '')
        .join('')
        .toUpperCase();
    el.appendChild(fallback);

    // Curved bottom label SVG (authentic Blood on the Clocktower token arc)
    const arcSvg = createCurvedLabelSvg(char.id, char.displayName);
    el.appendChild(arcSvg);

    // Compact metric corner pill for played characters
    if (char.played) {
        const metric = document.createElement('span');
        metric.className = 'char-token-metric';
        metric.setAttribute('aria-hidden', 'true');
        metric.textContent = currentCharSort === 'winrate'
            ? `${Math.round(char.winPct)}%`
            : String(char.games);
        el.appendChild(metric);

        el.addEventListener('click', () => {
            const games = currentAnalytics.games.filter(g =>
                (g.players || []).some(p => p.name === playerName && playerHasOfficialCharacter(p, char.id))
            );
            const titleText = lang === 'ru'
                ? `${playerName.replace(/_/g, ' ')} — ${char.displayName}`
                : `${playerName.replace(/_/g, ' ')} as ${char.displayName}`;
            showGameHistory(titleText, tr(char.team, lang), games, char.team.toLowerCase());
        });
    }

    // Hover & focus tooltip
    const onShow = () => showTooltip(el, char, lang);
    el.addEventListener('mouseenter', onShow);
    el.addEventListener('focus', onShow);
    el.addEventListener('mouseleave', hideTooltip);
    el.addEventListener('blur', hideTooltip);

    return el;
}

function createCurvedLabelSvg(id, label) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'char-token-arc');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('aria-hidden', 'true');

    const pathId = `token-arc-${id}`;
    const defs = document.createElementNS(SVG_NS, 'defs');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('id', pathId);
    path.setAttribute('d', 'M 10,55 A 40,40 0 0 0 90,55');
    defs.appendChild(path);
    svg.appendChild(defs);

    const text = document.createElementNS(SVG_NS, 'text');
    const length = label.length;
    const fontSize = length > 16 ? 7.4 : length > 13 ? 8.3 : length > 10 ? 9.2 : 10.2;
    text.setAttribute('font-size', String(fontSize));

    const textPath = document.createElementNS(SVG_NS, 'textPath');
    textPath.setAttribute('href', `#${pathId}`);
    textPath.setAttribute('startOffset', '50%');
    textPath.setAttribute('text-anchor', 'middle');
    textPath.textContent = label;

    text.appendChild(textPath);
    svg.appendChild(text);
    return svg;
}

// ==========================================
// FLOATING TOOLTIP
// ==========================================

function showTooltip(anchorEl, char, lang) {
    const tooltip = document.getElementById('char-token-tooltip');
    if (!tooltip) return;

    const ru = lang === 'ru';
    const teamLabel = tr(char.team, lang);
    const editionLabel = tr(char.editionLabel, lang);
    const metaText = char.played
        ? (ru
            ? `${teamLabel} · ${editionLabel} · Игр: ${char.games} · Побед: ${char.wins} (${char.winPct.toFixed(1)}%)`
            : `${teamLabel} · ${editionLabel} · ${char.games} ${char.games === 1 ? 'play' : 'plays'} · ${char.wins} ${char.wins === 1 ? 'win' : 'wins'} (${char.winPct.toFixed(1)}%)`)
        : `${teamLabel} · ${editionLabel} · ${tr('Not played yet', lang)}`;

    const hintHtml = char.played
        ? `<div class="char-token-tooltip-hint">${escapeHtml(ru ? 'Нажмите, чтобы открыть игры' : 'Click to view games')}</div>`
        : '';

    tooltip.innerHTML = `
        <div class="char-token-tooltip-title">${escapeHtml(char.displayName)}</div>
        <div class="char-token-tooltip-meta">${escapeHtml(metaText)}</div>
        ${hintHtml}
    `;
    tooltip.hidden = false;

    const rect = anchorEl.getBoundingClientRect();
    const tipRect = tooltip.getBoundingClientRect();
    const margin = 10;

    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - tipRect.width - margin));

    let top = rect.top - tipRect.height - 8;
    if (top < margin) {
        top = rect.bottom + 8;
    }

    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
}

function hideTooltip() {
    const tooltip = document.getElementById('char-token-tooltip');
    if (tooltip) tooltip.hidden = true;
}

// ==========================================
// PLAYER TABLES
// ==========================================

function updatePlayerScriptsTable(stats, playerName) {
    const tbody = document.getElementById('player-scripts-body');
    tbody.innerHTML = '';

    const allWinPct = stats.decisive_games > 0 ? (stats.wins / stats.decisive_games * 100).toFixed(1) : '0.0';
    const allGoodPct = stats.good_games > 0 ? (stats.good_wins / stats.good_games * 100).toFixed(1) : '0.0';
    const allEvilPct = stats.evil_games > 0 ? (stats.evil_wins / stats.evil_games * 100).toFixed(1) : '0.0';

    const allRow = document.createElement('tr');
    allRow.className = 'total-row';
    allRow.style.cursor = 'pointer';
    allRow.innerHTML = `
        <td><strong>All</strong></td>
        <td><strong>${allWinPct}%</strong></td>
        <td><strong>${stats.games}</strong></td>
        <td class="good-text"><strong>${allGoodPct}%</strong></td>
        <td><strong>${stats.good_games}</strong></td>
        <td class="evil-text"><strong>${allEvilPct}%</strong></td>
        <td><strong>${stats.evil_games}</strong></td>
    `;
    allRow.addEventListener('click', () => {
        const games = currentAnalytics.games.filter(g =>
            (g.players || []).some(p => p.name === playerName));
        showGameHistory(`${playerName.replace(/_/g, ' ')} — All Games`, `${games.length} games`, games);
    });
    tbody.appendChild(allRow);

    const scriptEntries = Object.entries(stats.scripts).sort((a, b) => {
        const aPct = a[1].decisive_games > 0 ? a[1].wins / a[1].decisive_games : 0;
        const bPct = b[1].decisive_games > 0 ? b[1].wins / b[1].decisive_games : 0;
        return bPct - aPct;
    });

    for (const [script, s] of scriptEntries) {
        const winPct = s.decisive_games > 0 ? (s.wins / s.decisive_games * 100).toFixed(1) : '0.0';
        const goodPct = s.good_games > 0 ? (s.good_wins / s.good_games * 100).toFixed(1) : '0.0';
        const evilPct = s.evil_games > 0 ? (s.evil_wins / s.evil_games * 100).toFixed(1) : '0.0';

        const row = document.createElement('tr');
        row.style.cursor = 'pointer';
        row.innerHTML = `
            <td>${escapeHtml(script || '(Unknown)')}</td>
            <td>${winPct}%</td>
            <td>${s.games}</td>
            <td class="good-text">${goodPct}%</td>
            <td>${s.good_games}</td>
            <td class="evil-text">${evilPct}%</td>
            <td>${s.evil_games}</td>
        `;
        row.addEventListener('click', () => {
            const games = currentAnalytics.games.filter(g =>
                g.game_mode === script && (g.players || []).some(p => p.name === playerName));
            showGameHistory(`${playerName.replace(/_/g, ' ')} — ${script}`, `${games.length} games`, games);
        });
        tbody.appendChild(row);
    }
}

function updatePlayerRolesTable(stats, playerName) {
    const tbody = document.getElementById('player-roles-body');
    tbody.innerHTML = '';

    const roleEntries = Object.entries(stats.roles).sort((a, b) => b[1].games - a[1].games);

    for (const [role, r] of roleEntries) {
        const winPct = r.games > 0 ? (r.wins / r.games * 100).toFixed(1) : '0.0';
        const roleType = getCharacterRoleType(role);

        const row = document.createElement('tr');
        row.style.cursor = 'pointer';
        row.innerHTML = `
            <td>${escapeHtml(role)}</td>
            <td><span class="role-type-badge ${roleType.toLowerCase()}">${roleType}</span></td>
            <td>${winPct}%</td>
            <td>${r.wins}</td>
            <td>${r.games}</td>
        `;
        row.addEventListener('click', () => {
            const targetRole = characterRoleKey(role);
            const games = currentAnalytics.games.filter(g =>
                (g.players || []).some(p => p.name === playerName && playerHasRole(p, targetRole)));
            showGameHistory(`${playerName.replace(/_/g, ' ')} as ${role.replace(/_/g, ' ')}`, roleType, games, roleType.toLowerCase());
        });
        tbody.appendChild(row);
    }
}

// ==========================================
// TABLE SORTING
// ==========================================

function handleSort(th) {
    const table = th.closest('table');
    const tableId = table.id;
    const sortKey = th.dataset.sort;

    if (currentSortColumn[tableId] === sortKey) {
        currentSortAscending[tableId] = !currentSortAscending[tableId];
    } else {
        currentSortColumn[tableId] = sortKey;
        currentSortAscending[tableId] = false;
    }

    table.querySelectorAll('th').forEach(h => h.classList.remove('sorted-asc', 'sorted-desc'));
    th.classList.add(currentSortAscending[tableId] ? 'sorted-asc' : 'sorted-desc');

    sortGenericTable(table, sortKey, currentSortAscending[tableId]);
}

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

        if (aVal.endsWith('%')) aVal = parseFloat(aVal);
        if (bVal.endsWith('%')) bVal = parseFloat(bVal);

        if (!isNaN(aVal) && !isNaN(bVal)) {
            aVal = parseFloat(aVal);
            bVal = parseFloat(bVal);
        }

        if (ascending) {
            return aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
        }
        return aVal > bVal ? -1 : aVal < bVal ? 1 : 0;
    });

    tbody.innerHTML = '';
    totalRows.forEach(row => tbody.appendChild(row));
    rows.forEach(row => tbody.appendChild(row));
}

// ==========================================
// GAME HISTORY & GAME DETAIL MODALS
// ==========================================

function showGameHistory(title, badge, games, badgeClass = '') {
    const modal = document.getElementById('script-detail-modal');
    if (!modal) return;

    document.getElementById('script-detail-name').textContent = title;
    const badgeEl = document.getElementById('script-detail-category');
    badgeEl.textContent = badge;
    badgeEl.className = `role-type-badge${badgeClass ? ` ${badgeClass}` : ''}`;

    const gamesBody = document.getElementById('script-detail-games-body');
    gamesBody.innerHTML = '';

    const dateLocale = getLanguage() === 'ru' ? 'ru-RU' : undefined;

    if (games.length === 0) {
        const row = document.createElement('tr');
        row.innerHTML = '<td colspan="5" style="text-align:center; opacity:0.5;">No games found</td>';
        gamesBody.appendChild(row);
    } else {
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
                <td>${g.date ? new Date(g.date).toLocaleDateString(dateLocale) : '-'}</td>
                <td class="${g.winning_team === 'Good' ? 'good-text' : 'evil-text'}">${escapeHtml(g.winning_team)}</td>
                <td>${escapeHtml((g.story_teller || '-').replace(/_/g, ' ').replace(/\+/g, ', '))}</td>
                <td>${escapeHtml(modTags.length > 0 ? modTags.join(', ') : '-')}</td>
            `;
            row.addEventListener('click', () => showGameDetail(g));
            gamesBody.appendChild(row);
        }
    }

    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

function showGameDetail(game) {
    const modal = document.getElementById('game-detail-modal');
    if (!modal || !game) return;

    const dateLocale = getLanguage() === 'ru' ? 'ru-RU' : undefined;
    document.getElementById('game-detail-title').textContent = `Game #${game.game_id}`;
    document.getElementById('game-detail-script').textContent = game.game_mode || 'Unknown';
    document.getElementById('game-detail-date').textContent = game.date ? new Date(game.date).toLocaleDateString(dateLocale) : '-';

    const stEl = document.getElementById('game-detail-st');
    const stVal = game.story_teller || '';
    stEl.textContent = stVal ? stVal.split('+').map(p => p.trim().replace(/_/g, ' ')).filter(Boolean).join(', ') : '-';

    const winnerEl = document.getElementById('game-detail-winner');
    winnerEl.textContent = game.winning_team;
    winnerEl.className = 'stat-value ' + (game.winning_team === 'Good' ? 'good-text' : 'evil-text');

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

            if (p.initial_team && p.initial_team !== p.team) {
                nameHtml += ` <span class="team-change-badge">${escapeHtml(p.initial_team)} → ${escapeHtml(p.team)}</span>`;
            }

            let rolesHtml = escapeHtml(roles.replace(/_/g, ' '));
            if (!teamAssignments.length && p.roles && p.roles.length > 1) {
                rolesHtml = p.roles.map(r => escapeHtml(r.replace(/_/g, ' '))).join(' <span class="role-arrow">→</span> ');
            }

            row.innerHTML = `<td>${nameHtml}</td><td>${rolesHtml}</td>`;
            tbody.appendChild(row);
        }
    }

    renderPlayers(
        document.getElementById('game-detail-good-body'),
        (game.players || []).filter(p => p.team === 'Good' || (p.role_assignments || []).some(item => item.team === 'Good')),
        'Good'
    );
    renderPlayers(
        document.getElementById('game-detail-evil-body'),
        (game.players || []).filter(p => p.team === 'Evil' || (p.role_assignments || []).some(item => item.team === 'Evil')),
        'Evil'
    );

    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

function closeGameDetail() {
    const modal = document.getElementById('game-detail-modal');
    if (modal) {
        modal.classList.remove('active');
        document.body.style.overflow = '';
    }
}

function closeScriptDetail() {
    const modal = document.getElementById('script-detail-modal');
    if (modal) {
        modal.classList.remove('active');
        document.body.style.overflow = '';
    }
}
