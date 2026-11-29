(() => {
  if (window.__MATRIX_GIT_GRAPH_INIT__) return;
  window.__MATRIX_GIT_GRAPH_INIT__ = true;

  const MGG = window.MGG;
  const { CONSTANTS, state, ui, callbacks } = MGG;

  // =====================================================================
  // 1. MONTAJE DE INTERFAZ Y SINCRONIZACIÓN DE CONTROLES
  // =====================================================================

  function ensureUI() {
    if (!ui.stickyBtn) {
      ui.stickyBtn = document.createElement('button');
      ui.stickyBtn.id = 'mgg-sticky-btn';
      ui.stickyBtn.type = 'button';
      ui.stickyBtn.innerHTML = '<span>>_</span><span>MATRIX GIT GRAPH</span>';
      ui.stickyBtn.addEventListener('click', openModal);
      document.body.appendChild(ui.stickyBtn);
    }

    if (!ui.overlay) {
      ui.overlay = document.createElement('div');
      ui.overlay.id = 'mgg-overlay';
      ui.overlay.innerHTML = `
        <div id="mgg-modal" role="dialog" aria-modal="true" aria-label="Matrix Git Graph">
          <div class="mgg-header">
            <div class="mgg-title">
              <span>>_ MATRIX // GIT GRAPH v2.5</span>
              <div class="mgg-repo-switcher" title="Cambiar entre repositorios visitados o guardados">
                <select id="mgg-repo-select" class="mgg-repo-select" aria-label="Seleccionar repositorio"></select>
                <button type="button" id="mgg-repo-quick-del" class="mgg-repo-quick-del" title="Eliminar repositorio actual de la lista">✕</button>
              </div>
              <span class="mgg-author-sign">by Ortega Avila, Miguel Angel</span>
            </div>
            <div class="mgg-controls">
              <label class="mgg-toggle-label" title="Oculta prefijos como feature/ en los encabezados de columna">
                <input type="checkbox" id="mgg-short-headers-chk" checked />
                <span>Headers cortos</span>
              </label>
              <label class="mgg-toggle-label" title="Muestra u oculta las etiquetas de Tags sobre los commits">
                <input type="checkbox" id="mgg-show-tags-chk" checked />
                <span>Tags</span>
              </label>
              <select id="mgg-arrows-select" class="mgg-select" title="Flechas del flujo de integraciones">
                <option value="all">Flechas: Todas</option>
                <option value="integrations">Flechas: Integraciones</option>
                <option value="none">Flechas: Ocultas</option>
              </select>
              <select id="mgg-layout-select" class="mgg-select" title="Estilo del grafo">
                <option value="columns">Vista: Columnas</option>
                <option value="sourcetree">Vista: SourceTree</option>
              </select>
              <select id="mgg-mode-select" class="mgg-select" title="Modo de conexión">
                <option value="auto">Modo: AUTO (SAML)</option>
                <option value="web">Modo: Sesión Web (SAML)</option>
                <option value="api">Modo: Solo API (PATs)</option>
              </select>
              <select id="mgg-limit-select" class="mgg-select" title="Commits por rama">
                <option value="50">50 commits/rama</option>
                <option value="100" selected>100 commits/rama</option>
                <option value="200">200 commits/rama</option>
                <option value="500">500 commits/rama</option>
              </select>
              <button type="button" id="mgg-load-more-btn" class="mgg-btn" title="Aumentar profundidad de commits">+50</button>
              <button type="button" id="mgg-create-pr-header-btn" class="mgg-btn mgg-btn-cyan" title="Crear un nuevo Pull Request entre ramas">🔀 Crear PR</button>
              <button type="button" id="mgg-repos-toggle" class="mgg-btn" title="Gestionar, buscar y organizar repositorios">📚 Repos (0)</button>
              <button type="button" id="mgg-tokens-toggle" class="mgg-btn">🔑 PATs (0)</button>
              <button type="button" id="mgg-refresh-btn" class="mgg-btn">↻ Recargar</button>
              <button type="button" id="mgg-close-btn" class="mgg-btn mgg-btn-close">✕ Cerrar</button>
            </div>
          </div>

          <!-- Gestor de Repositorios (Desplegable + Redimensionable) -->
          <div id="mgg-repo-drawer" class="mgg-repo-drawer">
            <div class="mgg-repo-drawer-top">
              <span class="mgg-repo-drawer-title">GESTOR DE REPOSITORIOS VISITADOS Y GUARDADOS</span>
              <span id="mgg-repo-drawer-count" style="font-size:11px; color:#00f0ff;">0 repositorios</span>
            </div>

            <div class="mgg-repo-add-form">
              <input
                type="text"
                id="mgg-add-repo-input"
                class="mgg-input"
                placeholder="Agregar repo: owner/repo o URL de GitHub..."
                style="flex: 1; min-width: 240px;"
              />
              <input
                type="text"
                id="mgg-add-repo-group"
                class="mgg-input"
                placeholder="Grupo opcional (ej. Trabajo, Personal)"
                style="width: 210px;"
              />
              <button type="button" id="mgg-add-repo-btn" class="mgg-btn">+ Agregar Repo</button>
            </div>

            <div class="mgg-repo-toolbar">
              <input
                type="text"
                id="mgg-repo-search"
                class="mgg-input"
                placeholder="Buscar por nombre o grupo..."
                style="flex: 1; min-width: 200px;"
              />
              <select id="mgg-repo-group-filter" class="mgg-select" title="Filtrar por grupo o favoritos">
                <option value="all">Filtro: Todos</option>
                <option value="favorites">Filtro: ★ Favoritos</option>
                <option value="ungrouped">Filtro: Sin grupo</option>
              </select>
              <select id="mgg-repo-sort" class="mgg-select" title="Ordenar repositorios">
                <option value="recent_desc">Orden: Recientes ↓</option>
                <option value="fav_first">Orden: Favoritos primero</option>
                <option value="alpha_asc">Orden: Alfabético (A → Z)</option>
                <option value="alpha_desc">Orden: Alfabético (Z → A)</option>
              </select>
            </div>

            <div id="mgg-repo-list" class="mgg-repo-list"></div>
            <div class="mgg-repo-drawer-resizer" id="mgg-repo-drawer-resizer" title="Arrastra para redimensionar gestor de repos (doble clic restablece)"></div>
          </div>

          <!-- Pool de Tokens PAT -->
          <div id="mgg-token-drawer" class="mgg-token-drawer">
            <div class="mgg-token-drawer-top">
              <span class="mgg-token-drawer-title">POOL DE TOKENS GITHUB (PAT) + SOPORTE SAML SSO</span>
              <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
                <label class="mgg-toggle-label">
                  <input type="checkbox" id="mgg-auto-rotate-chk" checked />
                  <span>Auto-rotar al agotar API (403/429) o error SAML</span>
                </label>
                <button type="button" id="mgg-check-limits-btn" class="mgg-btn mgg-btn-sm">⚡ Verificar cuotas</button>
                <a href="https://github.com/settings/tokens" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sm mgg-btn-sso">Configurar SSO en GitHub ↗</a>
              </div>
            </div>

            <div class="mgg-token-form">
              <input
                type="text"
                id="mgg-new-token-alias"
                class="mgg-input"
                placeholder="Alias (ej. Personal, Trabajo)"
                style="width: 190px;"
              />
              <input
                type="password"
                id="mgg-new-token-value"
                class="mgg-input"
                placeholder="Pega aquí tu GitHub PAT (ghp_... / github_pat_...)"
                style="flex: 1; min-width: 260px;"
              />
              <button type="button" id="mgg-add-token-btn" class="mgg-btn">+ Agregar PAT</button>
            </div>

            <div id="mgg-token-list" class="mgg-token-list"></div>
            <div class="mgg-drawer-resizer" id="mgg-drawer-resizer" title="Arrastra para redimensionar panel de PATs (doble clic restablece)"></div>
          </div>

          <div class="mgg-body">
            <aside class="mgg-sidebar" id="mgg-sidebar">
              <div class="mgg-sidebar-resizer" id="mgg-sidebar-resizer" title="Arrastra para redimensionar panel izquierdo (doble clic restablece)"></div>
              <div class="mgg-sidebar-title">
                <span>RAMAS (TREE)</span>
                <span id="mgg-branch-count">0/0</span>
              </div>

              <div class="mgg-sidebar-row">
                <select id="mgg-branch-sort" class="mgg-select" style="flex:1;" title="Ordenar ramas">
                  <option value="alpha_asc">Orden: Alfabético (A → Z)</option>
                  <option value="alpha_desc">Orden: Alfabético (Z → A)</option>
                  <option value="date_desc">Orden: Fecha (Recientes ↓)</option>
                  <option value="date_asc">Orden: Fecha (Antiguas ↑)</option>
                </select>
              </div>

              <input
                type="text"
                id="mgg-branch-search"
                class="mgg-input"
                placeholder="Filtrar ramas y tags..."
              />

              <div class="mgg-sidebar-row">
                <input
                  type="text"
                  id="mgg-prefix-input"
                  class="mgg-input"
                  placeholder="Ante-texto (ej. feature)"
                  style="flex:1; min-width:0;"
                />
                <button type="button" id="mgg-prefix-add" class="mgg-btn mgg-btn-sm" title="Agregar todas las ramas con este prefijo">+Col</button>
                <button type="button" id="mgg-prefix-del" class="mgg-btn mgg-btn-sm mgg-btn-close" title="Quitar ramas con este prefijo">-Col</button>
              </div>

              <div id="mgg-prefix-chips" class="mgg-prefix-chips"></div>

              <div class="mgg-quick-actions">
                <button type="button" id="mgg-sel-all" class="mgg-btn">Todas</button>
                <button type="button" id="mgg-sel-none" class="mgg-btn">Ninguna</button>
                <button type="button" id="mgg-reset-cols" class="mgg-btn" title="Restablecer orden y anchos de columnas de este repo">↺ Cols</button>
              </div>

              <div id="mgg-branch-list" class="mgg-branch-list"></div>

              <div class="mgg-tags-section" id="mgg-tags-section">
                <div class="mgg-tags-resizer" id="mgg-tags-resizer" title="Arrastra para redimensionar sección de Tags (doble clic restablece)"></div>
                <div class="mgg-tags-header" id="mgg-tags-header" title="Clic para expandir o colapsar Tags">
                  <span id="mgg-tags-title">▾ 🏷 TAGS (0)</span>
                </div>
                <div class="mgg-tags-list" id="mgg-tags-list"></div>
              </div>
            </aside>

            <section class="mgg-main">
              <div class="mgg-status-bar">
                <div class="mgg-status-left">
                  <div class="mgg-nav-bar" title="Navegación de commits (Ctrl+Clic / Shift+Clic para selección múltiple)">
                    <button type="button" id="mgg-nav-home" class="mgg-nav-btn" title="Ir al inicio de la navegación (o al tope del grafo)">⌂</button>
                    <button type="button" id="mgg-nav-back" class="mgg-nav-btn" title="Atrás en el historial de commits" disabled>◀</button>
                    <button type="button" id="mgg-nav-fwd" class="mgg-nav-btn" title="Adelante en el historial de commits" disabled>▶</button>
                    <span id="mgg-nav-counter" class="mgg-nav-counter">0/0</span>
                    <button type="button" id="mgg-nav-clear" class="mgg-nav-btn mgg-nav-clear" title="Limpiar navegación y selección" disabled>✕</button>
                  </div>
                  <span id="mgg-status-text">Listo</span>
                  <span id="mgg-depth-warn" class="mgg-status-warn" style="display:none;"></span>
                </div>
                <span id="mgg-rate-text"></span>
              </div>
              <div id="mgg-graph-scroll" class="mgg-graph-scroll"></div>
              <div id="mgg-detail-panel" class="mgg-detail-panel"></div>
            </section>
          </div>
        </div>
      `;

      document.body.appendChild(ui.overlay);
      MGG.explorer.mount(ui.overlay.querySelector('#mgg-modal'));
      MGG.panels.bindPanelResizers();
      bindModalEvents();
    }
  }

  function syncLimitSelectUI() {
    const sel = ui.overlay?.querySelector('#mgg-limit-select');
    if (!sel) return;
    const valStr = String(state.commitsPerBranch);
    if (!Array.from(sel.options).some((o) => o.value === valStr)) {
      const opt = document.createElement('option');
      opt.value = valStr;
      opt.textContent = `${valStr} commits/rama`;
      sel.appendChild(opt);
    }
    sel.value = valStr;
  }

  function updateRateDisplay() {
    const rateEl = ui.overlay?.querySelector('#mgg-rate-text');
    if (!rateEl) return;

    if (state.activeSource === 'web' || state.connectionMode === 'web') {
      rateEl.innerHTML =
        '<span class="mgg-mode-pill">FUENTE: SESIÓN WEB (SAML SSO / SIN LÍMITE API)</span>';
      return;
    }

    if (state.tokens.length > 0) {
      const active = state.tokens[state.activeTokenIndex];
      const remText =
        active?.remaining !== null && active?.remaining !== undefined
          ? `${active.remaining}/${active.limit || 5000}`
          : 'pendiente';
      rateEl.textContent = `PAT activo: ${active?.label || '-'} (${state.activeTokenIndex + 1}/${
        state.tokens.length
      }) | API Rate: ${remText}`;
    } else {
      const rem =
        state.anonRateRemaining !== null ? `${state.anonRateRemaining}/60` : '60/h máx.';
      rateEl.textContent = `API pública | Rate: ${rem}`;
    }
  }

  function syncDepthWarningUI() {
    const warnEl = ui.overlay?.querySelector('#mgg-depth-warn');
    if (!warnEl) return;
    if (state.graphDepthWarning) {
      warnEl.textContent = state.graphDepthWarning;
      warnEl.style.display = 'inline-flex';
    } else {
      warnEl.textContent = '';
      warnEl.style.display = 'none';
    }
  }

  function setStatus(text) {
    const el = ui.overlay?.querySelector('#mgg-status-text');
    if (el) el.textContent = text;
    syncDepthWarningUI();
    updateRateDisplay();
  }

  function updateControlsUI() {
    if (!ui.overlay) return;
    const toggleBtn = ui.overlay.querySelector('#mgg-tokens-toggle');
    if (toggleBtn) toggleBtn.textContent = `🔑 PATs (${state.tokens.length})`;
    const rotateChk = ui.overlay.querySelector('#mgg-auto-rotate-chk');
    if (rotateChk) rotateChk.checked = state.autoRotate;
    const modeSelect = ui.overlay.querySelector('#mgg-mode-select');
    if (modeSelect) modeSelect.value = state.connectionMode;
    const layoutSelect = ui.overlay.querySelector('#mgg-layout-select');
    if (layoutSelect) layoutSelect.value = state.graphLayout;
    const arrowSelect = ui.overlay.querySelector('#mgg-arrows-select');
    if (arrowSelect) arrowSelect.value = state.arrowMode;
    const sortSelect = ui.overlay.querySelector('#mgg-branch-sort');
    if (sortSelect) sortSelect.value = state.branchSort;
    const shortChk = ui.overlay.querySelector('#mgg-short-headers-chk');
    if (shortChk) shortChk.checked = state.shortHeaders;
    const tagsChk = ui.overlay.querySelector('#mgg-show-tags-chk');
    if (tagsChk) tagsChk.checked = state.showTags;
    const sidebar = ui.overlay.querySelector('#mgg-sidebar');
    if (sidebar) sidebar.style.width = `${state.sidebarWidth}px`;
    const tagsSection = ui.overlay.querySelector('#mgg-tags-section');
    if (tagsSection) tagsSection.style.height = `${state.tagsHeight}px`;
    const drawer = ui.overlay.querySelector('#mgg-token-drawer');
    if (drawer) drawer.style.height = state.tokenDrawerHeight ? `${state.tokenDrawerHeight}px` : '';
    const repoDrawer = ui.overlay.querySelector('#mgg-repo-drawer');
    if (repoDrawer)
      repoDrawer.style.height = state.repoDrawerHeight ? `${state.repoDrawerHeight}px` : '';
    const searchInput = ui.overlay.querySelector('#mgg-branch-search');
    if (searchInput && searchInput.value !== state.branchFilter) {
      searchInput.value = state.branchFilter;
    }
    syncLimitSelectUI();
    syncDepthWarningUI();
    updateRateDisplay();
    updateNavBarUI();
    MGG.panels.renderRepoSwitcher();
    MGG.panels.renderTokenList();
  }

  // =====================================================================
  // 2. NAVEGACIÓN, SELECCIÓN MÚLTIPLE Y MENÚS CONTEXTUALES
  // =====================================================================

  function updateNavBarUI() {
    if (!ui.overlay) return;
    const homeBtn = ui.overlay.querySelector('#mgg-nav-home');
    const backBtn = ui.overlay.querySelector('#mgg-nav-back');
    const fwdBtn = ui.overlay.querySelector('#mgg-nav-fwd');
    const clearBtn = ui.overlay.querySelector('#mgg-nav-clear');
    const counterEl = ui.overlay.querySelector('#mgg-nav-counter');

    const total = state.navHistory.length;
    const idx = state.navIndex;

    if (counterEl)
      counterEl.textContent = total > 0 && idx >= 0 ? `${idx + 1}/${total}` : '0/0';
    if (backBtn) backBtn.disabled = idx <= 0;
    if (fwdBtn) fwdBtn.disabled = idx < 0 || idx >= total - 1;
    if (homeBtn) homeBtn.disabled = total === 0 && state.orderedCommits.length === 0;
    if (clearBtn)
      clearBtn.disabled = total === 0 && state.selectedShas.size === 0 && !state.activeSha;
  }

  function applySelection(shasArr, activeSha, { pushHistory = true, scrollIntoView = false } = {}) {
    const validShas = (shasArr || []).filter((s) => state.commitMap.has(s));
    state.selectedShas = new Set(validShas);

    if (validShas.length === 0) {
      state.activeSha = null;
      MGG.graph.syncRowSelectionClasses();
      MGG.panels.clearDetailState();
      updateNavBarUI();
      return;
    }

    const resolvedActive =
      activeSha && state.selectedShas.has(activeSha) ? activeSha : validShas[0];
    state.activeSha = resolvedActive;

    if (pushHistory) {
      MGG.pushNavHistory(resolvedActive, validShas);
    }

    MGG.graph.syncRowSelectionClasses();
    updateNavBarUI();

    if (scrollIntoView && resolvedActive) {
      const graphScroll = ui.overlay?.querySelector('#mgg-graph-scroll');
      const row = graphScroll?.querySelector(`.mgg-commit-row[data-sha="${resolvedActive}"]`);
      if (row) {
        row.classList.remove('mgg-row-flash');
        void row.offsetWidth;
        row.classList.add('mgg-row-flash');
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }

    MGG.panels.showSelectionDetails();
  }

  function navigateToHistoryIndex(targetIdx) {
    if (targetIdx < 0 || targetIdx >= state.navHistory.length) return;
    state.navIndex = targetIdx;
    const entry = state.navHistory[targetIdx];
    state.lastAnchorSha = entry.activeSha;
    applySelection(entry.shas, entry.activeSha, { pushHistory: false, scrollIntoView: true });
  }

  function navigateHome() {
    if (state.navHistory.length > 0) {
      navigateToHistoryIndex(0);
    } else if (state.orderedCommits.length > 0) {
      const firstSha = state.orderedCommits[0].sha;
      state.lastAnchorSha = firstSha;
      applySelection([firstSha], firstSha, { pushHistory: true, scrollIntoView: true });
    }
  }

  function clearNavigationAndSelection() {
    MGG.resetNavigationAndSelection();
    MGG.panels.clearDetailState();
    MGG.graph.syncRowSelectionClasses();
    updateNavBarUI();
    setStatus('Navegación y selección limpiadas.');
  }

  function handleCommitRowClick(e, sha) {
    const isCtrl = e.ctrlKey || e.metaKey;
    const isShift = e.shiftKey;

    if (isShift && (state.lastAnchorSha || state.activeSha)) {
      const anchor = state.lastAnchorSha || state.activeSha;
      const idxA = state.orderedCommits.findIndex((c) => c.sha === anchor);
      const idxB = state.orderedCommits.findIndex((c) => c.sha === sha);
      if (idxA !== -1 && idxB !== -1) {
        const start = Math.min(idxA, idxB);
        const end = Math.max(idxA, idxB);
        const rangeShas = state.orderedCommits.slice(start, end + 1).map((c) => c.sha);
        const nextSet = isCtrl
          ? new Set([...state.selectedShas, ...rangeShas])
          : new Set(rangeShas);
        applySelection(Array.from(nextSet), sha, { pushHistory: true });
        return;
      }
    }

    if (isCtrl) {
      const nextSet = new Set(state.selectedShas);
      if (nextSet.has(sha)) nextSet.delete(sha);
      else nextSet.add(sha);
      state.lastAnchorSha = sha;
      const nextArr = Array.from(nextSet);
      const nextActive = nextSet.has(sha) ? sha : nextArr[nextArr.length - 1] || null;
      applySelection(nextArr, nextActive, { pushHistory: true });
      return;
    }

    state.lastAnchorSha = sha;
    applySelection([sha], sha, { pushHistory: true });
  }

  function selectAndScrollToSha(sha) {
    if (!sha || !ui.overlay) return false;
    const lower = String(sha).toLowerCase();
    let targetCommit = state.commitMap.get(sha);

    if (!targetCommit) {
      for (const [k, v] of state.commitMap.entries()) {
        if (k.toLowerCase() === lower || k.toLowerCase().startsWith(lower)) {
          targetCommit = v;
          break;
        }
      }
    }

    if (!targetCommit) return false;
    state.lastAnchorSha = targetCommit.sha;
    applySelection([targetCommit.sha], targetCommit.sha, {
      pushHistory: true,
      scrollIntoView: true
    });
    return true;
  }

  function openBranchContextMenu(e, branchName) {
    if (!state.repo || !branchName) return;
    e.preventDefault();
    e.stopPropagation();

    const { owner, repo } = state.repo;
    const isSelected = state.selectedBranches.has(branchName);
    const branchUrl = `https://github.com/${owner}/${repo}/tree/${MGG.encodeBranchPath(
      branchName
    )}`;

    MGG.dialogs.openContextMenu(e.clientX, e.clientY, `Rama: ${branchName}`, [
      {
        icon: isSelected ? '👁‍🗨' : '➕',
        label: isSelected ? 'Ocultar columna del grafo' : 'Mostrar columna en el grafo',
        onClick: () => {
          if (isSelected) state.selectedBranches.delete(branchName);
          else state.selectedBranches.add(branchName);
          MGG.saveCurrentRepoConfig();
          MGG.panels.renderBranchSidebar();
          loadSelectedBranchesCommits();
        }
      },
      { separator: true },
      {
        icon: '🔀',
        label: 'Crear Pull Request desde esta rama (origen)',
        variant: 'cyan',
        onClick: () => MGG.dialogs.openCreatePrDialog({ head: branchName })
      },
      {
        icon: '🎯',
        label: 'Crear Pull Request hacia esta rama (destino)',
        variant: 'cyan',
        onClick: () => MGG.dialogs.openCreatePrDialog({ base: branchName })
      },
      { separator: true },
      {
        icon: '📋',
        label: 'Copiar nombre de la rama',
        onClick: () => {
          navigator.clipboard?.writeText(branchName);
          setStatus(`Nombre copiado: ${branchName}`);
        }
      },
      {
        icon: '↗',
        label: 'Abrir rama en GitHub',
        onClick: () => window.open(branchUrl, '_blank', 'noopener,noreferrer')
      }
    ]);
  }

  function openTagContextMenu(e, tagName, tagSha) {
    if (!state.repo || !tagName) return;
    e.preventDefault();
    e.stopPropagation();

    const { owner, repo } = state.repo;
    const tagUrl = `https://github.com/${owner}/${repo}/releases/tag/${encodeURIComponent(
      tagName
    )}`;

    MGG.dialogs.openContextMenu(e.clientX, e.clientY, `Tag: ${tagName}`, [
      {
        icon: '🎯',
        label: 'Ubicar commit en el grafo',
        disabled: !tagSha,
        onClick: () => {
          if (!selectAndScrollToSha(tagSha)) {
            setStatus(`Tag "${tagName}" fuera del rango actual. Abriendo Explorador...`);
            MGG.explorer.openForCommit(tagSha);
          }
        }
      },
      {
        icon: '📂',
        label: 'Explorar archivos / Diff del tag',
        disabled: !tagSha,
        onClick: () => MGG.explorer.openForCommit(tagSha)
      },
      { separator: true },
      {
        icon: '📋',
        label: 'Copiar nombre del tag',
        onClick: () => {
          navigator.clipboard?.writeText(tagName);
          setStatus(`Tag copiado: ${tagName}`);
        }
      },
      tagSha
        ? {
            icon: '🔑',
            label: `Copiar SHA (${tagSha.slice(0, 7)})`,
            onClick: () => {
              navigator.clipboard?.writeText(tagSha);
              setStatus(`SHA copiado: ${tagSha}`);
            }
          }
        : null,
      {
        icon: '↗',
        label: 'Abrir tag en GitHub',
        onClick: () => window.open(tagUrl, '_blank', 'noopener,noreferrer')
      },
      { separator: true },
      {
        icon: '🗑',
        label: `Eliminar Tag "${tagName}"`,
        variant: 'danger',
        onClick: () => MGG.dialogs.openDeleteTagDialog(tagName, tagSha)
      }
    ]);
  }

  function openCommitContextMenu(e, commit) {
    if (!state.repo || !commit) return;
    e.preventDefault();
    e.stopPropagation();

    const prNum = MGG.extractPrNumberFromMessage(commit.message);
    const suggestedHead =
      commit.headBranches?.[0] || Array.from(commit.branches || [])[0] || '';
    const commitTags = MGG.getTagsForSha(commit.sha);
    const isInSelection = state.selectedShas.has(commit.sha);

    const items = [
      {
        icon: '📂',
        label: 'Explorar archivos / Diff (pantalla completa)',
        onClick: () => MGG.explorer.openForCommit(commit)
      },
      {
        icon: isInSelection && state.selectedShas.size > 1 ? '➖' : '➕',
        label:
          isInSelection && state.selectedShas.size > 1
            ? 'Quitar de la selección múltiple'
            : 'Agregar a la selección múltiple',
        variant: 'cyan',
        onClick: () => {
          const next = new Set(state.selectedShas);
          if (next.has(commit.sha) && next.size > 1) next.delete(commit.sha);
          else next.add(commit.sha);
          state.lastAnchorSha = commit.sha;
          applySelection(Array.from(next), commit.sha, { pushHistory: true });
        }
      },
      {
        icon: '🔀',
        label: suggestedHead ? `Crear Pull Request desde ${suggestedHead}` : 'Crear Pull Request...',
        variant: 'cyan',
        onClick: () => MGG.dialogs.openCreatePrDialog({ head: suggestedHead })
      },
      { separator: true },
      {
        icon: '🏷',
        label: 'Crear Tag en este commit',
        variant: 'warn',
        onClick: () => MGG.dialogs.openCreateTagDialog(commit)
      }
    ];

    for (const tName of commitTags) {
      items.push({
        icon: '🗑',
        label: `Eliminar Tag "${tName}"`,
        variant: 'danger',
        onClick: () => MGG.dialogs.openDeleteTagDialog(tName, commit.sha)
      });
    }

    items.push(
      {
        icon: '↺',
        label: prNum ? `Revertir Pull Request #${prNum}` : 'Pull Request Revert...',
        variant: 'cyan',
        onClick: () => MGG.dialogs.openPrRevertDialog(commit, prNum)
      },
      { separator: true },
      {
        icon: '📋',
        label: `Copiar SHA (${commit.shortSha})`,
        onClick: () => {
          navigator.clipboard?.writeText(commit.sha);
          setStatus(`SHA copiado: ${commit.sha}`);
        }
      },
      {
        icon: '📝',
        label: 'Copiar mensaje del commit',
        onClick: () => {
          navigator.clipboard?.writeText(commit.message);
          setStatus('Mensaje del commit copiado.');
        }
      },
      {
        icon: '↗',
        label: 'Abrir commit en GitHub',
        onClick: () => window.open(commit.htmlUrl, '_blank', 'noopener,noreferrer')
      }
    );

    MGG.dialogs.openContextMenu(
      e.clientX,
      e.clientY,
      `Commit ${commit.shortSha} — ${commit.subject}`,
      items
    );
  }

  // =====================================================================
  // 3. EVENTOS GLOBALES DEL MODAL Y CONTROLES
  // =====================================================================

  function recomputeColumnsAndRender() {
    if (state.commitMap.size > 0) MGG.graph.assignColumnsToCommits(state.orderedCommits);
    syncDepthWarningUI();
    MGG.panels.renderBranchSidebar();
    MGG.graph.renderGraph();
  }

  function bindModalEvents() {
    ui.overlay.addEventListener('click', (e) => {
      if (e.target === ui.overlay) closeModal();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (MGG.dialogs.isContextMenuOpen()) {
          MGG.dialogs.closeContextMenu();
        } else if (MGG.dialogs.isDialogOpen()) {
          MGG.dialogs.closeDialog();
        } else if (MGG.explorer.isOpen()) {
          MGG.explorer.close();
        } else if (ui.overlay && ui.overlay.classList.contains('mgg-open')) {
          closeModal();
        }
        return;
      }

      if (
        ui.overlay &&
        ui.overlay.classList.contains('mgg-open') &&
        !MGG.explorer.isOpen() &&
        !MGG.dialogs.isDialogOpen()
      ) {
        if (e.altKey && e.key === 'ArrowLeft') {
          e.preventDefault();
          navigateToHistoryIndex(state.navIndex - 1);
        } else if (e.altKey && e.key === 'ArrowRight') {
          e.preventDefault();
          navigateToHistoryIndex(state.navIndex + 1);
        }
      }
    });

    // Switcher y Gestor de Repositorios
    ui.overlay.querySelector('#mgg-repo-select').addEventListener('change', (e) => {
      const parsed = MGG.parseRepoInput(e.target.value);
      if (
        parsed &&
        (!state.repo || parsed.fullName.toLowerCase() !== state.repo.fullName.toLowerCase())
      ) {
        switchToRepo(parsed);
      }
    });

    ui.overlay.querySelector('#mgg-repo-quick-del').addEventListener('click', () => {
      if (!state.repo?.fullName) return;
      const target = state.repo.fullName;
      if (MGG.removeSavedRepo(target)) {
        MGG.panels.renderRepoSwitcher();
        MGG.panels.renderRepoManagerList();
        setStatus(`Repositorio "${target}" eliminado de la lista.`);
      }
    });

    ui.overlay.querySelector('#mgg-repos-toggle').addEventListener('click', () => {
      const repoDrawer = ui.overlay.querySelector('#mgg-repo-drawer');
      const tokenDrawer = ui.overlay.querySelector('#mgg-token-drawer');
      const willOpen = !repoDrawer.classList.contains('mgg-open');
      if (willOpen) tokenDrawer.classList.remove('mgg-open');
      repoDrawer.classList.toggle('mgg-open', willOpen);
      if (willOpen) MGG.panels.renderRepoManagerList();
    });

    ui.overlay.querySelector('#mgg-add-repo-btn').addEventListener('click', MGG.panels.addRepoFromForm);
    ui.overlay.querySelector('#mgg-add-repo-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') MGG.panels.addRepoFromForm();
    });
    ui.overlay.querySelector('#mgg-add-repo-group').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') MGG.panels.addRepoFromForm();
    });

    ui.overlay.querySelector('#mgg-repo-search').addEventListener('input', (e) => {
      state.repoSearch = e.target.value;
      MGG.panels.renderRepoManagerList();
    });

    ui.overlay.querySelector('#mgg-repo-group-filter').addEventListener('change', (e) => {
      state.repoGroupFilter = e.target.value;
      MGG.panels.renderRepoManagerList();
    });

    ui.overlay.querySelector('#mgg-repo-sort').addEventListener('change', (e) => {
      state.repoSort = e.target.value;
      MGG.panels.renderRepoManagerList();
    });

    // Navegación
    ui.overlay.querySelector('#mgg-nav-home').addEventListener('click', navigateHome);
    ui.overlay.querySelector('#mgg-nav-back').addEventListener('click', () => {
      navigateToHistoryIndex(state.navIndex - 1);
    });
    ui.overlay.querySelector('#mgg-nav-fwd').addEventListener('click', () => {
      navigateToHistoryIndex(state.navIndex + 1);
    });
    ui.overlay.querySelector('#mgg-nav-clear').addEventListener('click', clearNavigationAndSelection);

    ui.overlay.querySelector('#mgg-close-btn').addEventListener('click', closeModal);

    ui.overlay.querySelector('#mgg-create-pr-header-btn').addEventListener('click', () => {
      const activeCommit = state.activeSha ? state.commitMap.get(state.activeSha) : null;
      const suggestedHead =
        activeCommit?.headBranches?.[0] ||
        (activeCommit && Array.from(activeCommit.branches || [])[0]) ||
        '';
      MGG.dialogs.openCreatePrDialog({ head: suggestedHead });
    });

    ui.overlay.querySelector('#mgg-short-headers-chk').addEventListener('change', (e) => {
      state.shortHeaders = e.target.checked;
      MGG.saveCurrentRepoConfig();
      MGG.graph.renderGraph();
    });

    ui.overlay.querySelector('#mgg-show-tags-chk').addEventListener('change', (e) => {
      state.showTags = e.target.checked;
      MGG.saveCurrentRepoConfig();
      MGG.graph.renderGraph();
    });

    ui.overlay.querySelector('#mgg-arrows-select').addEventListener('change', (e) => {
      state.arrowMode = e.target.value;
      MGG.saveCurrentRepoConfig();
      MGG.graph.renderGraph();
    });

    ui.overlay.querySelector('#mgg-layout-select').addEventListener('change', (e) => {
      state.graphLayout = e.target.value;
      MGG.saveCurrentRepoConfig();
      MGG.graph.renderGraph();
    });

    ui.overlay.querySelector('#mgg-mode-select').addEventListener('change', (e) => {
      state.connectionMode = e.target.value;
      MGG.saveCurrentRepoConfig(true);
      updateRateDisplay();
      loadRepoData();
    });

    ui.overlay.querySelector('#mgg-branch-sort').addEventListener('change', (e) => {
      state.branchSort = e.target.value;
      MGG.saveCurrentRepoConfig();
      MGG.panels.renderBranchSidebar();
      if (state.branchSort.startsWith('date_')) {
        MGG.github.hydrateMissingBranchDatesIfNeeded();
      }
    });

    ui.overlay.querySelector('#mgg-tokens-toggle').addEventListener('click', () => {
      const tokenDrawer = ui.overlay.querySelector('#mgg-token-drawer');
      const repoDrawer = ui.overlay.querySelector('#mgg-repo-drawer');
      const willOpen = !tokenDrawer.classList.contains('mgg-open');
      if (willOpen) repoDrawer.classList.remove('mgg-open');
      tokenDrawer.classList.toggle('mgg-open', willOpen);
      if (willOpen) MGG.panels.renderTokenList();
    });

    ui.overlay.querySelector('#mgg-auto-rotate-chk').addEventListener('change', (e) => {
      state.autoRotate = e.target.checked;
      MGG.saveGlobalTokens();
    });

    ui.overlay
      .querySelector('#mgg-check-limits-btn')
      .addEventListener('click', MGG.github.checkAllTokensRateLimit);
    ui.overlay.querySelector('#mgg-add-token-btn').addEventListener('click', MGG.panels.addNewToken);
    ui.overlay.querySelector('#mgg-new-token-value').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') MGG.panels.addNewToken();
    });

    ui.overlay.querySelector('#mgg-refresh-btn').addEventListener('click', () => {
      state.explorer.commitDiffCache.clear();
      state.explorer.fileHistoryCache.clear();
      loadRepoData();
    });

    ui.overlay.querySelector('#mgg-limit-select').addEventListener('change', (e) => {
      state.commitsPerBranch = Number(e.target.value) || 100;
      MGG.saveCurrentRepoConfig();
      loadSelectedBranchesCommits();
    });

    ui.overlay.querySelector('#mgg-load-more-btn').addEventListener('click', () => {
      if (state.isLoading) return;
      state.commitsPerBranch = Math.min(2000, state.commitsPerBranch + 50);
      syncLimitSelectUI();
      MGG.saveCurrentRepoConfig();
      loadSelectedBranchesCommits();
    });

    ui.overlay.querySelector('#mgg-branch-search').addEventListener('input', (e) => {
      state.branchFilter = e.target.value.toLowerCase();
      MGG.panels.renderBranchSidebar();
    });

    const prefixInput = ui.overlay.querySelector('#mgg-prefix-input');
    ui.overlay.querySelector('#mgg-prefix-add').addEventListener('click', () => {
      MGG.panels.applyPrefixAction(prefixInput.value, true);
    });
    ui.overlay.querySelector('#mgg-prefix-del').addEventListener('click', () => {
      MGG.panels.applyPrefixAction(prefixInput.value, false);
    });
    prefixInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') MGG.panels.applyPrefixAction(prefixInput.value, true);
    });

    ui.overlay.querySelector('#mgg-sel-all').addEventListener('click', () => {
      const visible = state.branches.filter((b) =>
        b.name.toLowerCase().includes(state.branchFilter)
      );
      visible.forEach((b) => state.selectedBranches.add(b.name));
      MGG.saveCurrentRepoConfig();
      MGG.panels.renderBranchSidebar();
      loadSelectedBranchesCommits();
    });

    ui.overlay.querySelector('#mgg-sel-none').addEventListener('click', () => {
      state.loadSeq++;
      state.isLoading = false;
      state.selectedBranches.clear();
      state.orderedCommits = [];
      state.commitMap.clear();
      state.graphDepthWarning = '';
      MGG.saveCurrentRepoConfig();
      MGG.panels.renderBranchSidebar();
      MGG.graph.renderGraph();
      setStatus('Todas las columnas ocultas.');
    });

    ui.overlay.querySelector('#mgg-reset-cols').addEventListener('click', () => {
      state.customColumnOrder = [];
      state.columnWidths = {};
      state.metaColumnOrder = [...CONSTANTS.DEFAULT_META_ORDER];
      state.metaWidths = { ...CONSTANTS.DEFAULT_META_WIDTHS };
      state.sourceTreeGraphWidth = null;
      MGG.saveCurrentRepoConfig();
      recomputeColumnsAndRender();
      setStatus('Orden y anchos de columnas restablecidos para este repositorio.');
    });

    ui.overlay.querySelector('#mgg-tags-header').addEventListener('click', () => {
      state.tagsCollapsed = !state.tagsCollapsed;
      MGG.saveCurrentRepoConfig();
      MGG.panels.renderTagsSidebar();
    });
  }

  // =====================================================================
  // 4. CICLO DE VIDA DEL MODAL Y CARGA DE COMMITS CON CANCELACIÓN
  // =====================================================================

  async function switchToRepo(targetRepoObj) {
    if (!targetRepoObj || !targetRepoObj.fullName) return;
    const repoReqId = ++state.repoLoadSeq;
    state.loadSeq++;

    MGG.dialogs.closeContextMenu();
    MGG.explorer.close();
    MGG.dialogs.closeDialog();

    state.repo = {
      owner: targetRepoObj.owner,
      repo: targetRepoObj.repo,
      fullName: targetRepoObj.fullName
    };

    MGG.upsertSavedRepo(state.repo, { touchVisit: true });

    state.branches = [];
    state.tags = [];
    state.tagsBySha.clear();
    state.orderedCommits = [];
    state.commitMap.clear();
    state.branchHeadMap.clear();
    state.graphDepthWarning = '';
    MGG.resetNavigationAndSelection();
    MGG.panels.clearDetailState();
    state.explorer.commitDiffCache.clear();
    state.explorer.fileHistoryCache.clear();

    await MGG.loadRepoConfig(state.repo.fullName);
    if (repoReqId !== state.repoLoadSeq) return;

    await MGG.loadRepoParentsCache(state.repo.fullName);
    if (repoReqId !== state.repoLoadSeq) return;

    updateControlsUI();
    MGG.panels.renderRepoManagerList();
    await loadRepoData(repoReqId);
  }

  async function openModal() {
    const pageRepo = MGG.parseGitHubRepo();
    ensureUI();

    await Promise.all([MGG.loadGlobalTokens(), MGG.loadSavedRepos()]);

    const targetRepo = pageRepo || state.repo || state.savedRepos[0] || null;
    if (!targetRepo) return;

    const repoChanged = !state.repo || state.repo.fullName !== targetRepo.fullName;
    state.repo = {
      owner: targetRepo.owner,
      repo: targetRepo.repo,
      fullName: targetRepo.fullName
    };

    MGG.upsertSavedRepo(state.repo, { touchVisit: true });
    ui.overlay.classList.add('mgg-open');

    if (repoChanged || state.branches.length === 0) {
      await switchToRepo(state.repo);
    } else {
      updateControlsUI();
      MGG.panels.renderRepoSwitcher();
    }
  }

  function closeModal() {
    MGG.saveCurrentRepoConfig(true);
    MGG.dialogs.closeContextMenu();
    MGG.dialogs.closeDialog();
    MGG.explorer.close();
    ui.overlay?.classList.remove('mgg-open');
  }

  async function loadRepoData(expectedRepoSeq = null) {
    if (!state.repo) return;
    const reqRepoSeq = expectedRepoSeq ?? ++state.repoLoadSeq;
    const commitReqId = ++state.loadSeq;
    const { owner, repo, fullName } = state.repo;

    const graphContainer = ui.overlay?.querySelector('#mgg-graph-scroll');
    if (graphContainer) {
      graphContainer.innerHTML =
        '<div class="mgg-empty-state">Conectando con la Matrix de GitHub...</div>';
    }

    state.graphDepthWarning = '';
    let res = null;

    if (state.connectionMode === 'web') {
      state.activeSource = 'web';
      setStatus(`Cargando ramas y tags vía Sesión Web (SAML) de ${owner}/${repo}...`);
      res = await MGG.github.webFetchBranches(owner, repo);
    } else {
      state.activeSource = 'api';
      setStatus(`Cargando ramas vía API de ${owner}/${repo}...`);
      res = await MGG.github.apiFetchAllBranches(owner, repo);

      if (reqRepoSeq !== state.repoLoadSeq || state.repo?.fullName !== fullName) return;

      if ((!res || !res.ok) && state.connectionMode === 'auto') {
        const reason = res?.isSaml
          ? 'SAML SSO requerido en PAT'
          : `API HTTP ${res?.status || 'red'}`;
        setStatus(`${reason}. Cambiando automáticamente a Sesión Web (SAML)...`);
        state.activeSource = 'web';
        res = await MGG.github.webFetchBranches(owner, repo);
      }
    }

    if (reqRepoSeq !== state.repoLoadSeq || state.repo?.fullName !== fullName) return;

    updateRateDisplay();

    if (!res || !res.ok) {
      const detail = res?.error ? ` — Detalle: ${res.error}` : '';
      let msg = `Error HTTP ${res?.status || 'red'} al obtener ramas.${detail}`;
      let actionsHtml = '';

      if (res?.isSaml) {
        msg =
          'Organización protegida por SAML SSO: GitHub bloqueó tu PAT. Cambia a Modo Sesión Web (SAML) o autoriza tu PAT para esta organización.';
        actionsHtml = `
          <div class="mgg-error-actions">
            <button type="button" id="mgg-switch-web-btn" class="mgg-btn">Usar Sesión Web (SAML) ahora</button>
            <a href="${MGG.escapeHtml(
              res.ssoUrl || 'https://github.com/settings/tokens'
            )}" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sso">Autorizar PAT con SAML SSO ↗</a>
          </div>
        `;
      } else if (res?.status === 404 || res?.status === 403 || res?.status === 429) {
        msg = `No se pudo leer vía API (HTTP ${res.status}). Prueba usando Modo Sesión Web (SAML) o revisa tus tokens en "🔑 PATs".`;
        actionsHtml = `
          <div class="mgg-error-actions">
            <button type="button" id="mgg-switch-web-btn" class="mgg-btn">Usar Sesión Web (SAML)</button>
          </div>
        `;
      }

      if (graphContainer) {
        graphContainer.innerHTML = `<div class="mgg-error-box">${MGG.escapeHtml(
          msg
        )}${actionsHtml}</div>`;
        const switchBtn = graphContainer.querySelector('#mgg-switch-web-btn');
        if (switchBtn) {
          switchBtn.addEventListener('click', () => {
            state.connectionMode = 'web';
            MGG.saveCurrentRepoConfig(true);
            updateControlsUI();
            loadRepoData();
          });
        }
      }
      setStatus('Error al cargar ramas');
      return;
    }

    state.branches = Array.isArray(res.data) ? res.data : [];
    const truncNote = res.truncated ? ' (mostrando primeras 1,000 ramas)' : '';

    const tagsPromise = MGG.github.fetchRepoTags(owner, repo);

    if (state.branches.length === 0) {
      await tagsPromise;
      if (reqRepoSeq !== state.repoLoadSeq || state.repo?.fullName !== fullName) return;
      MGG.panels.renderBranchSidebar();
      if (graphContainer) {
        graphContainer.innerHTML =
          '<div class="mgg-empty-state">No se encontraron ramas visibles en este repositorio.</div>';
      }
      setStatus(`0 ramas encontradas${truncNote}`);
      return;
    }

    const availableNames = new Set(state.branches.map((b) => b.name));
    for (const existing of Array.from(state.selectedBranches)) {
      if (!availableNames.has(existing)) state.selectedBranches.delete(existing);
    }

    if (state.selectedBranches.size === 0) {
      const sortedInit = [...state.branches].sort((a, b) => {
        const p = CONSTANTS.TRUNK_PRIORITY;
        const ia = p.indexOf(a.name.toLowerCase());
        const ib = p.indexOf(b.name.toLowerCase());
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return MGG.compareBranchesBySort(a, b);
      });
      sortedInit.slice(0, 4).forEach((b) => state.selectedBranches.add(b.name));
      MGG.saveCurrentRepoConfig();
    }

    await tagsPromise;
    if (reqRepoSeq !== state.repoLoadSeq || state.repo?.fullName !== fullName) return;

    MGG.panels.renderBranchSidebar();
    await loadSelectedBranchesCommits(commitReqId);

    if (
      reqRepoSeq === state.repoLoadSeq &&
      state.repo?.fullName === fullName &&
      state.branchSort.startsWith('date_')
    ) {
      MGG.github.hydrateMissingBranchDatesIfNeeded();
    }
  }

  async function loadSelectedBranchesCommits(explicitReqId = null) {
    const reqId = explicitReqId ?? ++state.loadSeq;
    const isStale = () => reqId !== state.loadSeq || !state.repo;

    const selected = MGG.getOrderedSelectedBranches();
    const graphContainer = ui.overlay?.querySelector('#mgg-graph-scroll');
    MGG.panels.clearDetailState();

    if (selected.length === 0) {
      state.orderedCommits = [];
      state.commitMap.clear();
      state.graphDepthWarning = '';
      MGG.resetNavigationAndSelection();
      updateNavBarUI();
      setStatus('Selecciona al menos una rama en el panel izquierdo.');
      if (graphContainer) {
        graphContainer.innerHTML =
          '<div class="mgg-empty-state">Selecciona una o más ramas en el panel izquierdo para construir el grafo.</div>';
      }
      return;
    }

    state.isLoading = true;
    const isWeb = state.activeSource === 'web';
    const sourceLabel = isWeb ? 'Sesión Web (SAML)' : 'API GitHub';
    const { owner, repo, fullName } = state.repo;

    setStatus(
      `Descargando hasta ${state.commitsPerBranch} commits/rama de ${selected.length} rama(s)...`
    );
    if (graphContainer) {
      graphContainer.innerHTML = `<div class="mgg-empty-state">Descargando historial de ${
        selected.length
      } rama(s) vía ${MGG.escapeHtml(sourceLabel)}...</div>`;
    }

    const branchHeadMap = new Map();
    state.branches.forEach((b) => {
      if (b.commit?.sha) branchHeadMap.set(b.name, b.commit.sha);
    });

    let results = [];
    const exactParentsMap = new Map(state.parentsCache);

    if (isWeb) {
      const desiredDepth = Math.max(400, state.commitsPerBranch * Math.min(selected.length, 4));
      const [networkData, branchResults] = await Promise.all([
        MGG.github.webFetchNetworkData(owner, repo, desiredDepth),
        Promise.all(
          selected.map(async (branchName) => {
            const existingHead = branchHeadMap.get(branchName) || null;
            const res = await MGG.github.webFetchBranchCommits(
              owner,
              repo,
              branchName,
              state.commitsPerBranch,
              null,
              existingHead
            );
            return { branchName, res };
          })
        )
      ]);

      if (isStale() || state.repo?.fullName !== fullName) return;

      networkData.parentsMap.forEach((pShas, sha) => {
        exactParentsMap.set(sha, pShas);
        state.parentsCache.set(sha, pShas);
      });

      networkData.headsMap.forEach((sha, bName) => {
        if (!branchHeadMap.get(bName)) branchHeadMap.set(bName, sha);
        const netCommit = networkData.commitsMap.get(sha);
        if (netCommit) {
          const bObj = state.branches.find((x) => x.name === bName);
          const ts = MGG.parseTimestamp(netCommit.commit?.committer?.date);
          if (bObj && !bObj.timestamp && ts) bObj.timestamp = ts;
        }
      });

      results = branchResults.map(({ branchName, res }) => {
        if (
          (!res || !res.ok || !res.data || res.data.length === 0) &&
          networkData.commitsMap.size > 0
        ) {
          const head = branchHeadMap.get(branchName) || networkData.headsMap.get(branchName);
          const fromNet = MGG.github.walkNetworkBranchCommits(
            head,
            networkData.commitsMap,
            state.commitsPerBranch
          );
          if (fromNet.length > 0) {
            return { branchName, res: { ok: true, status: 200, data: fromNet, fromNet: true } };
          }
        }
        return { branchName, res };
      });
    } else {
      results = await Promise.all(
        selected.map(async (branchName) => {
          const res = await MGG.github.apiFetchBranchCommits(
            owner,
            repo,
            branchName,
            state.commitsPerBranch
          );
          return { branchName, res };
        })
      );
      if (isStale() || state.repo?.fullName !== fullName) return;
    }

    const failed = results.find((r) => !r.res || !r.res.ok);
    if (failed) {
      if (isStale()) return;
      state.isLoading = false;
      const detail = failed.res?.error ? ` (${failed.res.error})` : '';
      if (graphContainer) {
        graphContainer.innerHTML = `<div class="mgg-error-box">Error (${
          failed.res?.status || 'red'
        }) al leer commits de la rama <strong>${MGG.escapeHtml(
          failed.branchName
        )}</strong>${MGG.escapeHtml(detail)}.</div>`;
      }
      setStatus('Error al cargar commits');
      return;
    }

    const commitBranchesMap = new Map();
    const uniqueRawCommits = new Map();

    for (const { branchName, res } of results) {
      const list = Array.isArray(res.data) ? res.data : [];
      if (list.length > 0) {
        // En API REST list[0] es siempre el HEAD real; en modo Web solo actualiza si no había HEAD previo
        const currentHead = branchHeadMap.get(branchName);
        if (!isWeb || res.fromNet || !currentHead) {
          branchHeadMap.set(branchName, list[0].sha);
        }
        const resolvedHead = branchHeadMap.get(branchName);
        const bObj = state.branches.find((x) => x.name === branchName);
        if (bObj) {
          if (resolvedHead) bObj.commit = { ...(bObj.commit || {}), sha: resolvedHead };
          const headTs = MGG.parseTimestamp(
            list[0].commit?.committer?.date || list[0].commit?.author?.date
          );
          if (headTs && headTs > (bObj.timestamp || 0)) bObj.timestamp = headTs;
        }
      }

      for (const item of list) {
        if (!commitBranchesMap.has(item.sha)) commitBranchesMap.set(item.sha, new Set());
        commitBranchesMap.get(item.sha).add(branchName);

        if (!uniqueRawCommits.has(item.sha)) uniqueRawCommits.set(item.sha, item);

        const directParents = (item.parents || [])
          .map((p) => p.sha)
          .filter((p) => p && p !== item.sha);
        if (directParents.length > 0) {
          exactParentsMap.set(item.sha, directParents);
          state.parentsCache.set(item.sha, directParents);
        }
      }
    }

    if (isWeb) {
      const missingShas = Array.from(uniqueRawCommits.values())
        .filter((item) => !exactParentsMap.has(item.sha))
        .sort((a, b) => {
          const ta = MGG.parseTimestamp(a.commit?.committer?.date || a.commit?.author?.date);
          const tb = MGG.parseTimestamp(b.commit?.committer?.date || b.commit?.author?.date);
          return tb - ta;
        })
        .map((item) => item.sha);

      const maxToResolve = Math.min(missingShas.length, 260);
      if (maxToResolve > 0) {
        let cacheUpdated = false;
        const batchSize = 8;

        for (let i = 0; i < maxToResolve; i += batchSize) {
          if (isStale() || state.repo?.fullName !== fullName) return;

          const batch = missingShas.slice(i, i + batchSize);
          setStatus(
            `Resolviendo grafo real (padres/merges): ${Math.min(
              i + batch.length,
              maxToResolve
            )}/${maxToResolve} (se guarda en caché)...`
          );

          await Promise.all(
            batch.map(async (sha) => {
              const pRes = await MGG.github.webFetchSingleCommitParents(owner, repo, sha);
              if (pRes && pRes.ok) {
                exactParentsMap.set(sha, pRes.parents);
                state.parentsCache.set(sha, pRes.parents);
                cacheUpdated = true;
              }
            })
          );
        }

        if (isStale() || state.repo?.fullName !== fullName) return;
        if (cacheUpdated) MGG.saveRepoParentsCache(fullName);
      } else if (exactParentsMap.size > 0) {
        MGG.saveRepoParentsCache(fullName);
      }
    }

    if (isStale() || state.repo?.fullName !== fullName) return;

    const commitMap = new Map();
    let exactParentsCount = 0;

    for (const { branchName, res } of results) {
      const list = Array.isArray(res.data) ? res.data : [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const hasCachedExact = exactParentsMap.has(item.sha);
        let parentShas = hasCachedExact ? exactParentsMap.get(item.sha) : [];
        const hasExactParents = hasCachedExact || (item.parents && item.parents.length > 0);

        if (!hasExactParents && i + 1 < list.length) {
          const myBranches = commitBranchesMap.get(item.sha);
          for (let j = i + 1; j < list.length; j++) {
            const cand = list[j];
            if (cand.sha === item.sha) continue;
            if (MGG.isSubsetSet(myBranches, commitBranchesMap.get(cand.sha))) {
              parentShas = [cand.sha];
              break;
            }
          }
        }

        if (!commitMap.has(item.sha)) {
          if (hasExactParents) exactParentsCount++;
          const dateStr = item.commit?.committer?.date || item.commit?.author?.date || '';
          commitMap.set(item.sha, {
            sha: item.sha,
            shortSha: item.sha.slice(0, 7),
            message: item.commit?.message || '',
            subject: (item.commit?.message || '').split('\n')[0],
            author: item.author?.login || item.commit?.author?.name || 'Desconocido',
            authorEmail: item.commit?.author?.email || '',
            date: dateStr,
            timestamp: MGG.parseTimestamp(dateStr),
            parents: [...parentShas],
            hasExactParents,
            htmlUrl: item.html_url || `https://github.com/${owner}/${repo}/commit/${item.sha}`,
            branches: new Set(commitBranchesMap.get(item.sha) || [branchName]),
            firstParentBranches: new Set(),
            headBranches: [],
            colIndex: -1,
            subLane: 0
          });
        } else {
          commitMap.get(item.sha).branches.add(branchName);
        }
      }
    }

    state.commitMap = commitMap;
    state.branchHeadMap = branchHeadMap;
    const orderedCommits = MGG.graph.buildGraphLayout();
    state.isLoading = false;

    for (const s of Array.from(state.selectedShas)) {
      if (!commitMap.has(s)) state.selectedShas.delete(s);
    }
    if (state.activeSha && !commitMap.has(state.activeSha)) {
      state.activeSha = Array.from(state.selectedShas)[0] || null;
    }

    const mergeCount = orderedCommits.filter((c) => c.parents.length > 1).length;
    setStatus(
      `${orderedCommits.length} commits | ${mergeCount} merges | ${state.tags.length} tags | Padres exactos: ${exactParentsCount}/${orderedCommits.length} [${sourceLabel}]`
    );

    updateNavBarUI();
    MGG.panels.renderBranchSidebar();
    MGG.graph.renderGraph();
  }

  // =====================================================================
  // 5. REGISTRO DE CALLBACKS Y DETECCIÓN SPA DE GITHUB
  // =====================================================================

  Object.assign(callbacks, {
    setStatus,
    updateRateDisplay,
    updateControlsUI,
    loadRepoData,
    loadSelectedBranchesCommits,
    switchToRepo,
    renderGraph: MGG.graph.renderGraph,
    recomputeColumnsAndRender,
    selectAndScrollToSha,
    applySelection,
    handleCommitRowClick,
    clearNavigationAndSelection,
    openBranchContextMenu,
    openTagContextMenu,
    openCommitContextMenu
  });

  async function syncVisibility() {
    ensureUI();
    const repo = MGG.parseGitHubRepo();
    if (repo) {
      ui.stickyBtn.classList.add('mgg-visible');
      await MGG.loadSavedRepos();
      MGG.upsertSavedRepo(repo, { touchVisit: true });
      MGG.panels.renderRepoSwitcher();
    } else {
      await MGG.loadSavedRepos();
      if (state.savedRepos.length > 0) {
        ui.stickyBtn.classList.add('mgg-visible');
      } else {
        ui.stickyBtn.classList.remove('mgg-visible');
        closeModal();
      }
    }
  }

  let lastUrl = location.href;
  let navDebounceTimer = null;

  const scheduleSpaSync = () => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
    }
    if (navDebounceTimer) clearTimeout(navDebounceTimer);
    navDebounceTimer = setTimeout(() => {
      navDebounceTimer = null;
      syncVisibility();
    }, 150);
  };

  document.addEventListener('turbo:load', scheduleSpaSync);
  document.addEventListener('turbo:render', scheduleSpaSync);
  window.addEventListener('popstate', scheduleSpaSync);

  if (document.body) {
    const observer = new MutationObserver(() => {
      if (location.href !== lastUrl) {
        scheduleSpaSync();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  syncVisibility();
})();
