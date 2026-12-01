(() => {
  if (window.__MGG_CORE_INIT__) return;
  window.__MGG_CORE_INIT__ = true;

  const CONSTANTS = {
    ROW_HEIGHT: 26,
    DEFAULT_BRANCH_COL_WIDTH: 96,
    MIN_BRANCH_COL_WIDTH: 46,
    MAX_BRANCH_COL_WIDTH: 340,
    SUB_LANE_STEP: 14,
    COMPACT_LANE_WIDTH: 18,
    COMPACT_PAD_X: 14,

    // Llaves de almacenamiento (v2/v3 aisladas por repo + lectura retrocompatible)
    PARENT_CACHE_PREFIX: 'mgg_parents_cache_v2::',
    PARENT_CACHE_LRU_KEY: 'mgg_parents_cache_lru_v2',
    LEGACY_PARENT_CACHE_KEY: 'mgg_parents_cache_v1',
    REPO_CONFIG_PREFIX: 'mgg_repo_cfg_v3::',
    LEGACY_REPO_CONFIGS_KEY: 'mgg_repo_configs_v2',
    LEGACY_REPO_PREFS_KEY: 'mgg_repo_prefs_v1',
    SAVED_REPOS_STORAGE_KEY: 'mgg_saved_repos_v1',
    REPO_UI_PREFS_STORAGE_KEY: 'mgg_repo_ui_prefs_v1',

    MAX_CACHED_SHAS_PER_REPO: 3000,
    MAX_CACHED_REPOS: 12,
    MAX_NAV_HISTORY: 60,

    TRUNK_PRIORITY: ['main', 'master', 'develop', 'dev'],
    DEFAULT_META_ORDER: ['msg', 'sha', 'author', 'date'],
    DEFAULT_META_WIDTHS: { msg: null, sha: 78, author: 135, date: 132 },
    META_COL_LABELS: {
      msg: 'Commit / Referencias',
      sha: 'Hash',
      author: 'Autor',
      date: 'Fecha'
    },

    MATRIX_PALETTE: [
      '#00ff41', // Matrix Classic Green
      '#00f0ff', // Cyber Cyan
      '#b8ff00', // Acid Lime
      '#00ffa2', // Neon Emerald
      '#ffea00', // Phosphor Yellow
      '#39ff14', // Radioactive Green
      '#00b8ff', // Electric Blue
      '#7fffd4', // Aquamarine
      '#76ff03', // Bright Chartreuse
      '#1de9b6', // Matrix Teal
      '#c6ff00', // Bio Lime
      '#64ffda'  // Soft Cyber Mint
    ],

    RESERVED_PATHS: new Set([
      'settings', 'notifications', 'explore', 'marketplace', 'pulls', 'issues',
      'orgs', 'new', 'login', 'logout', 'signup', 'search', 'topics', 'trending',
      'sponsors', 'features', 'pricing', 'enterprise', 'organizations', 'about',
      'security', 'codespaces', 'stars', 'watching', 'account', 'sessions'
    ])
  };

  const state = {
    repo: null,

    // Globales (compartidas entre repositorios)
    tokens: [],
    activeTokenIndex: 0,
    autoRotate: true,
    anonRateRemaining: null,

    // Gestor de repositorios (global)
    savedRepos: [],             // [{ fullName, owner, repo, group, favorite, lastVisitedAt, addedAt }]
    repoSearch: '',
    repoGroupFilter: 'all',     // 'all' | 'favorites' | 'ungrouped' | '<grupo>'
    repoSort: 'recent_desc',    // 'recent_desc' | 'alpha_asc' | 'alpha_desc' | 'fav_first'
    repoViewMode: 'tree_name',  // 'tree_name' | 'tree_group' | 'tree_group_name' | 'list'
    collapsedRepoFolders: new Set(), // claves `${mode}::${path}`

    // Configuración persistida por repositorio
    hasSavedRepoConfig: false,
    connectionMode: 'auto',     // 'auto' | 'web' | 'api'
    graphLayout: 'columns',     // 'columns' | 'sourcetree'
    arrowMode: 'all',           // 'all' | 'integrations' | 'none'
    branchSort: 'alpha_asc',    // 'alpha_asc' | 'alpha_desc' | 'date_desc' | 'date_asc'
    shortHeaders: true,
    showTags: true,
    commitsPerBranch: 100,

    // Tamaños de paneles redimensionables (por repositorio)
    sidebarWidth: 280,
    tagsHeight: 155,
    tokenDrawerHeight: null,
    repoDrawerHeight: null,
    detailHeight: 290,
    detailLeftWidth: 30,
    detailMsgHeight: 72,
    explorerSidebarWidth: 300,
    diffViewMode: 'split',      // 'split' | 'unified'
    sourceTreeGraphWidth: null,
    customColumnOrder: [],
    columnWidths: {},
    metaColumnOrder: [...CONSTANTS.DEFAULT_META_ORDER],
    metaWidths: { ...CONSTANTS.DEFAULT_META_WIDTHS },
    selectedBranches: new Set(),
    collapsedFolders: new Set(),
    tagsCollapsed: false,

    // Estado en memoria del repositorio activo
    activeSource: 'api',
    branches: [],
    tags: [],                   // [{ name, sha, timestamp }]
    tagsBySha: new Map(),       // sha -> [tagName, ...]
    branchFilter: '',
    orderedCommits: [],
    commitMap: new Map(),
    branchHeadMap: new Map(),
    graphDepthWarning: '',
    revertTargetBySha: new Map(), // revertSha -> { targetSha, rawSha, prNum, targetSubject }
    revertedByMap: new Map(),     // originalSha -> [revertSha, ...]
    recentRevertedShas: new Map(),// sha -> { prNum, url, at } (reverts ejecutados en esta sesión)

    // Selección múltiple y navegación (Inicio / Atrás / Adelante / Limpiar)
    activeSha: null,
    selectedShas: new Set(),
    lastAnchorSha: null,
    navHistory: [],             // [{ key, activeSha, shas: [...] }]
    navIndex: -1,

    // Control de concurrencia y caché
    isLoading: false,
    loadSeq: 0,
    repoLoadSeq: 0,
    parentsCache: new Map(),    // sha -> [parentSha, ...] (puede ser [] para commit raíz)
    isFetchingBranchDates: false,

    // Estado del Explorador de Archivos / Diff / Historial
    explorer: {
      isOpen: false,
      commitSha: null,
      commit: null,
      files: [],
      selectedFileIdx: 0,
      activeTab: 'diff',        // 'diff' | 'history'
      fileFilter: '',
      changeAnchors: [],
      currentChangeIdx: -1,
      commitDiffCache: new Map(), // sha -> { files, stats }
      fileHistoryCache: new Map() // `${sha}::${path}` -> [commits]
    }
  };

  const ui = {
    stickyBtn: null,
    overlay: null
  };

  // Callbacks registrados por content.js y mgg-panels.js para desacoplar módulos
  const callbacks = {
    setStatus: () => {},
    updateRateDisplay: () => {},
    updateControlsUI: () => {},
    loadRepoData: () => {},
    loadSelectedBranchesCommits: () => {},
    switchToRepo: () => {},
    renderBranchSidebar: () => {},
    renderRepoSwitcher: () => {},
    renderRepoManagerList: () => {},
    renderTokenList: () => {},
    renderGraph: () => {},
    recomputeColumnsAndRender: () => {},
    selectAndScrollToSha: () => {},
    applySelection: () => {},
    handleCommitRowClick: () => {},
    showCommitDetails: () => {},
    showSelectionDetails: () => {},
    clearNavigationAndSelection: () => {},
    openBranchContextMenu: () => {},
    openTagContextMenu: () => {},
    openCommitContextMenu: () => {}
  };

  // =====================================================================
  // UTILIDADES GENERALES (PURAS Y SIN DOM)
  // =====================================================================

  function escapeHtml(str) {
    const el = document.createElement('div');
    el.textContent = String(str ?? '');
    const amp = String.fromCharCode(38);
    const dq = String.fromCharCode(34);
    const sq = String.fromCharCode(39);
    return el.innerHTML
      .split(dq).join(amp + 'quot;')
      .split(sq).join(amp + '#39;');
  }

  function escapeRegExp(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function sanitizeToken(raw) {
    return String(raw || '').replace(/[^\x21-\x7E]/g, '').trim();
  }

  function maskToken(val) {
    if (!val) return '';
    if (val.length <= 10) return '••••••';
    return `${val.slice(0, 6)}••••${val.slice(-4)}`;
  }

  function formatResetTime(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function parseTimestamp(dateStr) {
    if (!dateStr) return 0;
    if (typeof dateStr === 'number') return dateStr > 1e12 ? dateStr : dateStr * 1000;
    let d = new Date(dateStr);
    if (Number.isNaN(d.getTime()) && typeof dateStr === 'string') {
      const normalized = dateStr.replace(' ', 'T').replace(/\s+([+-]\d{4})$/, '$1');
      d = new Date(normalized);
    }
    return Number.isNaN(d.getTime()) ? 0 : d.getTime();
  }

  function formatDate(iso) {
    const ts = parseTimestamp(iso);
    if (!ts) return '';
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  }

  function formatShortDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)}`;
  }

  function formatBranchHeaderLabel(branchName) {
    if (!state.shortHeaders) return branchName;
    const str = String(branchName || '');
    const lastSlash = str.lastIndexOf('/');
    if (lastSlash !== -1 && lastSlash < str.length - 1) {
      return str.slice(lastSlash + 1);
    }
    return str;
  }

  function encodeBranchPath(branchName) {
    return String(branchName || '')
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
  }

  function buildCommitsPageUrl(owner, repo, branchName, cursor, filePath = '') {
    let base = `https://github.com/${owner}/${repo}/commits/${encodeBranchPath(branchName)}`;
    if (filePath) {
      base += `/${encodeBranchPath(filePath)}`;
    }
    if (!cursor) return base;
    const clean = String(cursor).trim();
    const parts = clean.split(/[+\s]+/);
    if (parts.length === 2 && /^[0-9a-f]{7,40}$/i.test(parts[0]) && /^\d+$/.test(parts[1])) {
      return `${base}?after=${parts[0]}+${parts[1]}`;
    }
    return `${base}?after=${encodeURIComponent(clean).replace(/%2B/gi, '+')}`;
  }

  function isSubsetSet(subset, superset) {
    if (!subset || !superset) return false;
    for (const item of subset) {
      if (!superset.has(item)) return false;
    }
    return true;
  }

  // =====================================================================
  // ESTADO DE TOKENS (CUOTA Y SAML AISLADO POR ORGANIZACIÓN)
  // =====================================================================

  function isTokenCurrentlyExhausted(tok) {
    if (!tok) return false;
    if (tok.status !== 'exhausted' && tok.remaining !== 0) return false;
    if (tok.resetAt && Date.now() >= tok.resetAt) {
      tok.status = 'unknown';
      tok.remaining = null;
      return false;
    }
    return true;
  }

  function normalizeOrgKey(owner) {
    return String(owner || state.repo?.owner || '').trim().toLowerCase();
  }

  function isTokenSamlBlockedForOwner(tok, owner) {
    if (!tok) return false;
    const orgKey = normalizeOrgKey(owner);
    if (!orgKey) return false;
    if (tok.samlOrgs && typeof tok.samlOrgs === 'object' && tok.samlOrgs[orgKey]) {
      return true;
    }
    return false;
  }

  function getTokenSamlUrlForOwner(tok, owner) {
    if (!tok) return 'https://github.com/settings/tokens';
    const orgKey = normalizeOrgKey(owner);
    if (orgKey && tok.samlOrgs && tok.samlOrgs[orgKey]) {
      return tok.samlOrgs[orgKey];
    }
    return tok.ssoUrl || 'https://github.com/settings/tokens';
  }

  function markTokenSamlForOwner(tok, owner, ssoUrl) {
    if (!tok) return;
    const orgKey = normalizeOrgKey(owner);
    if (!tok.samlOrgs || typeof tok.samlOrgs !== 'object') tok.samlOrgs = {};
    if (orgKey) {
      tok.samlOrgs[orgKey] = ssoUrl || 'https://github.com/settings/tokens';
    }
    tok.ssoUrl = ssoUrl || tok.ssoUrl || 'https://github.com/settings/tokens';
  }

  function clearTokenSamlForOwner(tok, owner) {
    if (!tok) return;
    const orgKey = normalizeOrgKey(owner);
    if (orgKey && tok.samlOrgs && tok.samlOrgs[orgKey]) {
      delete tok.samlOrgs[orgKey];
    }
  }

  // =====================================================================
  // PARSEO DE REPOS, METADATOS, COLORES, TAGS Y NAVEGACIÓN
  // =====================================================================

  function sanitizeMetaOrder(arr) {
    if (!Array.isArray(arr)) return [...CONSTANTS.DEFAULT_META_ORDER];
    const valid = arr.filter((k) => CONSTANTS.DEFAULT_META_ORDER.includes(k));
    const unique = Array.from(new Set(valid));
    for (const k of CONSTANTS.DEFAULT_META_ORDER) {
      if (!unique.includes(k)) unique.push(k);
    }
    return unique;
  }

  function parseGitHubRepo() {
    const parts = window.location.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const [owner, repo] = parts;
    if (CONSTANTS.RESERVED_PATHS.has(owner.toLowerCase())) return null;
    return { owner, repo, fullName: `${owner}/${repo}` };
  }

  function parseRepoInput(raw) {
    const str = String(raw || '').trim();
    if (!str) return null;

    const clean = str
      .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
      .replace(/^github\.com\//i, '')
      .replace(/\.git$/i, '')
      .split(/[?#]/)[0];

    const parts = clean.split('/').map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) return null;

    const owner = parts[0];
    const repo = parts[1];
    if (CONSTANTS.RESERVED_PATHS.has(owner.toLowerCase())) return null;
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return null;

    return { owner, repo, fullName: `${owner}/${repo}` };
  }

  function extractPrNumberFromMessage(message) {
    const subject = String(message || '').split('\n')[0];
    let m = subject.match(/Merge pull request #(\d+)\b/i);
    if (m) return Number(m[1]);
    m = subject.match(/\(#(\d+)\)\s*$/);
    if (m) return Number(m[1]);
    return null;
  }

  function extractRevertInfo(commit) {
    if (!commit) return null;
    const message = String(commit.message || '');
    const subject = String(commit.subject || message.split('\n')[0] || '').trim();

    let rawSha = null;
    let prNum = null;
    let targetSubject = null;

    // 1. Formato nativo de git revert: "This reverts commit <sha>." / "This reverts merge commit <sha>."
    const shaMatch = message.match(/This reverts (?:merge )?commit\s+([0-9a-f]{7,40})\b/i);
    if (shaMatch) rawSha = shaMatch[1].toLowerCase();

    // 2. Formato nativo de GitHub PR Revert: "Reverts owner/repo#123" o rama "revert-123-..."
    const ghRevertPr =
      message.match(/\bReverts\s+[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+#(\d+)\b/i) ||
      subject.match(/\brevert-(\d+)-/i);
    if (ghRevertPr) prNum = Number(ghRevertPr[1]);

    // 3. Título estilo: Revert "mensaje original" (con o sin (#PR) al final)
    const subjMatch = subject.match(/^Revert\s+["“](.+)["”](?:\s*\(#\d+\))?$/i);
    if (subjMatch) {
      targetSubject = subjMatch[1].trim();
      if (!prNum) {
        const innerPr = extractPrNumberFromMessage(targetSubject);
        if (innerPr) prNum = innerPr;
      }
    }

    if (!rawSha && !prNum && !targetSubject) return null;
    return { rawSha, prNum, targetSubject };
  }

  function rebuildRevertRelations() {
    state.revertTargetBySha = new Map();
    state.revertedByMap = new Map();

    const commits = state.orderedCommits || [];
    if (commits.length === 0) return;

    const byLowerSha = new Map();
    const byPrNum = new Map();
    const bySubject = new Map();

    for (const c of commits) {
      byLowerSha.set(c.sha.toLowerCase(), c);
      const subj = String(c.subject || '').trim();
      const cPr = extractPrNumberFromMessage(c.message);
      if (cPr && !/^Revert\b/i.test(subj) && !/\brevert-\d+-/i.test(subj)) {
        if (!byPrNum.has(cPr)) byPrNum.set(cPr, c);
      }
      const normSubj = subj.toLowerCase();
      if (normSubj) {
        if (!bySubject.has(normSubj)) bySubject.set(normSubj, []);
        bySubject.get(normSubj).push(c);
      }
    }

    for (const commit of commits) {
      const info = extractRevertInfo(commit);
      if (!info) continue;

      let target = null;

      // Prioridad 1: SHA exacto o prefijo >= 7 chars
      if (info.rawSha) {
        target = byLowerSha.get(info.rawSha) || null;
        if (!target) {
          for (const [k, c] of byLowerSha.entries()) {
            if (k.startsWith(info.rawSha) && c.sha !== commit.sha) {
              target = c;
              break;
            }
          }
        }
      }

      // Prioridad 2: Número de PR revertido
      if (!target && info.prNum) {
        const candidate = byPrNum.get(info.prNum);
        if (candidate && candidate.sha !== commit.sha) target = candidate;
      }

      // Prioridad 3: Coincidencia exacta o parcial con el subject original
      if (!target && info.targetSubject) {
        const normTarget = info.targetSubject.toLowerCase();
        const exactList = bySubject.get(normTarget) || [];
        target = exactList.find((c) => c.sha !== commit.sha) || null;
        if (!target) {
          const strippedTarget = normTarget.replace(/\s*\(#\d+\)\s*$/, '').trim();
          if (strippedTarget.length >= 6) {
            target =
              commits.find((c) => {
                if (c.sha === commit.sha) return false;
                const s = String(c.subject || '').trim().toLowerCase();
                return s === strippedTarget || s.replace(/\s*\(#\d+\)\s*$/, '').trim() === strippedTarget;
              }) || null;
          }
        }
      }

      state.revertTargetBySha.set(commit.sha, {
        targetSha: target ? target.sha : null,
        rawSha: info.rawSha,
        prNum: info.prNum,
        targetSubject: info.targetSubject || target?.subject || null
      });

      if (target) {
        if (!state.revertedByMap.has(target.sha)) {
          state.revertedByMap.set(target.sha, []);
        }
        const list = state.revertedByMap.get(target.sha);
        if (!list.includes(commit.sha)) list.push(commit.sha);
      }
    }
  }

  function markRecentRevertedSha(sha, prNum = null, url = '') {
    if (!sha) return;
    state.recentRevertedShas.set(sha, { prNum, url, at: Date.now() });
  }

  function getRevertRelationForSha(sha) {
    if (!sha) return { reverts: null, revertedBy: [], recentRevert: null };
    return {
      reverts: state.revertTargetBySha.get(sha) || null,
      revertedBy: state.revertedByMap.get(sha) || [],
      recentRevert: state.recentRevertedShas.get(sha) || null
    };
  }

  function getBranchColor(index) {
    return CONSTANTS.MATRIX_PALETTE[Math.abs(index) % CONSTANTS.MATRIX_PALETTE.length];
  }

  function getBranchWidth(branchName) {
    const w = Number(state.columnWidths[branchName]);
    if (
      !Number.isNaN(w) &&
      w >= CONSTANTS.MIN_BRANCH_COL_WIDTH &&
      w <= CONSTANTS.MAX_BRANCH_COL_WIDTH
    ) {
      return w;
    }
    return CONSTANTS.DEFAULT_BRANCH_COL_WIDTH;
  }

  function rebuildTagsBySha() {
    const map = new Map();
    for (const tag of state.tags) {
      if (!tag?.sha || !tag?.name) continue;
      const key = tag.sha.toLowerCase();
      if (!map.has(key)) map.set(key, []);
      if (!map.get(key).includes(tag.name)) {
        map.get(key).push(tag.name);
      }
    }
    state.tagsBySha = map;
  }

  function getTagsForSha(sha) {
    if (!sha) return [];
    const lower = String(sha).toLowerCase();
    const exact = state.tagsBySha.get(lower);
    if (exact && exact.length > 0) return exact;
    const short7 = lower.slice(0, 7);
    const matched = [];
    for (const [k, names] of state.tagsBySha.entries()) {
      if (k.startsWith(short7) || lower.startsWith(k)) {
        for (const n of names) {
          if (!matched.includes(n)) matched.push(n);
        }
      }
    }
    return matched;
  }

  function resetNavigationAndSelection() {
    state.activeSha = null;
    state.selectedShas.clear();
    state.lastAnchorSha = null;
    state.navHistory = [];
    state.navIndex = -1;
  }

  function pushNavHistory(activeSha, shasArr) {
    const cleanShas = Array.from(new Set((shasArr || []).filter(Boolean)));
    if (!activeSha && cleanShas.length === 0) return;
    const key = `${activeSha || ''}::${[...cleanShas].sort().join(',')}`;

    const current = state.navIndex >= 0 ? state.navHistory[state.navIndex] : null;
    if (current && current.key === key) return;

    if (state.navIndex < state.navHistory.length - 1) {
      state.navHistory = state.navHistory.slice(0, state.navIndex + 1);
    }

    state.navHistory.push({
      key,
      activeSha: activeSha || cleanShas[0] || null,
      shas: cleanShas
    });

    if (state.navHistory.length > CONSTANTS.MAX_NAV_HISTORY) {
      state.navHistory.shift();
    }
    state.navIndex = state.navHistory.length - 1;
  }

  // =====================================================================
  // GESTOR DE REPOSITORIOS (VISITADOS / GUARDADOS / GRUPOS / FAVORITOS)
  // =====================================================================

  function loadSavedRepos() {
    return new Promise((resolve) => {
      chrome.storage.local.get(
        [CONSTANTS.SAVED_REPOS_STORAGE_KEY, CONSTANTS.REPO_UI_PREFS_STORAGE_KEY],
        (res) => {
          const raw = res?.[CONSTANTS.SAVED_REPOS_STORAGE_KEY];
          if (Array.isArray(raw)) {
            state.savedRepos = raw
              .filter((r) => r && r.fullName && r.owner && r.repo)
              .map((r) => ({
                fullName: r.fullName,
                owner: r.owner,
                repo: r.repo,
                group: String(r.group || '').trim(),
                favorite: Boolean(r.favorite),
                lastVisitedAt: Number(r.lastVisitedAt) || 0,
                addedAt: Number(r.addedAt) || Date.now()
              }));
          } else {
            state.savedRepos = [];
          }

          const prefs = res?.[CONSTANTS.REPO_UI_PREFS_STORAGE_KEY];
          if (prefs && typeof prefs === 'object') {
            if (['tree_name', 'tree_group', 'tree_group_name', 'list'].includes(prefs.repoViewMode)) {
              state.repoViewMode = prefs.repoViewMode;
            }
            if (Array.isArray(prefs.collapsedRepoFolders)) {
              state.collapsedRepoFolders = new Set(prefs.collapsedRepoFolders);
            }
          }

          resolve(state.savedRepos);
        }
      );
    });
  }

  function saveSavedRepos() {
    chrome.storage.local.set({ [CONSTANTS.SAVED_REPOS_STORAGE_KEY]: state.savedRepos }, () => {
      void chrome.runtime?.lastError;
    });
  }

  function saveRepoUiPrefs() {
    chrome.storage.local.set(
      {
        [CONSTANTS.REPO_UI_PREFS_STORAGE_KEY]: {
          repoViewMode: state.repoViewMode,
          collapsedRepoFolders: Array.from(state.collapsedRepoFolders)
        }
      },
      () => {
        void chrome.runtime?.lastError;
      }
    );
  }

  function upsertSavedRepo(repoObj, options = {}) {
    if (!repoObj || !repoObj.fullName) return null;
    const keyLower = repoObj.fullName.toLowerCase();
    const now = Date.now();
    let existing = state.savedRepos.find((r) => r.fullName.toLowerCase() === keyLower);

    if (existing) {
      existing.owner = repoObj.owner;
      existing.repo = repoObj.repo;
      existing.fullName = repoObj.fullName;
      if (options.touchVisit !== false) existing.lastVisitedAt = now;
      if (typeof options.group === 'string') existing.group = options.group.trim();
      if (typeof options.favorite === 'boolean') existing.favorite = options.favorite;
    } else {
      existing = {
        fullName: repoObj.fullName,
        owner: repoObj.owner,
        repo: repoObj.repo,
        group: String(options.group || '').trim(),
        favorite: Boolean(options.favorite),
        lastVisitedAt: options.touchVisit !== false ? now : 0,
        addedAt: now
      };
      state.savedRepos.unshift(existing);
    }

    saveSavedRepos();
    return existing;
  }

  function removeSavedRepo(fullName) {
    if (!fullName) return false;
    const keyLower = fullName.toLowerCase();
    const before = state.savedRepos.length;
    state.savedRepos = state.savedRepos.filter((r) => r.fullName.toLowerCase() !== keyLower);
    if (state.savedRepos.length !== before) {
      saveSavedRepos();
      return true;
    }
    return false;
  }

  function toggleRepoFavorite(fullName) {
    const keyLower = String(fullName || '').toLowerCase();
    const item = state.savedRepos.find((r) => r.fullName.toLowerCase() === keyLower);
    if (!item) return false;
    item.favorite = !item.favorite;
    saveSavedRepos();
    return item.favorite;
  }

  function setRepoGroup(fullName, groupName) {
    const keyLower = String(fullName || '').toLowerCase();
    const item = state.savedRepos.find((r) => r.fullName.toLowerCase() === keyLower);
    if (!item) return false;
    item.group = String(groupName || '').trim();
    saveSavedRepos();
    return true;
  }

  function splitCustomGroupSegments(groupStr) {
    return String(groupStr || '')
      .split(/[\\/>]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function splitRepoNameSegments(repoObj) {
    if (!repoObj) return [];
    const owner = String(repoObj.owner || '').trim();
    const repoName = String(repoObj.repo || '').trim();
    const nameParts = repoName
      .split(/[/_\-]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const segments = [];
    if (owner) segments.push(owner);
    if (nameParts.length > 0) segments.push(...nameParts);
    else if (repoName) segments.push(repoName);
    return segments;
  }

  function getRepoGroups() {
    const set = new Set();
    for (const r of state.savedRepos) {
      if (!r.group) continue;
      const parts = splitCustomGroupSegments(r.group);
      if (parts.length === 0) continue;
      let acc = '';
      for (const p of parts) {
        acc = acc ? `${acc}/${p}` : p;
        set.add(acc);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }

  function getFilteredSortedRepos() {
    const q = state.repoSearch.trim().toLowerCase();
    const gf = state.repoGroupFilter;

    const filtered = state.savedRepos.filter((r) => {
      if (gf === 'favorites' && !r.favorite) return false;
      if (gf === 'ungrouped' && r.group) return false;
      if (gf !== 'all' && gf !== 'favorites' && gf !== 'ungrouped') {
        const normGrp = splitCustomGroupSegments(r.group).join('/');
        if (normGrp !== gf && !normGrp.startsWith(`${gf}/`)) return false;
      }

      if (q) {
        const hay = `${r.fullName} ${r.group || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sortMode = state.repoSort;
    filtered.sort((a, b) => {
      if (sortMode === 'fav_first') {
        if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
        const diff = (b.lastVisitedAt || 0) - (a.lastVisitedAt || 0);
        if (diff !== 0) return diff;
        return a.fullName.localeCompare(b.fullName, undefined, { sensitivity: 'base' });
      }
      if (sortMode === 'alpha_asc') {
        return a.fullName.localeCompare(b.fullName, undefined, { sensitivity: 'base' });
      }
      if (sortMode === 'alpha_desc') {
        return b.fullName.localeCompare(a.fullName, undefined, { sensitivity: 'base' });
      }
      const diff = (b.lastVisitedAt || b.addedAt || 0) - (a.lastVisitedAt || a.addedAt || 0);
      if (diff !== 0) return diff;
      return a.fullName.localeCompare(b.fullName, undefined, { sensitivity: 'base' });
    });

    return filtered;
  }

  function buildRepoTree(repos, mode = state.repoViewMode) {
    const root = {
      type: 'folder',
      name: '',
      key: '',
      kind: 'root',
      folders: new Map(),
      repos: []
    };

    const ensureFolder = (parentNode, segName, segKind) => {
      const lookupKey = `${segKind}::${segName.toLowerCase()}`;
      if (!parentNode.folders.has(lookupKey)) {
        const fullKey = parentNode.key ? `${parentNode.key}/${segName}` : `${mode}::${segName}`;
        parentNode.folders.set(lookupKey, {
          type: 'folder',
          name: segName,
          key: fullKey,
          kind: segKind,
          folders: new Map(),
          repos: []
        });
      }
      return parentNode.folders.get(lookupKey);
    };

    for (const repoObj of repos) {
      if (mode === 'tree_group') {
        const grpSegs = splitCustomGroupSegments(repoObj.group);
        const folders = grpSegs.length > 0 ? grpSegs : ['Sin grupo'];
        let curr = root;
        for (const seg of folders) {
          curr = ensureFolder(curr, seg, grpSegs.length > 0 ? 'group' : 'ungrouped');
        }
        curr.repos.push({
          leafName: repoObj.fullName,
          showFullSublabel: false,
          repo: repoObj
        });
      } else if (mode === 'tree_group_name') {
        const grpSegs = splitCustomGroupSegments(repoObj.group);
        const grpFolders = grpSegs.length > 0 ? grpSegs : ['Sin grupo'];
        let curr = root;
        for (const seg of grpFolders) {
          curr = ensureFolder(curr, seg, grpSegs.length > 0 ? 'group' : 'ungrouped');
        }
        const nameSegs = splitRepoNameSegments(repoObj);
        for (let i = 0; i < nameSegs.length - 1; i++) {
          curr = ensureFolder(curr, nameSegs[i], i === 0 ? 'owner' : 'segment');
        }
        curr.repos.push({
          leafName: nameSegs[nameSegs.length - 1] || repoObj.repo || repoObj.fullName,
          showFullSublabel: nameSegs.length > 1,
          repo: repoObj
        });
      } else {
        // 'tree_name': A/B_C-D -> A -> B -> C -> D
        const nameSegs = splitRepoNameSegments(repoObj);
        let curr = root;
        for (let i = 0; i < nameSegs.length - 1; i++) {
          curr = ensureFolder(curr, nameSegs[i], i === 0 ? 'owner' : 'segment');
        }
        curr.repos.push({
          leafName: nameSegs[nameSegs.length - 1] || repoObj.repo || repoObj.fullName,
          showFullSublabel: nameSegs.length > 1,
          repo: repoObj
        });
      }
    }

    const currentFullLower = (state.repo?.fullName || '').toLowerCase();
    const sortMode = state.repoSort;

    function finalizeRepoNode(node) {
      const allRepos = [];
      let maxTs = 0;
      let hasFavorite = false;
      let hasActive = false;

      const folderList = Array.from(node.folders.values());
      for (const f of folderList) {
        finalizeRepoNode(f);
        allRepos.push(...f.allRepos);
        if (f.maxTs > maxTs) maxTs = f.maxTs;
        if (f.hasFavorite) hasFavorite = true;
        if (f.hasActive) hasActive = true;
      }

      for (const item of node.repos) {
        const r = item.repo;
        allRepos.push(r);
        const ts = r.lastVisitedAt || r.addedAt || 0;
        if (ts > maxTs) maxTs = ts;
        if (r.favorite) hasFavorite = true;
        if (r.fullName.toLowerCase() === currentFullLower) hasActive = true;
      }

      folderList.sort((a, b) => {
        // En modos por grupo, "Sin grupo" siempre queda al final
        if (a.kind === 'ungrouped' && b.kind !== 'ungrouped') return 1;
        if (b.kind === 'ungrouped' && a.kind !== 'ungrouped') return -1;

        if (sortMode === 'fav_first') {
          if (a.hasFavorite !== b.hasFavorite) return a.hasFavorite ? -1 : 1;
          const diff = (b.maxTs || 0) - (a.maxTs || 0);
          if (diff !== 0) return diff;
          return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        }
        if (sortMode === 'alpha_desc') {
          return b.name.localeCompare(a.name, undefined, { numeric: true, sensitivity: 'base' });
        }
        if (sortMode === 'recent_desc') {
          const diff = (b.maxTs || 0) - (a.maxTs || 0);
          if (diff !== 0) return diff;
          return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        }
        return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      });

      node.sortedFolders = folderList;
      node.allRepos = allRepos;
      node.maxTs = maxTs;
      node.hasFavorite = hasFavorite;
      node.hasActive = hasActive;
    }

    finalizeRepoNode(root);
    return root;
  }

  // =====================================================================
  // ORDEN Y ÁRBOL DE RAMAS (LECTURA PURA SIN MUTAR customColumnOrder)
  // =====================================================================

  function compareBranchesBySort(a, b) {
    const mode = state.branchSort;
    if (mode === 'alpha_asc') {
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    }
    if (mode === 'alpha_desc') {
      return b.name.localeCompare(a.name, undefined, { numeric: true, sensitivity: 'base' });
    }
    if (mode === 'date_desc') {
      const diff = (b.timestamp || 0) - (a.timestamp || 0);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    }
    if (mode === 'date_asc') {
      const ta = a.timestamp || Number.MAX_SAFE_INTEGER;
      const tb = b.timestamp || Number.MAX_SAFE_INTEGER;
      if (ta !== tb) return ta - tb;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    }
    return a.name.localeCompare(b.name);
  }

  function getOrderedSelectedBranches() {
    const priority = CONSTANTS.TRUNK_PRIORITY;
    const branchByName = new Map(state.branches.map((b) => [b.name, b]));
    const selectedArr = Array.from(state.selectedBranches);

    const orderIdx = new Map();
    state.customColumnOrder.forEach((name, idx) => orderIdx.set(name, idx));

    const existingOrdered = [];
    const newlyAdded = [];

    for (const name of selectedArr) {
      if (orderIdx.has(name)) existingOrdered.push(name);
      else newlyAdded.push(name);
    }

    existingOrdered.sort((a, b) => orderIdx.get(a) - orderIdx.get(b));

    newlyAdded.sort((a, b) => {
      const ia = priority.indexOf(a.toLowerCase());
      const ib = priority.indexOf(b.toLowerCase());
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      const ba = branchByName.get(a) || { name: a, timestamp: 0 };
      const bb = branchByName.get(b) || { name: b, timestamp: 0 };
      return compareBranchesBySort(ba, bb);
    });

    return [...existingOrdered, ...newlyAdded];
  }

  function buildBranchTree(branches) {
    const root = { type: 'folder', name: '', fullPrefix: '', folders: new Map(), branches: [] };

    for (const branch of branches) {
      const parts = branch.name.split('/');
      let curr = root;
      let prefixAcc = '';

      for (let i = 0; i < parts.length - 1; i++) {
        const seg = parts[i];
        prefixAcc = prefixAcc ? `${prefixAcc}/${seg}` : seg;
        if (!curr.folders.has(seg)) {
          curr.folders.set(seg, {
            type: 'folder',
            name: seg,
            fullPrefix: `${prefixAcc}/`,
            folders: new Map(),
            branches: []
          });
        }
        curr = curr.folders.get(seg);
      }

      curr.branches.push({ type: 'branch', leafName: parts[parts.length - 1], branch });
    }

    function finalizeNode(node) {
      const allDescendants = [];
      let maxTs = 0;
      let minTs = Number.MAX_SAFE_INTEGER;

      const folderList = Array.from(node.folders.values());
      for (const f of folderList) {
        finalizeNode(f);
        allDescendants.push(...f.allBranches);
        if (f.maxTs > maxTs) maxTs = f.maxTs;
        if (f.minTs < minTs) minTs = f.minTs;
      }

      node.branches.sort((a, b) => compareBranchesBySort(a.branch, b.branch));

      for (const item of node.branches) {
        allDescendants.push(item.branch);
        const ts = item.branch.timestamp || 0;
        if (ts > maxTs) maxTs = ts;
        if (ts > 0 && ts < minTs) minTs = ts;
      }

      folderList.sort((a, b) => {
        if (state.branchSort === 'alpha_asc') {
          return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        }
        if (state.branchSort === 'alpha_desc') {
          return b.name.localeCompare(a.name, undefined, { numeric: true, sensitivity: 'base' });
        }
        if (state.branchSort === 'date_desc') {
          const diff = (b.maxTs || 0) - (a.maxTs || 0);
          if (diff !== 0) return diff;
          return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        }
        const diff = (a.minTs || Number.MAX_SAFE_INTEGER) - (b.minTs || Number.MAX_SAFE_INTEGER);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      });

      node.sortedFolders = folderList;
      node.allBranches = allDescendants;
      node.maxTs = maxTs;
      node.minTs = minTs;
    }

    finalizeNode(root);
    return root;
  }

  // =====================================================================
  // PERSISTENCIA: TOKENS, CONFIG POR REPO (CON DEBOUNCE) Y CACHÉ LRU
  // =====================================================================

  function loadGlobalTokens() {
    return new Promise((resolve) => {
      chrome.storage.local.get(
        ['mgg_github_tokens', 'mgg_active_token_idx', 'mgg_auto_rotate', 'mgg_github_token'],
        (res) => {
          let list = Array.isArray(res?.mgg_github_tokens) ? res.mgg_github_tokens : [];

          if (list.length === 0 && res?.mgg_github_token) {
            const clean = sanitizeToken(res.mgg_github_token);
            if (clean) {
              list = [
                {
                  id: `pat_${Date.now()}`,
                  label: 'PAT #1',
                  value: clean,
                  remaining: null,
                  limit: null,
                  resetAt: null,
                  status: 'unknown',
                  ssoUrl: null,
                  samlOrgs: {}
                }
              ];
            }
          }

          state.tokens = list.map((tok) => ({
            ...tok,
            status: tok.status === 'saml' ? 'unknown' : tok.status || 'unknown',
            samlOrgs: tok.samlOrgs && typeof tok.samlOrgs === 'object' ? { ...tok.samlOrgs } : {}
          }));

          state.activeTokenIndex =
            typeof res?.mgg_active_token_idx === 'number' &&
            res.mgg_active_token_idx >= 0 &&
            res.mgg_active_token_idx < state.tokens.length
              ? res.mgg_active_token_idx
              : 0;
          state.autoRotate = res?.mgg_auto_rotate !== false;
          saveGlobalTokens();
          resolve();
        }
      );
    });
  }

  function saveGlobalTokens() {
    chrome.storage.local.set(
      {
        mgg_github_tokens: state.tokens,
        mgg_active_token_idx: state.activeTokenIndex,
        mgg_auto_rotate: state.autoRotate
      },
      () => {
        void chrome.runtime?.lastError;
      }
    );
  }

  function resetStateToRepoDefaults() {
    state.hasSavedRepoConfig = false;
    state.connectionMode = 'auto';
    state.graphLayout = 'columns';
    state.arrowMode = 'all';
    state.branchSort = 'alpha_asc';
    state.shortHeaders = true;
    state.showTags = true;
    state.commitsPerBranch = 100;

    state.sidebarWidth = 280;
    state.tagsHeight = 155;
    state.tokenDrawerHeight = null;
    state.repoDrawerHeight = null;
    state.detailHeight = 290;
    state.detailLeftWidth = 30;
    state.detailMsgHeight = 72;
    state.explorerSidebarWidth = 300;
    state.diffViewMode = 'split';
    state.sourceTreeGraphWidth = null;
    state.customColumnOrder = [];
    state.columnWidths = {};
    state.metaColumnOrder = [...CONSTANTS.DEFAULT_META_ORDER];
    state.metaWidths = { ...CONSTANTS.DEFAULT_META_WIDTHS };
    state.selectedBranches = new Set();
    state.collapsedFolders = new Set();
    state.tagsCollapsed = false;
    state.branchFilter = '';
    state.graphDepthWarning = '';
    resetNavigationAndSelection();
  }

  function applyLoadedRepoConfig(cfg) {
    state.hasSavedRepoConfig = true;
    if (['auto', 'web', 'api'].includes(cfg.connectionMode)) {
      state.connectionMode = cfg.connectionMode;
    }
    if (['columns', 'sourcetree'].includes(cfg.graphLayout)) {
      state.graphLayout = cfg.graphLayout;
    }
    if (['all', 'integrations', 'none'].includes(cfg.arrowMode)) {
      state.arrowMode = cfg.arrowMode;
    }
    if (['alpha_asc', 'alpha_desc', 'date_desc', 'date_asc'].includes(cfg.branchSort)) {
      state.branchSort = cfg.branchSort;
    }
    if (typeof cfg.shortHeaders === 'boolean') state.shortHeaders = cfg.shortHeaders;
    if (typeof cfg.showTags === 'boolean') state.showTags = cfg.showTags;
    if (typeof cfg.commitsPerBranch === 'number' && cfg.commitsPerBranch >= 25) {
      state.commitsPerBranch = cfg.commitsPerBranch;
    }
    if (typeof cfg.sidebarWidth === 'number' && cfg.sidebarWidth >= 180) {
      state.sidebarWidth = Math.min(820, cfg.sidebarWidth);
    }
    if (typeof cfg.tagsHeight === 'number' && cfg.tagsHeight >= 36) {
      state.tagsHeight = Math.min(600, cfg.tagsHeight);
    }
    if (typeof cfg.tokenDrawerHeight === 'number' && cfg.tokenDrawerHeight >= 110) {
      state.tokenDrawerHeight = Math.min(550, cfg.tokenDrawerHeight);
    }
    if (typeof cfg.repoDrawerHeight === 'number' && cfg.repoDrawerHeight >= 140) {
      state.repoDrawerHeight = Math.min(600, cfg.repoDrawerHeight);
    }
    if (typeof cfg.detailHeight === 'number' && cfg.detailHeight >= 150) {
      state.detailHeight = Math.min(720, cfg.detailHeight);
    }
    if (
      typeof cfg.detailLeftWidth === 'number' &&
      cfg.detailLeftWidth >= 15 &&
      cfg.detailLeftWidth <= 75
    ) {
      state.detailLeftWidth = cfg.detailLeftWidth;
    }
    if (typeof cfg.detailMsgHeight === 'number' && cfg.detailMsgHeight >= 34) {
      state.detailMsgHeight = Math.min(400, cfg.detailMsgHeight);
    }
    if (typeof cfg.explorerSidebarWidth === 'number' && cfg.explorerSidebarWidth >= 180) {
      state.explorerSidebarWidth = Math.min(820, cfg.explorerSidebarWidth);
    }
    if (['split', 'unified'].includes(cfg.diffViewMode)) {
      state.diffViewMode = cfg.diffViewMode;
    }
    if (typeof cfg.sourceTreeGraphWidth === 'number' && cfg.sourceTreeGraphWidth >= 80) {
      state.sourceTreeGraphWidth = Math.min(600, cfg.sourceTreeGraphWidth);
    }
    if (Array.isArray(cfg.customColumnOrder)) {
      state.customColumnOrder = [...cfg.customColumnOrder];
    }
    if (cfg.columnWidths && typeof cfg.columnWidths === 'object') {
      state.columnWidths = { ...cfg.columnWidths };
    }
    state.metaColumnOrder = sanitizeMetaOrder(cfg.metaColumnOrder);
    if (cfg.metaWidths && typeof cfg.metaWidths === 'object') {
      state.metaWidths = {
        msg:
          typeof cfg.metaWidths.msg === 'number' && cfg.metaWidths.msg >= 140
            ? cfg.metaWidths.msg
            : null,
        sha: Number(cfg.metaWidths.sha) || CONSTANTS.DEFAULT_META_WIDTHS.sha,
        author: Number(cfg.metaWidths.author) || CONSTANTS.DEFAULT_META_WIDTHS.author,
        date: Number(cfg.metaWidths.date) || CONSTANTS.DEFAULT_META_WIDTHS.date
      };
    }
    if (Array.isArray(cfg.selectedBranches)) {
      state.selectedBranches = new Set(cfg.selectedBranches);
    }
    if (Array.isArray(cfg.collapsedFolders)) {
      state.collapsedFolders = new Set(cfg.collapsedFolders);
    }
    if (typeof cfg.tagsCollapsed === 'boolean') {
      state.tagsCollapsed = cfg.tagsCollapsed;
    }
  }

  function loadRepoConfig(repoFullName) {
    return new Promise((resolve) => {
      resetStateToRepoDefaults();
      if (!repoFullName) {
        resolve();
        return;
      }

      const v3Key = `${CONSTANTS.REPO_CONFIG_PREFIX}${repoFullName}`;
      chrome.storage.local.get(
        [v3Key, CONSTANTS.LEGACY_REPO_CONFIGS_KEY, CONSTANTS.LEGACY_REPO_PREFS_KEY],
        (res) => {
          const cfgV3 = res?.[v3Key];
          if (cfgV3 && typeof cfgV3 === 'object') {
            applyLoadedRepoConfig(cfgV3);
            resolve();
            return;
          }

          const legacyV2 = res?.[CONSTANTS.LEGACY_REPO_CONFIGS_KEY]?.[repoFullName];
          if (legacyV2 && typeof legacyV2 === 'object') {
            applyLoadedRepoConfig(legacyV2);
            resolve();
            return;
          }

          const legacyV1 = res?.[CONSTANTS.LEGACY_REPO_PREFS_KEY]?.[repoFullName];
          if (legacyV1 && typeof legacyV1 === 'object') {
            if (Array.isArray(legacyV1.columnOrder)) {
              state.customColumnOrder = [...legacyV1.columnOrder];
            }
            if (legacyV1.columnWidths && typeof legacyV1.columnWidths === 'object') {
              state.columnWidths = { ...legacyV1.columnWidths };
            }
          }

          resolve();
        }
      );
    });
  }

  let saveConfigTimer = null;

  function buildCurrentRepoConfigPayload() {
    return {
      connectionMode: state.connectionMode,
      graphLayout: state.graphLayout,
      arrowMode: state.arrowMode,
      branchSort: state.branchSort,
      shortHeaders: state.shortHeaders,
      showTags: state.showTags,
      commitsPerBranch: state.commitsPerBranch,
      sidebarWidth: state.sidebarWidth,
      tagsHeight: state.tagsHeight,
      tokenDrawerHeight: state.tokenDrawerHeight,
      repoDrawerHeight: state.repoDrawerHeight,
      detailHeight: state.detailHeight,
      detailLeftWidth: state.detailLeftWidth,
      detailMsgHeight: state.detailMsgHeight,
      explorerSidebarWidth: state.explorerSidebarWidth,
      diffViewMode: state.diffViewMode,
      sourceTreeGraphWidth: state.sourceTreeGraphWidth,
      customColumnOrder: [...state.customColumnOrder],
      columnWidths: { ...state.columnWidths },
      metaColumnOrder: [...state.metaColumnOrder],
      metaWidths: { ...state.metaWidths },
      selectedBranches: Array.from(state.selectedBranches),
      collapsedFolders: Array.from(state.collapsedFolders),
      tagsCollapsed: state.tagsCollapsed,
      updatedAt: Date.now()
    };
  }

  function saveCurrentRepoConfig(immediate = false) {
    if (!state.repo?.fullName) return;
    const repoKey = state.repo.fullName;
    const storageKey = `${CONSTANTS.REPO_CONFIG_PREFIX}${repoKey}`;
    state.hasSavedRepoConfig = true;

    const flush = () => {
      saveConfigTimer = null;
      const payload = buildCurrentRepoConfigPayload();
      chrome.storage.local.set({ [storageKey]: payload }, () => {
        void chrome.runtime?.lastError;
      });
    };

    if (saveConfigTimer) {
      clearTimeout(saveConfigTimer);
      saveConfigTimer = null;
    }

    if (immediate) {
      flush();
    } else {
      saveConfigTimer = setTimeout(flush, 150);
    }
  }

  function loadRepoParentsCache(repoFullName) {
    return new Promise((resolve) => {
      if (!repoFullName) {
        state.parentsCache = new Map();
        resolve(state.parentsCache);
        return;
      }

      const v2Key = `${CONSTANTS.PARENT_CACHE_PREFIX}${repoFullName}`;
      chrome.storage.local.get([v2Key, CONSTANTS.LEGACY_PARENT_CACHE_KEY], (res) => {
        const repoObj = res?.[v2Key] || res?.[CONSTANTS.LEGACY_PARENT_CACHE_KEY]?.[repoFullName] || {};
        const map = new Map();
        for (const [sha, parents] of Object.entries(repoObj)) {
          if (Array.isArray(parents)) map.set(sha, parents);
        }
        state.parentsCache = map;
        resolve(map);
      });
    });
  }

  function saveRepoParentsCache(repoFullName) {
    if (!repoFullName) return;

    const entries = Array.from(state.parentsCache.entries());
    const trimmed =
      entries.length > CONSTANTS.MAX_CACHED_SHAS_PER_REPO
        ? entries.slice(entries.length - CONSTANTS.MAX_CACHED_SHAS_PER_REPO)
        : entries;

    const repoObj = {};
    for (const [sha, parents] of trimmed) repoObj[sha] = parents;

    const v2Key = `${CONSTANTS.PARENT_CACHE_PREFIX}${repoFullName}`;

    chrome.storage.local.get([CONSTANTS.PARENT_CACHE_LRU_KEY], (res) => {
      const prevLru = Array.isArray(res?.[CONSTANTS.PARENT_CACHE_LRU_KEY])
        ? res[CONSTANTS.PARENT_CACHE_LRU_KEY]
        : [];
      const nextLru = [repoFullName, ...prevLru.filter((name) => name !== repoFullName)];
      const evicted = nextLru.splice(CONSTANTS.MAX_CACHED_REPOS);

      if (evicted.length > 0) {
        const keysToRemove = evicted.map((name) => `${CONSTANTS.PARENT_CACHE_PREFIX}${name}`);
        chrome.storage.local.remove(keysToRemove, () => {
          void chrome.runtime?.lastError;
        });
      }

      chrome.storage.local.set(
        {
          [v2Key]: repoObj,
          [CONSTANTS.PARENT_CACHE_LRU_KEY]: nextLru
        },
        () => {
          if (chrome.runtime?.lastError && nextLru.length > 1) {
            // Si la cuota de storage se llenó, libera el caché más antiguo y reintenta una vez
            const oldest = nextLru.pop();
            chrome.storage.local.remove(`${CONSTANTS.PARENT_CACHE_PREFIX}${oldest}`, () => {
              chrome.storage.local.set(
                {
                  [v2Key]: repoObj,
                  [CONSTANTS.PARENT_CACHE_LRU_KEY]: nextLru
                },
                () => {
                  void chrome.runtime?.lastError;
                }
              );
            });
          }
        }
      );
    });
  }

  window.MGG = Object.assign(window.MGG || {}, {
    CONSTANTS,
    state,
    ui,
    callbacks,
    escapeHtml,
    escapeRegExp,
    sanitizeToken,
    maskToken,
    formatResetTime,
    parseTimestamp,
    formatDate,
    formatShortDate,
    formatBranchHeaderLabel,
    encodeBranchPath,
    buildCommitsPageUrl,
    isSubsetSet,
    isTokenCurrentlyExhausted,
    isTokenSamlBlockedForOwner,
    getTokenSamlUrlForOwner,
    markTokenSamlForOwner,
    clearTokenSamlForOwner,
    sanitizeMetaOrder,
    parseGitHubRepo,
    parseRepoInput,
    extractPrNumberFromMessage,
    extractRevertInfo,
    rebuildRevertRelations,
    markRecentRevertedSha,
    getRevertRelationForSha,
    getBranchColor,
    getBranchWidth,
    rebuildTagsBySha,
    getTagsForSha,
    resetNavigationAndSelection,
    pushNavHistory,
    loadSavedRepos,
    saveSavedRepos,
    saveRepoUiPrefs,
    upsertSavedRepo,
    removeSavedRepo,
    toggleRepoFavorite,
    setRepoGroup,
    splitCustomGroupSegments,
    splitRepoNameSegments,
    getRepoGroups,
    getFilteredSortedRepos,
    buildRepoTree,
    compareBranchesBySort,
    getOrderedSelectedBranches,
    buildBranchTree,
    loadGlobalTokens,
    saveGlobalTokens,
    resetStateToRepoDefaults,
    loadRepoConfig,
    saveCurrentRepoConfig,
    loadRepoParentsCache,
    saveRepoParentsCache
  });
})();
