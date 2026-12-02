/**
 * Game Entry Module for Blood on the Clocktower Stats
 * Handles the game submission form and Supabase integration
 */

import {
    validateAccessCode,
    validateAccessCodeWithLevel,
    submitGame,
    updateGame,
    deleteGame,
    getStoredCode,
    storeCode,
    getStoredPermissionLevel,
    storePermissionLevel,
    searchGames as searchGamesApi,
    getGameById,
    fetchScripts,
    addScript,
    deleteScript
} from './supabase.js?v=chaotic-2026-12-02';

import { initAutocomplete } from './autocomplete.js?v=chaotic-2026-12-02';
import { FABLED, LORICS } from './config.js?v=monsta-2026-11-16';
import { canonicalRoleInput } from './roleTranslations.mjs?v=monsta-2026-11-16';
import { tr } from './i18n.mjs?v=chaotic-2026-12-02';

// Cache for scripts
let scriptsCache = null;

// DOM Elements - Game Entry Modal
let modal, codeStep, formStep, codeInput, verifyBtn, codeError;
let team1Input, team2Input, evilTeamRadios, winnerRadios;
let scriptSelect, storytellerInput, fabledInput, loricsInput, lilMonstaInput, submitBtn, deleteGameBtn, submitError, submitSuccess;
let formTitle, formSubtitle;

// DOM Elements - Game Search Modal
let searchModal, editCodeStep, searchStep, editCodeInput, verifyEditCodeBtn, editCodeError;
let gameSearchInput, searchGamesBtn, searchResults;

// DOM Elements - New Script Modal
let newScriptModal, newScriptName, newScriptCategory, newScriptChaotic, saveNewScriptBtn;
let newScriptError, newScriptSuccess;

// Edit mode state
let editMode = false;
let currentEditGameId = null;
let originalEditGame = null;
let originalEditLines = null;

function linesByPlayerName(...texts) {
    return new Map(texts.flatMap(text => text.split('\n')).map(line => line.trim()).filter(Boolean)
        .map(line => [line.split(/\s+/)[0], line]));
}

/**
 * Initialize the game entry module
 */
export function initGameEntry(onGameAdded, playerNames) {
    // Get DOM elements
    modal = document.getElementById('game-entry-modal');
    codeStep = document.getElementById('code-step');
    formStep = document.getElementById('form-step');
    codeInput = document.getElementById('confirmation-code');
    verifyBtn = document.getElementById('verify-code-btn');
    codeError = document.getElementById('code-error');

    team1Input = document.getElementById('team1-input');
    team2Input = document.getElementById('team2-input');
    evilTeamRadios = document.querySelectorAll('input[name="evil-team"]');
    winnerRadios = document.querySelectorAll('input[name="winner"]');
    scriptSelect = document.getElementById('script-select');
    storytellerInput = document.getElementById('storyteller-input');
    fabledInput = document.getElementById('fabled-input');
    loricsInput = document.getElementById('lorics-input');
    lilMonstaInput = document.getElementById('unassigned-lil-monsta');
    submitBtn = document.getElementById('submit-game-btn');
    deleteGameBtn = document.getElementById('delete-game-btn');
    submitError = document.getElementById('submit-error');
    submitSuccess = document.getElementById('submit-success');
    formTitle = document.getElementById('form-title');
    formSubtitle = document.getElementById('form-subtitle');

    // Game Search Modal elements
    searchModal = document.getElementById('game-search-modal');
    editCodeStep = document.getElementById('edit-code-step');
    searchStep = document.getElementById('search-step');
    editCodeInput = document.getElementById('edit-confirmation-code');
    verifyEditCodeBtn = document.getElementById('verify-edit-code-btn');
    editCodeError = document.getElementById('edit-code-error');
    gameSearchInput = document.getElementById('game-search-input');
    searchGamesBtn = document.getElementById('search-games-btn');
    searchResults = document.getElementById('search-results');

    // New Script Modal elements
    newScriptModal = document.getElementById('new-script-modal');
    newScriptName = document.getElementById('new-script-name');
    newScriptCategory = document.getElementById('new-script-category');
    newScriptChaotic = document.getElementById('new-script-chaotic');
    saveNewScriptBtn = document.getElementById('save-new-script-btn');
    newScriptError = document.getElementById('new-script-error');
    newScriptSuccess = document.getElementById('new-script-success');

    // Store callback
    window._onGameAdded = onGameAdded;

    // Set up event listeners
    setupEventListeners();

    // Check for stored code
    checkStoredCode();

    // Load scripts from database
    loadScripts();

    // Initialize autocomplete on team textareas and storyteller input
    const names = playerNames || [];
    initAutocomplete(team1Input, { playerNames: names, multiline: true });
    initAutocomplete(team2Input, { playerNames: names, multiline: true });
    initAutocomplete(storytellerInput, { playerNames: names, multiline: false });
    initAutocomplete(fabledInput, { multiline: false, commaSeparated: true, candidates: FABLED });
    initAutocomplete(loricsInput, { multiline: false, commaSeparated: true, candidates: LORICS });
}

// Re-export for app.js to call on refresh
export { updatePlayerNames } from './autocomplete.js?v=chaotic-2026-12-02';

/**
 * Load scripts from the database and populate the dropdown
 */
async function loadScripts() {
    try {
        const scripts = await fetchScripts();
        if (scripts && scripts.length > 0) {
            scriptsCache = scripts;

            // Clear existing options and populate with database scripts
            scriptSelect.innerHTML = '';
            scripts.forEach(script => {
                const option = document.createElement('option');
                option.value = script.name;
                option.textContent = script.name;
                scriptSelect.appendChild(option);
            });

            // Add "Add New Script" option at the end
            const addNewOption = document.createElement('option');
            addNewOption.value = '__NEW__';
            addNewOption.textContent = '+ Add New Script...';
            addNewOption.className = 'add-new-option';
            scriptSelect.appendChild(addNewOption);
        }
        // If no scripts from database, keep the hardcoded options
    } catch (error) {
        console.warn('Could not load scripts from database, using defaults:', error);
        // Keep hardcoded options as fallback
    }
}

/**
 * Set up event listeners
 */
function setupEventListeners() {
    // Add Game button
    const addGameBtn = document.getElementById('add-game-btn');
    if (addGameBtn) {
        addGameBtn.addEventListener('click', openModal);
    }

    // Modal close button
    const closeBtn = modal.querySelector('.modal-close');
    if (closeBtn) {
        closeBtn.addEventListener('click', closeModal);
    }

    // Click outside modal to close
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });

    // ESC key to close modals
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (newScriptModal && newScriptModal.classList.contains('active')) {
                closeNewScriptModal();
            } else if (searchModal && searchModal.classList.contains('active')) {
                closeSearchModal();
            } else if (modal.classList.contains('active')) {
                closeModal();
            }
        }
    });

    // Verify code button
    verifyBtn.addEventListener('click', verifyCode);

    // Enter key on code input
    codeInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            verifyCode();
        }
    });

    // Submit game button
    submitBtn.addEventListener('click', submitGameForm);

    // Delete game button
    if (deleteGameBtn) {
        deleteGameBtn.addEventListener('click', confirmDeleteGame);
    }

    // Help toggle button
    const helpToggleBtn = document.getElementById('help-toggle-btn');
    const helpContent = document.getElementById('help-content');
    if (helpToggleBtn && helpContent) {
        helpToggleBtn.addEventListener('click', () => {
            helpToggleBtn.classList.toggle('active');
            helpContent.classList.toggle('show');
        });
    }

    // Edit Game button
    const editGameBtn = document.getElementById('edit-game-btn');
    if (editGameBtn) {
        editGameBtn.addEventListener('click', openSearchModal);
    }

    // Search modal close button
    if (searchModal) {
        const searchCloseBtn = searchModal.querySelector('.modal-close');
        if (searchCloseBtn) {
            searchCloseBtn.addEventListener('click', closeSearchModal);
        }

        // Click outside to close
        searchModal.addEventListener('click', (e) => {
            if (e.target === searchModal) {
                closeSearchModal();
            }
        });
    }

    // Verify edit code button
    if (verifyEditCodeBtn) {
        verifyEditCodeBtn.addEventListener('click', verifyEditCode);
    }

    // Enter key on edit code input
    if (editCodeInput) {
        editCodeInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                verifyEditCode();
            }
        });
    }

    // Search games button
    if (searchGamesBtn) {
        searchGamesBtn.addEventListener('click', performGameSearch);
    }

    // Enter key on search input
    if (gameSearchInput) {
        gameSearchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                performGameSearch();
            }
        });
    }

    // Script select - detect "Add New Script" selection
    if (scriptSelect) {
        scriptSelect.addEventListener('change', () => {
            if (scriptSelect.value === '__NEW__') {
                openNewScriptModal();
                // Reset to first option so user can re-select "Add New" later
                scriptSelect.selectedIndex = 0;
            }
        });
    }

    // New Script Modal event listeners
    if (newScriptModal) {
        const closeBtn = newScriptModal.querySelector('.modal-close');
        if (closeBtn) {
            closeBtn.addEventListener('click', closeNewScriptModal);
        }

        newScriptModal.addEventListener('click', (e) => {
            if (e.target === newScriptModal) {
                closeNewScriptModal();
            }
        });
    }

    if (saveNewScriptBtn) {
        saveNewScriptBtn.addEventListener('click', saveNewScript);
    }

    if (newScriptName) {
        newScriptName.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                saveNewScript();
            }
        });
    }
}

/**
 * Check if user has a stored code and auto-verify
 */
async function checkStoredCode() {
    const storedCode = getStoredCode();
    if (storedCode) {
        const isValid = await validateAccessCode(storedCode);
        if (isValid) {
            showFormStep();
        }
    }
}

/**
 * Open the game entry modal (for adding new games)
 */
function openModal() {
    // Reset to add mode
    resetToAddMode();

    modal.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Check if we already have a valid code
    const storedCode = getStoredCode();
    if (storedCode) {
        showFormStep();
    } else {
        showCodeStep();
    }

    // Clear any previous errors/success messages
    hideError(codeError);
    hideError(submitError);
    hideSuccess(submitSuccess);
}

/**
 * Close the game entry modal
 */
function closeModal() {
    modal.classList.remove('active');
    document.body.style.overflow = '';

    // Reset edit mode if closing
    if (editMode) {
        resetToAddMode();
    }
}

/**
 * Show the code input step
 */
function showCodeStep() {
    codeStep.style.display = 'block';
    formStep.style.display = 'none';
    codeInput.value = '';
    codeInput.focus();
}

/**
 * Show the form step
 */
function showFormStep() {
    codeStep.style.display = 'none';
    formStep.style.display = 'block';
}

/**
 * Verify the confirmation code
 */
async function verifyCode() {
    const code = codeInput.value.trim();

    if (!code) {
        showError(codeError, 'Please enter a code');
        return;
    }

    verifyBtn.disabled = true;
    verifyBtn.textContent = 'Verifying...';

    try {
        const isValid = await validateAccessCode(code);

        if (isValid) {
            storeCode(code);
            hideError(codeError);
            showFormStep();
        } else {
            showError(codeError, 'Invalid code. Please try again.');
        }
    } catch (error) {
        showError(codeError, 'Error verifying code. Please try again.');
        console.error('Code verification error:', error);
    } finally {
        verifyBtn.disabled = false;
        verifyBtn.textContent = 'Verify';
    }
}

/**
 * Parse team input text into player objects
 */
function parseTeamInput(text) {
    const lines = text.trim().split('\n');
    const players = [];

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        const name = trimmed.split(/\s+/, 1)[0];
        let roleText = trimmed.slice(name.length).trim();
        const hint = roleText.match(/\s+((?:good|evil|добро|зло)(?:\s*->\s*(?:good|evil|добро|зло))?)$/i);
        const teamHint = hint ? hint[1].replace(/\s/g, '') : null;
        if (hint) roleText = roleText.slice(0, hint.index).trim();
        const roleStr = roleText.replace(/\s*([+&@])\s*/g, '$1').replace(/\s+/g, '_');

        // A @team suffix records simultaneous role seats for one player,
        // such as Courtier@Good+Goblin@Evil.
        if (roleStr.includes('@')) {
            const roleAssignments = roleStr.split('+').map(item => {
                const separator = item.lastIndexOf('@');
                if (separator < 1) return null;
                const team = normalizeTeam(item.slice(separator + 1));
                if (team !== 'Good' && team !== 'Evil') return null;
                return { role: standardizeRole(item.slice(0, separator)), team };
            });
            if (roleAssignments.some(item => !item || !item.role)) {
                throw new Error(`Invalid simultaneous roles for ${name}. Use Role@Good+Role@Evil.`);
            }
            if (roleAssignments.length) {
                const teams = new Set(roleAssignments.map(item => item.team));
                players.push({
                    name,
                    role: roleAssignments[0].role,
                    roles: [roleAssignments[0].role],
                    roles_in_play: roleAssignments.map(item => item.role),
                    role_assignments: roleAssignments,
                    team: teams.size > 1 ? 'Both' : roleAssignments[0].team,
                    initial_team: teams.size > 1 ? 'Both' : roleAssignments[0].team
                });
                continue;
            }
        }

        // An & separates simultaneous in-play roles; + remains a role history.
        if (roleStr.includes('&')) {
            const rolesInPlay = roleStr.split('&').map(standardizeRole).filter(Boolean);
            if (rolesInPlay.length) {
                players.push({
                    name,
                    role: rolesInPlay[0],
                    roles: [rolesInPlay[0]],
                    roles_in_play: rolesInPlay,
                    initial_team: teamHint && teamHint.includes('->')
                        ? normalizeTeam(teamHint.split('->')[0])
                        : (teamHint ? normalizeTeam(teamHint) : null)
                });
                continue;
            }
        }

        // Process roles (split on +)
        const rawRoles = roleStr ? roleStr.split('+') : [''];
        const roles = rawRoles.map(r => standardizeRole(r));
        const finalRole = roles[roles.length - 1] || '';

        // Process team hint for initial team
        let initialTeam = null;
        if (teamHint) {
            if (teamHint.includes('->')) {
                initialTeam = normalizeTeam(teamHint.split('->')[0]);
            } else {
                initialTeam = normalizeTeam(teamHint);
            }
        }

        players.push({
            name,
            role: finalRole,
            roles,
            initial_team: initialTeam
        });
    }

    return players;
}

/**
 * Standardize a role name
 */
function standardizeRole(role) {
    if (!role) return '';
    const segments = canonicalRoleInput(role).replace(/\s+/g, '_').split('_');
    return segments.map(seg => {
        if (!seg) return seg;
        return seg[0].toUpperCase() + seg.slice(1).toLowerCase();
    }).join('_');
}

/**
 * Capitalize first letter
 */
function capitalize(str) {
    if (!str) return str;
    return str[0].toUpperCase() + str.slice(1).toLowerCase();
}

function normalizeTeam(value) {
    const normalized = String(value || '').toLocaleLowerCase('ru');
    if (normalized === 'добро') return 'Good';
    if (normalized === 'зло') return 'Evil';
    return capitalize(value);
}

/**
 * Parse a comma-separated input into a trimmed array of non-empty strings.
 */
function parseCommaSeparated(text) {
    if (!text || !text.trim()) return [];
    return text.split(',').map(s => s.trim()).filter(s => s.length > 0);
}

/**
 * Submit the game form
 */
async function submitGameForm() {
    // Clear previous messages
    hideError(submitError);
    hideSuccess(submitSuccess);

    // Validate inputs
    const team1Text = team1Input.value.trim();
    const team2Text = team2Input.value.trim();

    if (!team1Text || !team2Text) {
        showError(submitError, 'Please enter players for both teams');
        return;
    }

    const evilTeam = document.querySelector('input[name="evil-team"]:checked');
    const winner = document.querySelector('input[name="winner"]:checked');

    if (!evilTeam || !winner) {
        showError(submitError, 'Please select which team is Evil and which team won');
        return;
    }

    const storyteller = storytellerInput.value.trim();
    if (!storyteller) {
        showError(submitError, 'Please enter the storyteller name');
        return;
    }

    // Parse teams
    let team1Players, team2Players;
    try {
        team1Players = parseTeamInput(team1Text);
        team2Players = parseTeamInput(team2Text);
    } catch (error) {
        showError(submitError, error.message);
        return;
    }

    if (team1Players.length === 0 || team2Players.length === 0) {
        showError(submitError, 'Please enter at least one player per team');
        return;
    }

    const playerNames = new Set();
    for (const player of [...team1Players, ...team2Players]) {
        const key = player.name.toLocaleLowerCase();
        if (playerNames.has(key)) {
            showError(submitError, `Enter ${player.name} only once. For simultaneous seats, use Role@Good+Role@Evil.`);
            return;
        }
        playerNames.add(key);
    }

    // Assign teams based on evil selection
    const evilTeamNum = parseInt(evilTeam.value);
    const team1Team = evilTeamNum === 1 ? 'Evil' : 'Good';
    const team2Team = evilTeamNum === 2 ? 'Evil' : 'Good';

    // Assign team and initial_team to players
    for (const p of team1Players) {
        if (!p.role_assignments) {
            p.team = team1Team;
            if (!p.initial_team) p.initial_team = team1Team;
        }
    }
    for (const p of team2Players) {
        if (!p.role_assignments) {
            p.team = team2Team;
            if (!p.initial_team) p.initial_team = team2Team;
        }
    }

    // Preserve fields that the text editor does not represent when a player's
    // visible entry and team were left unchanged.
    const currentLines = linesByPlayerName(team1Text, team2Text);
    const editedPlayers = [...team1Players, ...team2Players].map(player => {
        const previous = originalEditGame?.players?.find(old => old.name === player.name);
        if (previous && previous.team === player.team &&
            originalEditLines?.get(player.name) === currentLines.get(player.name)) {
            return previous;
        }
        return player;
    });

    // Determine winning team
    const winnerNum = parseInt(winner.value);
    const winningTeam = winnerNum === 1 ? team1Team : team2Team;

    // Parse modifiers
    const fabled = parseCommaSeparated(fabledInput.value);
    const lorics = parseCommaSeparated(loricsInput.value);
    const preserved = { ...(originalEditGame?.modifiers || {}) };
    const unassigned = (preserved.unassigned_roles || []).filter(item => item?.role !== "Lil'_Monsta");
    if (lilMonstaInput.checked) unassigned.push({ role: "Lil'_Monsta", team: 'Evil' });
    if (unassigned.length) preserved.unassigned_roles = unassigned;
    else delete preserved.unassigned_roles;
    if (fabled.length || lorics.length) Object.assign(preserved, { fabled, lorics });
    else { delete preserved.fabled; delete preserved.lorics; }
    const modifiers = Object.keys(preserved).length ? preserved : null;

    // Build game data
    const gameData = {
        players: editedPlayers,
        winning_team: winningTeam,
        game_mode: scriptSelect.value,
        story_teller: storyteller,
        modifiers
    };

    // Submit or Update
    submitBtn.disabled = true;
    submitBtn.textContent = editMode ? 'Updating...' : 'Submitting...';

    try {
        const code = getStoredCode();

        if (editMode && currentEditGameId) {
            // Update existing game
            await updateGame(currentEditGameId, gameData, code);
            showSuccess(submitSuccess, `Game #${currentEditGameId} updated successfully!`);
        } else {
            // Submit new game
            await submitGame(gameData, code);
            showSuccess(submitSuccess, 'Game submitted successfully!');
        }

        // Clear form and reset mode
        clearForm();
        resetToAddMode();

        // Refresh the leaderboard
        if (window._onGameAdded) {
            await window._onGameAdded();
        }

        // Close modal after a delay
        setTimeout(() => {
            closeModal();
            hideSuccess(submitSuccess);
        }, 1500);

    } catch (error) {
        showError(submitError, error.message || 'Failed to submit game. Please try again.');
        console.error('Submit error:', error);
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = editMode ? 'Update Game' : 'Submit Game';
    }
}

/**
 * Clear the form
 */
function clearForm() {
    team1Input.value = '';
    team2Input.value = '';
    evilTeamRadios.forEach(r => r.checked = false);
    winnerRadios.forEach(r => r.checked = false);
    scriptSelect.selectedIndex = 0;
    storytellerInput.value = '';
    fabledInput.value = '';
    loricsInput.value = '';
    lilMonstaInput.checked = false;
}

/**
 * Show error message
 */
function showError(element, message) {
    element.textContent = message;
    element.style.display = 'block';
}

/**
 * Hide error message
 */
function hideError(element) {
    element.style.display = 'none';
}

/**
 * Show success message
 */
function showSuccess(element, message) {
    element.textContent = message;
    element.style.display = 'block';
}

/**
 * Hide success message
 */
function hideSuccess(element) {
    element.style.display = 'none';
}

// ==========================================
// EDIT MODE FUNCTIONS
// ==========================================

/**
 * Open the game search modal
 */
function openSearchModal() {
    searchModal.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Check if we have edit permission stored
    const level = getStoredPermissionLevel();
    if (level === 'edit') {
        showSearchStep();
    } else {
        showEditCodeStep();
    }

    // Clear any previous errors
    if (editCodeError) hideError(editCodeError);
    if (searchResults) searchResults.innerHTML = '';
}

/**
 * Close the game search modal
 */
function closeSearchModal() {
    searchModal.classList.remove('active');
    document.body.style.overflow = '';
}

/**
 * Show the edit code input step
 */
function showEditCodeStep() {
    editCodeStep.style.display = 'block';
    searchStep.style.display = 'none';
    editCodeInput.value = '';
    editCodeInput.focus();
}

/**
 * Show the search step
 */
function showSearchStep() {
    editCodeStep.style.display = 'none';
    searchStep.style.display = 'block';
    gameSearchInput.value = '';
    gameSearchInput.focus();
}

/**
 * Verify the edit confirmation code
 */
async function verifyEditCode() {
    const code = editCodeInput.value.trim();

    if (!code) {
        showError(editCodeError, 'Please enter a code');
        return;
    }

    verifyEditCodeBtn.disabled = true;
    verifyEditCodeBtn.textContent = 'Verifying...';

    try {
        const level = await validateAccessCodeWithLevel(code);

        if (level === 'edit') {
            storeCode(code);
            storePermissionLevel(level);
            hideError(editCodeError);
            showSearchStep();
        } else if (level === 'submit') {
            showError(editCodeError, 'This code only allows adding games, not editing. Use the edit code.');
        } else {
            showError(editCodeError, 'Invalid code. Please try again.');
        }
    } catch (error) {
        showError(editCodeError, 'Error verifying code. Please try again.');
        console.error('Edit code verification error:', error);
    } finally {
        verifyEditCodeBtn.disabled = false;
        verifyEditCodeBtn.textContent = 'Verify';
    }
}

/**
 * Escape HTML to prevent XSS attacks
 */
function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

/**
 * Perform game search (XSS-safe)
 */
async function performGameSearch() {
    const query = gameSearchInput.value.trim();

    if (!query) {
        searchResults.innerHTML = '<div class="no-results">Please enter a search term</div>';
        return;
    }

    searchGamesBtn.disabled = true;
    searchGamesBtn.textContent = 'Searching...';

    try {
        const games = await searchGamesApi(query);

        if (games.length === 0) {
            searchResults.innerHTML = '<div class="no-results">No games found matching your search</div>';
        } else {
            // Clear previous results
            searchResults.innerHTML = '';

            // Build results safely using DOM methods to prevent XSS
            games.forEach(game => {
                const card = document.createElement('div');
                card.className = 'game-result-card';
                card.dataset.gameId = game.game_id;

                const header = document.createElement('div');
                header.className = 'game-result-header';

                const gameIdSpan = document.createElement('span');
                gameIdSpan.className = 'game-result-id';
                gameIdSpan.textContent = `Game #${game.game_id}`;

                const winnerSpan = document.createElement('span');
                winnerSpan.className = `game-result-winner ${(game.winning_team || '').toLowerCase()}`;
                winnerSpan.textContent = `${game.winning_team} Won`;

                header.appendChild(gameIdSpan);
                header.appendChild(winnerSpan);

                const details = document.createElement('div');
                details.className = 'game-result-details';

                const scriptSpan = document.createElement('span');
                scriptSpan.textContent = game.game_mode || 'Unknown Script';

                const stSpan = document.createElement('span');
                stSpan.textContent = `ST: ${(game.story_teller || 'Unknown').replace(/_/g, ' ').replace(/\+/g, ', ')}`;

                const dateSpan = document.createElement('span');
                dateSpan.textContent = game.date ? new Date(game.date).toLocaleDateString() : '';

                details.appendChild(scriptSpan);
                details.appendChild(stSpan);
                details.appendChild(dateSpan);

                card.appendChild(header);
                card.appendChild(details);

                // Add click handler
                card.addEventListener('click', () => {
                    loadGameForEdit(game.game_id);
                });

                searchResults.appendChild(card);
            });
        }
    } catch (error) {
        searchResults.innerHTML = '<div class="no-results">Error searching games. Please try again.</div>';
        console.error('Search error:', error);
    } finally {
        searchGamesBtn.disabled = false;
        searchGamesBtn.textContent = 'Search';
    }
}

/**
 * Load a game for editing
 */
async function loadGameForEdit(gameId) {
    try {
        const game = await getGameById(gameId);

        // Set edit mode
        editMode = true;
        currentEditGameId = gameId;
        originalEditGame = game;

        // Close search modal and open game entry modal
        closeSearchModal();

        // Populate the form
        populateFormWithGame(game);
        originalEditLines = linesByPlayerName(team1Input.value, team2Input.value);

        // Update form title
        formTitle.innerHTML = `Edit Game #${gameId} <span class="edit-mode-badge">EDITING</span>`;
        formSubtitle.textContent = 'Modify the game details below';
        formStep.classList.add('edit-mode');
        submitBtn.textContent = 'Update Game';
        if (deleteGameBtn && getStoredPermissionLevel() === 'edit') {
            deleteGameBtn.style.display = 'inline-block';
        }

        // Show the game entry modal
        modal.classList.add('active');
        document.body.style.overflow = 'hidden';
        codeStep.style.display = 'none';
        formStep.style.display = 'block';

    } catch (error) {
        console.error('Error loading game:', error);
        alert(tr('Failed to load game for editing. Please try again.'));
    }
}

/**
 * Populate the form with existing game data
 */
function populateFormWithGame(game) {
    // Put a mixed-alignment player in one input only; the @team notation
    // carries each simultaneous seat's alignment.
    const bothPlayers = game.players.filter(p => p.team === 'Both');
    const evilPlayers = game.players.filter(p => p.team === 'Evil');
    const goodPlayers = game.players.filter(p => p.team === 'Good');

    // Determine which team is team 1 (Evil team)
    const team1IsEvil = true; // We'll put Evil in Team 1
    const team1Players = [...evilPlayers, ...bothPlayers];
    const team2Players = goodPlayers;

    // Format players for textarea
    team1Input.value = formatPlayersForTextarea(team1Players);
    team2Input.value = formatPlayersForTextarea(team2Players);

    // Set evil team radio (Team 1 = Evil)
    evilTeamRadios.forEach(r => {
        r.checked = r.value === '1';
    });

    // Set winner radio
    const winnerTeamNum = game.winning_team === 'Evil' ? '1' : '2';
    winnerRadios.forEach(r => {
        r.checked = r.value === winnerTeamNum;
    });

    // Set script
    scriptSelect.value = game.game_mode || 'Trouble Brewing';

    // Set storyteller
    storytellerInput.value = game.story_teller || '';

    // Set modifiers
    lilMonstaInput.checked = (game.modifiers?.unassigned_roles || []).some(item => item?.role === "Lil'_Monsta");
    if (game.modifiers) {
        fabledInput.value = (game.modifiers.fabled || []).join(', ');
        loricsInput.value = (game.modifiers.lorics || []).join(', ');
    } else {
        fabledInput.value = '';
        loricsInput.value = '';
    }
}

/**
 * Format players array for textarea display
 */
function formatPlayersForTextarea(players) {
    return players.map(p => {
        let line = p.name;

        if (p.role_assignments && p.role_assignments.length) {
            line += ' ' + p.role_assignments.map(item => item.role + '@' + item.team).join('+');
        } else if (p.roles_in_play && p.roles_in_play.length > 1) {
            line += ' ' + p.roles_in_play.join('&');
        } else if (p.roles && p.roles.length > 0) {
            line += ' ' + p.roles.join('+');
        } else if (p.role) {
            line += ' ' + p.role;
        }

        // Add team hint if initial team differs from final team
        if (p.team !== 'Both' && p.initial_team && p.initial_team !== p.team) {
            line += ' ' + p.initial_team + '->' + p.team;
        }

        return line;
    }).join('\n');
}

/**
 * Reset to add mode (not edit mode)
 */
function resetToAddMode() {
    editMode = false;
    currentEditGameId = null;
    originalEditGame = null;
    originalEditLines = null;
    formTitle.textContent = 'Add New Game';
    formSubtitle.textContent = 'Enter game details below';
    formStep.classList.remove('edit-mode');
    submitBtn.textContent = 'Submit Game';
    if (deleteGameBtn) deleteGameBtn.style.display = 'none';
    clearForm();
}

// ==========================================
// NEW SCRIPT MODAL FUNCTIONS
// ==========================================

/**
 * Open the new script modal
 */
function openNewScriptModal() {
    if (!newScriptModal) return;

    newScriptModal.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Clear previous values and errors
    if (newScriptName) newScriptName.value = '';
    if (newScriptCategory) newScriptCategory.selectedIndex = 0;
    if (newScriptChaotic) {
        newScriptChaotic.checked = false;
        const available = !!scriptsCache?.some(script => Object.hasOwn(script, 'is_chaotic'));
        newScriptChaotic.disabled = !available;
        const note = document.getElementById('chaotic-storage-note');
        if (note) note.hidden = available;
    }
    hideError(newScriptError);
    hideSuccess(newScriptSuccess);

    // Focus on the name input
    if (newScriptName) newScriptName.focus();

    // Render script management list (edit permission only)
    renderScriptManageList();
}

/**
 * Close the new script modal
 */
function closeNewScriptModal() {
    if (!newScriptModal) return;
    newScriptModal.classList.remove('active');
    document.body.style.overflow = '';
}

/**
 * Save the new script to the database
 */
async function saveNewScript() {
    // Clear previous messages
    hideError(newScriptError);
    hideSuccess(newScriptSuccess);

    const name = newScriptName.value.trim();
    const category = newScriptCategory.value;

    if (!name) {
        showError(newScriptError, 'Please enter a script name');
        return;
    }

    // Check if script already exists
    if (scriptsCache && scriptsCache.some(s => s.name.toLowerCase() === name.toLowerCase())) {
        showError(newScriptError, 'A script with this name already exists');
        return;
    }

    // Need any access code to add scripts
    const storedCode = getStoredCode();
    const level = getStoredPermissionLevel();

    if (!storedCode || (level !== 'edit' && level !== 'submit')) {
        showError(newScriptError, 'Access code required. Please enter a code via "Add Game" first.');
        return;
    }

    saveNewScriptBtn.disabled = true;
    saveNewScriptBtn.textContent = 'Saving...';

    try {
        await addScript({ name, category, is_chaotic: !!newScriptChaotic?.checked }, storedCode);

        showSuccess(newScriptSuccess, `Script "${name}" added successfully!`);

        // Reload scripts to update the dropdown
        await loadScripts();
        if (window._onGameAdded) await window._onGameAdded();

        // Select the newly added script
        if (scriptSelect) {
            scriptSelect.value = name;
        }

        // Close modal after a short delay
        setTimeout(() => {
            closeNewScriptModal();
        }, 1000);

    } catch (error) {
        console.error('Error adding script:', error);
        showError(newScriptError, error.message || 'Failed to add script. Please try again.');
    } finally {
        saveNewScriptBtn.disabled = false;
        saveNewScriptBtn.textContent = 'Save Script';
    }
}

// ==========================================
// DELETE GAME
// ==========================================

/**
 * Confirm and delete the current game being edited.
 */
async function confirmDeleteGame() {
    if (!editMode || !currentEditGameId) return;

    const confirmed = window.confirm(tr(`Are you sure you want to delete Game #${currentEditGameId}? This cannot be undone.`));
    if (!confirmed) return;

    hideError(submitError);
    hideSuccess(submitSuccess);

    try {
        const code = getStoredCode();
        await deleteGame(currentEditGameId, code);
        showSuccess(submitSuccess, `Game #${currentEditGameId} deleted.`);

        clearForm();
        resetToAddMode();

        if (window._onGameAdded) {
            await window._onGameAdded();
        }

        setTimeout(() => {
            closeModal();
            hideSuccess(submitSuccess);
        }, 1500);

    } catch (error) {
        showError(submitError, error.message || 'Failed to delete game.');
        console.error('Delete error:', error);
    }
}

// ==========================================
// SCRIPT MANAGEMENT (DELETE)
// ==========================================

/**
 * Render the list of existing scripts with delete buttons (edit permission only).
 */
function renderScriptManageList() {
    const section = document.getElementById('script-manage-section');
    const list = document.getElementById('script-manage-list');
    if (!section || !list) return;

    const level = getStoredPermissionLevel();
    if (level !== 'edit' || !scriptsCache || scriptsCache.length === 0) {
        section.style.display = 'none';
        return;
    }

    section.style.display = 'block';
    list.innerHTML = '';

    for (const script of scriptsCache) {
        const item = document.createElement('div');
        item.className = 'script-manage-item';

        const nameSpan = document.createElement('span');
        nameSpan.textContent = script.name;

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'script-delete-btn';
        deleteBtn.textContent = 'Delete';
        deleteBtn.addEventListener('click', () => confirmDeleteScript(script.name));

        item.appendChild(nameSpan);
        item.appendChild(deleteBtn);
        list.appendChild(item);
    }
}

/**
 * Confirm and delete a script.
 */
async function confirmDeleteScript(scriptName) {
    const confirmed = window.confirm(tr(`Delete script "${scriptName}"? This cannot be undone.`));
    if (!confirmed) return;

    try {
        const code = getStoredCode();
        await deleteScript(scriptName, code);

        // Reload scripts and re-render
        await loadScripts();
        renderScriptManageList();

    } catch (error) {
        console.error('Error deleting script:', error);
        alert(tr(error.message || 'Failed to delete script.'));
    }
}
