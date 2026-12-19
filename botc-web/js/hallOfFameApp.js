/**
 * Hall of Fame page controller — group records & player superlatives.
 */

import { fetchGames, fetchScripts, isDemoMode, isNavigationAbort } from './supabase.js?v=2026-12-19';
import { setScriptCategories } from './config.js?v=2026-12-19';
import { StorytellerAnalytics, extractStorytellers } from './analytics.js?v=2026-12-19';
import { replayGames } from './elo.js?v=2026-12-19';
import { computeHallOfFame } from './advancedStats.mjs?v=2026-12-19';
import { isChaoticScript, getChaoticScriptNames } from './scriptTraits.mjs?v=chaotic-names-2026-12-03';
import SITE_CONFIG from './site-config.js?v=2026-12-13';
import { getLanguage } from './i18n.mjs?v=2026-12-19';

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function formatPlayerProfileHref(playerName) {
    return `players.html?player=${encodeURIComponent(playerName)}`;
}

// State
let allGames = [];
let scriptsForTraits = [];
let currentAnalytics = null;
let currentReplayResult = null;

function ensureReplayResult() {
    if (!currentReplayResult && currentAnalytics) {
        currentReplayResult = replayGames(currentAnalytics.games, allGames);
    }
    return currentReplayResult || { players: {}, gameOdds: new Map() };
}

function getFilteredSourceGames() {
    const excludeChaotic = document.getElementById('exclude-chaotic-hof')?.checked;
    return excludeChaotic
        ? allGames.filter(game => !isChaoticScript(game.game_mode, scriptsForTraits))
        : allGames;
}

function updateLocalizedCopy() {
    const ru = getLanguage() === 'ru';
    const note = document.getElementById('hof-note');
    if (note) {
        note.textContent = ru
            ? 'Рекорды и номинации игроков по выбранным играм. Нажмите на имя игрока, чтобы открыть его полный профиль.'
            : 'Group records and player superlatives across the filtered games. Click any player name to open their full profile.';
    }
    updateChaoticFilterExplanation();
}

function updateChaoticFilterExplanation() {
    const note = document.getElementById('chaotic-hof-note');
    if (!note) return;
    const names = getChaoticScriptNames(scriptsForTraits, allGames.map(game => game.game_mode));
    const excluded = !!document.getElementById('exclude-chaotic-hof')?.checked;
    const ru = getLanguage() === 'ru';
    note.textContent = names.length
        ? (ru
            ? `${excluded ? 'Исключены из статистики и отмечены ✕ в фильтре сценариев рейтинга' : 'Сейчас включены'}: ${names.join(', ')}.`
            : `${excluded ? 'Excluded from analytics and marked ✕ in the leaderboard Script filter' : 'Currently included'}: ${names.join(', ')}.`)
        : (ru ? 'Сценарии пока не отмечены как хаотичные.' : 'No scripts are currently marked as chaotic.');
}

function populateStorytellerDropdown() {
    const select = document.getElementById('storyteller-filter');
    if (!select) return;
    const selected = select.value || 'All';
    const storytellers = extractStorytellers(allGames);
    select.innerHTML = '<option value="All">All Games</option>';

    const frag = document.createDocumentFragment();
    for (const st of storytellers) {
        const option = document.createElement('option');
        option.value = st;
        option.textContent = st.replace(/_/g, ' ');
        frag.appendChild(option);
    }
    select.appendChild(frag);
    select.value = storytellers.includes(selected) ? selected : 'All';
}

function updateSummary() {
    if (!currentAnalytics) return;
    const summary = currentAnalytics.getSummary();
    document.getElementById('summary-games').textContent = `${summary.totalGames} games`;
    document.getElementById('summary-good').textContent = `Good: ${summary.goodPct}%`;
    document.getElementById('summary-evil').textContent = `Evil: ${summary.evilPct}%`;
}

function renderHallOfFame() {
    const grid = document.getElementById('hof-grid');
    const baselineNote = document.getElementById('hof-baseline-note');
    if (!grid || !currentAnalytics) return;

    const minGames = document.getElementById('hof-min-10-games')?.checked ? 10 : 5;
    const { players: eloPlayers, gameOdds } = ensureReplayResult();
    const hof = computeHallOfFame(currentAnalytics.games, eloPlayers, gameOdds, { minGames, podiumSize: 3 });
    const ru = getLanguage() === 'ru';
    const gamesById = new Map(currentAnalytics.games.map(g => [g.game_id, g]));

    if (baselineNote) {
        baselineNote.textContent = ru
            ? `Игроков от ${hof.minGames} игр: ${hof.eligibleCount} · Средняя доля зла: ${hof.groupEvilRate.toFixed(1)}% · Демонов: ${hof.groupDemonRate.toFixed(1)}%`
            : `${hof.eligibleCount} eligible players (${hof.minGames}+ games) · Group avg Evil: ${hof.groupEvilRate.toFixed(1)}% · Demon: ${hof.groupDemonRate.toFixed(1)}%`;
    }

    const fmtSigned = val => `${val >= 0 ? '+' : '−'}${Math.abs(val).toFixed(1)}`;

    const awardMeta = {
        'peak-elo': {
            icon: '👑',
            title: ru ? 'Пиковый рейтинг' : 'All-Time Peak Rating',
            subtitle: ru ? 'Наивысший средний Эло в истории' : 'Highest Avg Elo ever reached',
            formatMain: e => e.value.toFixed(1),
            formatDetail: e => ru ? `Достигнут в игре #${e.gameId}` : `Reached in Game #${e.gameId}`,
            valueClass: '',
        },
        'win-streak': {
            icon: '🔥',
            title: ru ? 'Самая длинная серия побед' : 'Longest Win Streak',
            subtitle: ru ? 'Максимум побед подряд' : 'Most consecutive victories',
            formatMain: e => ru ? `${e.value} В` : `${e.value}W`,
            formatDetail: e => e.active
                ? (ru ? 'Активная серия!' : 'Active streak!')
                : (ru ? `Всего игр: ${e.games}` : `${e.games} games played`),
            valueClass: 'good-text',
        },
        'loss-streak': {
            icon: '💀',
            title: ru ? 'Самая длинная серия поражений' : 'Longest Loss Streak',
            subtitle: ru ? 'Самая тяжёлая полоса невезения' : 'Most consecutive defeats',
            formatMain: e => ru ? `${e.value} П` : `${e.value}L`,
            formatDetail: e => e.active
                ? (ru ? 'Активная серия' : 'Active streak')
                : (ru ? `Всего игр: ${e.games}` : `${e.games} games played`),
            valueClass: 'evil-text',
        },
        'giant-slayer': {
            icon: '⚔️',
            title: ru ? 'Убийца гигантов' : 'Biggest Giant Slayer',
            subtitle: ru ? 'Суммарный Эло за победы аутсайдером' : 'Total Elo gained from upset wins',
            formatMain: e => `+${e.value.toFixed(1)}`,
            formatDetail: e => ru ? `${e.upsetWins} побед аутсайдером` : `${e.upsetWins} upset ${e.upsetWins === 1 ? 'win' : 'wins'}`,
            valueClass: 'upset-odds-cell',
        },
        'good-specialist': {
            icon: '🛡️',
            title: ru ? 'Специалист за добро' : 'Good Specialist',
            subtitle: ru ? 'Наибольший перевес Эло добра над злом' : 'Largest Good Elo − Evil Elo gap',
            formatMain: e => `+${e.value.toFixed(1)}`,
            formatDetail: e => ru
                ? `Добро ${e.goodElo.toFixed(0)} · Зло ${e.evilElo.toFixed(0)}`
                : `Good ${e.goodElo.toFixed(0)} · Evil ${e.evilElo.toFixed(0)}`,
            valueClass: 'good-text',
        },
        'evil-mastermind': {
            icon: '🎭',
            title: ru ? 'Злой гений' : 'Evil Mastermind',
            subtitle: ru ? 'Наибольший перевес Эло зла над добром' : 'Largest Evil Elo − Good Elo gap',
            formatMain: e => `+${e.value.toFixed(1)}`,
            formatDetail: e => ru
                ? `Зло ${e.evilElo.toFixed(0)} · Добро ${e.goodElo.toFixed(0)}`
                : `Evil ${e.evilElo.toFixed(0)} · Good ${e.goodElo.toFixed(0)}`,
            valueClass: 'evil-text',
        },
        'evil-magnet': {
            icon: '😈',
            title: ru ? 'Магнит зла' : 'Evil Magnet',
            subtitle: ru ? 'Чаще всех начинает игру за зло' : 'Highest starting Evil draw rate',
            formatMain: e => `${e.value.toFixed(1)}%`,
            formatDetail: e => ru
                ? `${e.count}/${e.games} (${fmtSigned(e.diff)}% к сред.)`
                : `${e.count}/${e.games} (${fmtSigned(e.diff)}% vs avg)`,
            valueClass: 'evil-text',
        },
        'demon-magnet': {
            icon: '👹',
            title: ru ? 'Магнит Демона' : 'Demon Magnet',
            subtitle: ru ? 'Чаще всех вытягивает жетон Демона' : 'Highest starting Demon draw rate',
            formatMain: e => `${e.value.toFixed(1)}%`,
            formatDetail: e => ru
                ? `${e.count}/${e.games} (${fmtSigned(e.diff)}% к сред.)`
                : `${e.count}/${e.games} (${fmtSigned(e.diff)}% vs avg)`,
            valueClass: 'evil-text',
        },
        'role-collector': {
            icon: '📚',
            title: ru ? 'Коллекционер ролей' : 'Role Collector',
            subtitle: ru ? 'Больше всего уникальных начальных ролей' : 'Most unique starting roles played',
            formatMain: e => String(e.value),
            formatDetail: e => ru ? `За ${e.games} игр` : `Across ${e.games} games`,
            valueClass: '',
        },
        'most-games': {
            icon: '🕰️',
            title: ru ? 'Ветеран города' : 'Most Games Played',
            subtitle: ru ? 'Больше всего записанных партий' : 'Most tracked games played',
            formatMain: e => String(e.value),
            formatDetail: e => ru
                ? `Добро ${e.goodGames} · Зло ${e.evilGames}`
                : `Good ${e.goodGames} · Evil ${e.evilGames}`,
            valueClass: '',
        },
    };

    const frag = document.createDocumentFragment();
    let renderedCount = 0;

    for (const award of hof.awards) {
        const meta = awardMeta[award.id];
        if (!meta || !award.entries.length) continue;
        renderedCount += 1;

        const winner = award.entries[0];
        const runnersUp = award.entries.slice(1);

        const card = document.createElement('article');
        card.className = `hof-card hof-cat-${award.category}`;

        const winnerDisplay = winner.player.replace(/_/g, ' ');
        const hasInspectableGames = Array.isArray(winner.gameIds) && winner.gameIds.length > 0;

        card.innerHTML = `
            <div class="hof-card-head">
                <span class="hof-icon" aria-hidden="true">${meta.icon}</span>
                <div class="hof-titles">
                    <h3>${escapeHtml(meta.title)}</h3>
                    <p>${escapeHtml(meta.subtitle)}</p>
                </div>
            </div>
            <div class="hof-winner">
                <a class="hof-winner-name" href="${formatPlayerProfileHref(winner.player)}">${escapeHtml(winnerDisplay)}</a>
                <div class="hof-winner-metric ${meta.valueClass}">${escapeHtml(meta.formatMain(winner))}</div>
                <div class="hof-winner-detail">${escapeHtml(meta.formatDetail(winner))}</div>
            </div>
        `;

        if (hasInspectableGames) {
            const detailEl = card.querySelector('.hof-winner-detail');
            detailEl.classList.add('hof-clickable-detail');
            detailEl.title = ru ? 'Нажмите, чтобы открыть игры' : 'Click to inspect games';
            detailEl.addEventListener('click', () => {
                const matched = winner.gameIds.map(id => gamesById.get(id)).filter(Boolean);
                showGameHistory(`${winnerDisplay} — ${meta.title}`, `${matched.length} games`, matched);
            });
        } else if (award.id === 'peak-elo' && winner.gameId) {
            const detailEl = card.querySelector('.hof-winner-detail');
            const peakGame = gamesById.get(winner.gameId);
            if (peakGame) {
                detailEl.classList.add('hof-clickable-detail');
                detailEl.title = ru ? 'Нажмите, чтобы открыть игру' : 'Click to inspect game';
                detailEl.addEventListener('click', () => showGameDetail(peakGame));
            }
        }

        if (runnersUp.length) {
            const list = document.createElement('ol');
            list.className = 'hof-runners';
            runnersUp.forEach((entry, idx) => {
                const li = document.createElement('li');
                li.innerHTML = `
                    <span class="hof-rank">#${idx + 2}</span>
                    <a class="hof-runner-name" href="${formatPlayerProfileHref(entry.player)}">${escapeHtml(entry.player.replace(/_/g, ' '))}</a>
                    <span class="hof-runner-value ${meta.valueClass}">${escapeHtml(meta.formatMain(entry))}</span>
                `;
                list.appendChild(li);
            });
            card.appendChild(list);
        }

        frag.appendChild(card);
    }

    if (renderedCount === 0) {
        const empty = document.createElement('p');
        empty.className = 'analytics-empty';
        empty.textContent = ru
            ? `Нет игроков с ${hof.minGames}+ играми в выбранном фильтре.`
            : `No players with ${hof.minGames}+ games match this filter.`;
        frag.appendChild(empty);
    }

    grid.replaceChildren(frag);
}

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

function closeGameHistory() {
    const modal = document.getElementById('script-detail-modal');
    if (modal) {
        modal.classList.remove('active');
        document.body.style.overflow = '';
    }
}

function showGameDetail(game) {
    const modal = document.getElementById('game-detail-modal');
    if (!modal || !game) return;

    document.getElementById('game-detail-title').textContent = `Game #${game.game_id}`;
    document.getElementById('game-detail-script').textContent = game.game_mode || 'Unknown';
    document.getElementById('game-detail-date').textContent = game.date ? new Date(game.date).toLocaleDateString() : '-';
    document.getElementById('game-detail-st').textContent = (game.story_teller || '-').replace(/_/g, ' ').replace(/\+/g, ', ');

    const winnerEl = document.getElementById('game-detail-winner');
    winnerEl.textContent = game.winning_team;
    winnerEl.className = 'stat-value ' + (game.winning_team === 'Good' ? 'good-text' : 'evil-text');

    const oddsEl = document.getElementById('game-detail-odds');
    if (oddsEl) {
        const odds = ensureReplayResult().gameOdds.get(game.game_id);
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
            let nameHtml = `<a class="hof-runner-name" href="${formatPlayerProfileHref(p.name)}">${escapeHtml((p.name || '-').replace(/_/g, ' '))}</a>`;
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

    renderPlayers(document.getElementById('game-detail-good-body'), (game.players || []).filter(p =>
        p.team === 'Good' || (p.role_assignments || []).some(item => item.team === 'Good')), 'Good');
    renderPlayers(document.getElementById('game-detail-evil-body'), (game.players || []).filter(p =>
        p.team === 'Evil' || (p.role_assignments || []).some(item => item.team === 'Evil')), 'Evil');

    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

function closeGameDetail() {
    const modal = document.getElementById('game-detail-modal');
    if (modal) {
        modal.classList.remove('active');
        if (!document.getElementById('script-detail-modal')?.classList.contains('active')) {
            document.body.style.overflow = '';
        }
    }
}

function onFilterChange() {
    const storyteller = document.getElementById('storyteller-filter').value;
    const modifierFilter = document.getElementById('modifier-filter').value;
    const gameTypeFilter = document.getElementById('game-type-filter').value;
    currentAnalytics = new StorytellerAnalytics(getFilteredSourceGames(), storyteller, modifierFilter, gameTypeFilter);
    currentReplayResult = null;
    updateSummary();
    renderHallOfFame();
}

function setupEventListeners() {
    document.getElementById('storyteller-filter')?.addEventListener('change', onFilterChange);
    document.getElementById('modifier-filter')?.addEventListener('change', onFilterChange);
    document.getElementById('game-type-filter')?.addEventListener('change', onFilterChange);
    document.getElementById('exclude-chaotic-hof')?.addEventListener('change', () => {
        updateChaoticFilterExplanation();
        onFilterChange();
    });
    document.getElementById('hof-min-10-games')?.addEventListener('change', renderHallOfFame);

    const historyModal = document.getElementById('script-detail-modal');
    if (historyModal) {
        historyModal.querySelector('.modal-close')?.addEventListener('click', closeGameHistory);
        historyModal.addEventListener('click', e => {
            if (e.target === historyModal) closeGameHistory();
        });
    }

    const detailModal = document.getElementById('game-detail-modal');
    if (detailModal) {
        detailModal.querySelector('.modal-close')?.addEventListener('click', closeGameDetail);
        detailModal.addEventListener('click', e => {
            if (e.target === detailModal) closeGameDetail();
        });
    }

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            if (document.getElementById('game-detail-modal')?.classList.contains('active')) {
                closeGameDetail();
            } else if (document.getElementById('script-detail-modal')?.classList.contains('active')) {
                closeGameHistory();
            }
        }
    });
}

function showContent() {
    document.getElementById('loading').style.display = 'none';
    document.getElementById('error').style.display = 'none';
    document.getElementById('content').style.display = 'block';
}

function showError(message) {
    document.getElementById('loading').style.display = 'none';
    const errorEl = document.getElementById('error');
    errorEl.style.display = 'block';
    const textEl = errorEl.querySelector('.error-text');
    if (textEl) {
        textEl.textContent = message ? `Failed to load data: ${message}` : 'Failed to load data';
    }
    document.getElementById('content').style.display = 'none';
}

async function initHallOfFamePage() {
    try {
        const h1 = document.querySelector('header h1');
        if (h1 && SITE_CONFIG.communityName) {
            h1.textContent = `${SITE_CONFIG.communityName} Hall of Fame`;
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

        populateStorytellerDropdown();
        updateLocalizedCopy();
        setupEventListeners();
        onFilterChange();
        showContent();
    } catch (error) {
        if (isNavigationAbort(error)) return;
        console.error('Failed to initialize Hall of Fame:', error);
        showError(error?.message);
    }
}

window.addEventListener('botc:languagechange', () => {
    updateLocalizedCopy();
    if (currentAnalytics) renderHallOfFame();
});

window.addEventListener('botc:data-refreshed', (e) => {
    const detail = e.detail;
    if (!detail || !currentAnalytics) return;
    const key = detail.key || detail.kind;
    if (key === 'scripts') {
        scriptsForTraits = detail.data;
        setScriptCategories(detail.data);
        updateChaoticFilterExplanation();
    } else if (key === 'games') {
        allGames = detail.data;
        populateStorytellerDropdown();
        updateChaoticFilterExplanation();
    }
    onFilterChange();
});

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHallOfFamePage, { once: true });
} else {
    initHallOfFamePage();
}
