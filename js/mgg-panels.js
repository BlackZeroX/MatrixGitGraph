(() => {
  if (window.__MGG_PANELS_INIT__) return;
  window.__MGG_PANELS_INIT__ = true;

  const MGG = window.MGG;
  const { CONSTANTS, state, ui, callbacks } = MGG;

  // Estado local del panel de detalle inline (1 o varios commits)
  const detailState = {
    selectionKey: null,
    commits: [],
    files: [], // [{ filename, previousFilename, status, additions, deletions, blobUrl, entries: [{ commit, file }] }]
    selectedFileIdx: 0,
    fileFilter: ''
  };

  // =====================================================================
  // 1. SWITCHER Y GESTOR DE REPOSITORIOS
  // =====================================================================

  function renderRepoSwitcher() {
    if (!ui.overlay) return;
    const selectEl = ui.overlay.querySelector('#mgg-repo-select');
    const delBtn = ui.overlay.querySelector('#mgg-repo-quick-del');
    const toggleBtn = ui.overlay.querySelector('#mgg-repos-toggle');

    if (toggleBtn) toggleBtn.textContent = `📚 Repos (${state.savedRepos.length})`;
    if (!selectEl) return;

    const currentFull = state.repo?.fullName || '';
    const sortedForDropdown = [...state.savedRepos].sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      const diff = (b.lastVisitedAt || 0) - (a.lastVisitedAt || 0);
      if (diff !== 0) return diff;
      return a.fullName.localeCompare(b.fullName, undefined, { sensitivity: 'base' });
    });

    const hasCurrentInSaved = sortedForDropdown.some(
      (r) => r.fullName.toLowerCase() === currentFull.toLowerCase()
    );

    const options = [];
    if (currentFull && !hasCurrentInSaved) {
      options.push(
        `<option value="${MGG.escapeHtml(currentFull)}" selected>${MGG.escapeHtml(
          currentFull
        )} (actual)</option>`
      );
    }

    for (const r of sortedForDropdown) {
      const isSelected = r.fullName.toLowerCase() === currentFull.toLowerCase();
      const star = r.favorite ? '★ ' : '';
      const grp = r.group ? ` [${r.group}]` : '';
      options.push(
        `<option value="${MGG.escapeHtml(r.fullName)}" ${
          isSelected ? 'selected' : ''
        }>${star}${MGG.escapeHtml(r.fullName)}${MGG.escapeHtml(grp)}</option>`
      );
    }

    if (options.length === 0) {
      options.push('<option value="">Sin repositorios</option>');
    }

    selectEl.innerHTML = options.join('');
    if (delBtn) delBtn.disabled = !hasCurrentInSaved;
  }

  function getPopupOrOverlayRoot(rootEl) {
    return rootEl || ui.overlay?.querySelector('#mgg-dialog-box') || ui.overlay;
  }

  function collectRepoFolderKeys(node, acc = []) {
    if (!node || !Array.isArray(node.sortedFolders)) return acc;
    for (const f of node.sortedFolders) {
      acc.push(f.key);
      collectRepoFolderKeys(f, acc);
    }
    return acc;
  }

  function setAllRepoFoldersCollapsed(collapse, rootEl = null) {
    const mode = state.repoViewMode || 'tree_name';
    if (mode === 'list') return;
    const prefix = `${mode}::`;
    for (const k of Array.from(state.collapsedRepoFolders)) {
      if (k.startsWith(prefix)) state.collapsedRepoFolders.delete(k);
    }
    if (collapse) {
      const tree = MGG.buildRepoTree(MGG.getFilteredSortedRepos(), mode);
      const keys = collectRepoFolderKeys(tree, []);
      keys.forEach((k) => state.collapsedRepoFolders.add(k));
    }
    MGG.saveRepoUiPrefs();
    renderRepoManagerList(rootEl);
  }

  function renderRepoManagerList(rootEl = null) {
    const root = getPopupOrOverlayRoot(rootEl);
    if (!root) return;
    const listEl = root.querySelector('#mgg-repo-list');
    const countEl = root.querySelector('#mgg-repo-drawer-count');
    const groupFilterSel = root.querySelector('#mgg-repo-group-filter');
    const viewSel = root.querySelector('#mgg-repo-view-mode');
    const expandBtn = root.querySelector('#mgg-repo-tree-expand');
    const collapseBtn = root.querySelector('#mgg-repo-tree-collapse');
    if (!listEl || !groupFilterSel) return;

    const viewMode = state.repoViewMode || 'tree_name';
    const isTree = viewMode !== 'list';
    if (viewSel && viewSel.value !== viewMode) viewSel.value = viewMode;
    if (expandBtn) expandBtn.style.display = isTree ? 'inline-flex' : 'none';
    if (collapseBtn) collapseBtn.style.display = isTree ? 'inline-flex' : 'none';

    const groups = MGG.getRepoGroups();
    const prevVal = state.repoGroupFilter;
    const baseOpts = [
      '<option value="all">Filtro: Todos</option>',
      '<option value="favorites">Filtro: ★ Favoritos</option>',
      '<option value="ungrouped">Filtro: Sin grupo</option>'
    ];
    for (const g of groups) {
      baseOpts.push(
        `<option value="${MGG.escapeHtml(g)}">Grupo: ${MGG.escapeHtml(g)}</option>`
      );
    }
    groupFilterSel.innerHTML = baseOpts.join('');
    if (['all', 'favorites', 'ungrouped', ...groups].includes(prevVal)) {
      groupFilterSel.value = prevVal;
    } else {
      state.repoGroupFilter = 'all';
      groupFilterSel.value = 'all';
    }

    const filtered = MGG.getFilteredSortedRepos();
    if (countEl) {
      countEl.textContent = `${filtered.length}/${state.savedRepos.length} repositorio(s)`;
    }

    if (filtered.length === 0) {
      listEl.innerHTML =
        '<div style="font-size:11.5px; color:#55bd6d; padding:10px 4px;">No hay repositorios que coincidan con el filtro actual.</div>';
      return;
    }

    const currentFull = (state.repo?.fullName || '').toLowerCase();
    const hasSearch = Boolean(state.repoSearch && state.repoSearch.trim());

    const renderRepoRowHtml = (r, { leafLabel = null, showFullSublabel = false } = {}) => {
      const isActive = r.fullName.toLowerCase() === currentFull;
      const lastVisit = r.lastVisitedAt ? MGG.formatDate(r.lastVisitedAt) : 'Sin visitar';
      const showGroupBadge = r.group && viewMode !== 'tree_group' && viewMode !== 'tree_group_name';
      const groupBadge = showGroupBadge
        ? `<span class="mgg-repo-group-badge">${MGG.escapeHtml(r.group)}</span>`
        : '';
      const switchBtn = isActive
        ? '<span class="mgg-btn mgg-btn-sm mgg-btn-active-pill">ACTIVO</span>'
        : `<button type="button" class="mgg-btn mgg-btn-sm mgg-repo-switch-btn" data-repo="${MGG.escapeHtml(
            r.fullName
          )}">Cargar</button>`;
      const displayName = leafLabel || r.fullName;
      const subFullHtml =
        showFullSublabel && displayName !== r.fullName
          ? `<span class="mgg-repo-subfull" title="${MGG.escapeHtml(r.fullName)}">${MGG.escapeHtml(
              r.fullName
            )}</span>`
          : '';

      return `
        <div class="mgg-repo-row ${isActive ? 'mgg-repo-active' : ''}" tabindex="0" data-row-repo="${MGG.escapeHtml(
        r.fullName
      )}">
          <div class="mgg-repo-row-info">
            <button type="button" class="mgg-repo-fav-btn ${
              r.favorite ? 'mgg-is-fav' : ''
            }" data-fav-repo="${MGG.escapeHtml(r.fullName)}" title="${
        r.favorite ? 'Quitar de favoritos' : 'Marcar como favorito'
      }">${r.favorite ? '★' : '☆'}</button>
            <span class="mgg-repo-row-name" data-switch-repo="${MGG.escapeHtml(
              r.fullName
            )}" title="Clic para cargar ${MGG.escapeHtml(r.fullName)}">${MGG.escapeHtml(
        displayName
      )}</span>
            ${subFullHtml}
            ${groupBadge}
            <span class="mgg-repo-last-visit">${MGG.escapeHtml(lastVisit)}</span>
          </div>
          <div class="mgg-repo-row-actions">
            ${switchBtn}
            <button type="button" class="mgg-btn mgg-btn-sm mgg-repo-edit-grp" data-grp-repo="${MGG.escapeHtml(
              r.fullName
            )}" title="Asignar o cambiar grupo / subgrupo (ej. Trabajo/Backend)">🏷 Grupo</button>
            <a href="https://github.com/${MGG.escapeHtml(
              r.fullName
            )}" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sm">GitHub ↗</a>
            <button type="button" class="mgg-btn mgg-btn-sm mgg-btn-close mgg-repo-del-btn" data-del-repo="${MGG.escapeHtml(
              r.fullName
            )}">Eliminar</button>
          </div>
        </div>
      `;
    };

    if (!isTree) {
      listEl.innerHTML = filtered.map((r) => renderRepoRowHtml(r)).join('');
    } else {
      const treeRoot = MGG.buildRepoTree(filtered, viewMode);

      const renderRepoTreeNodeHtml = (node) => {
        let html = '';

        for (const folder of node.sortedFolders) {
          const isCollapsed = !hasSearch && state.collapsedRepoFolders.has(folder.key);
          const count = folder.allRepos.length;
          const kindIcon =
            folder.kind === 'group'
              ? '🏷'
              : folder.kind === 'ungrouped'
                ? '📂'
                : folder.kind === 'owner'
                  ? '👤'
                  : '📁';
          const favMark = folder.hasFavorite ? '<span class="mgg-repo-tree-fav" title="Contiene favoritos">★</span>' : '';
          const activeCls = folder.hasActive ? 'mgg-repo-tree-has-active' : '';
          const kindCls = `mgg-repo-folder-${folder.kind}`;

          html += `
            <div class="mgg-repo-tree-folder">
              <div
                class="mgg-repo-tree-folder-row ${activeCls} ${kindCls}"
                tabindex="0"
                data-repo-folder="${MGG.escapeHtml(folder.key)}"
                title="${MGG.escapeHtml(folder.name)} (${count} repositorio${count === 1 ? '' : 's'}) — Clic o Enter para expandir/colapsar"
              >
                <span class="mgg-repo-tree-toggle">${isCollapsed ? '▸' : '▾'}</span>
                <span class="mgg-repo-tree-icon">${kindIcon}</span>
                <span class="mgg-repo-tree-name">${MGG.escapeHtml(folder.name)}</span>
                ${favMark}
                <span class="mgg-repo-tree-count">${count}</span>
              </div>
              <div class="mgg-repo-tree-children ${isCollapsed ? 'mgg-collapsed' : ''}">
                ${renderRepoTreeNodeHtml(folder)}
              </div>
            </div>
          `;
        }

        for (const item of node.repos) {
          html += renderRepoRowHtml(item.repo, {
            leafLabel: item.leafName,
            showFullSublabel: item.showFullSublabel
          });
        }

        return html;
      };

      listEl.innerHTML = renderRepoTreeNodeHtml(treeRoot);
    }

    const toggleRepoFolder = (folderKey, refocus = false) => {
      if (!folderKey) return;
      if (state.collapsedRepoFolders.has(folderKey)) {
        state.collapsedRepoFolders.delete(folderKey);
      } else {
        state.collapsedRepoFolders.add(folderKey);
      }
      MGG.saveRepoUiPrefs();
      renderRepoManagerList(root);
      if (refocus) {
        listEl
          .querySelector(`.mgg-repo-tree-folder-row[data-repo-folder="${CSS.escape(folderKey)}"]`)
          ?.focus({ preventScroll: true });
      }
    };

    listEl.querySelectorAll('.mgg-repo-tree-folder-row').forEach((folderRow) => {
      folderRow.addEventListener('click', () => {
        toggleRepoFolder(folderRow.getAttribute('data-repo-folder'), false);
      });
    });

    // Navegación con flechas ↑/↓/←/→ y Enter por carpetas y repos del árbol/lista
    const getVisibleNavRows = () =>
      Array.from(listEl.querySelectorAll('.mgg-repo-tree-folder-row, .mgg-repo-row')).filter(
        (el) => el.offsetParent !== null
      );

    getVisibleNavRows().forEach((row) => {
      row.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT') return;
        const rows = getVisibleNavRows();
        const rIdx = rows.indexOf(row);

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          rows[Math.min(rows.length - 1, rIdx + 1)]?.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          rows[Math.max(0, rIdx - 1)]?.focus();
        } else if (row.classList.contains('mgg-repo-tree-folder-row')) {
          const folderKey = row.getAttribute('data-repo-folder');
          const isCollapsed = state.collapsedRepoFolders.has(folderKey);
          if (e.key === 'ArrowRight' && isCollapsed) {
            e.preventDefault();
            toggleRepoFolder(folderKey, true);
          } else if (e.key === 'ArrowLeft' && !isCollapsed) {
            e.preventDefault();
            toggleRepoFolder(folderKey, true);
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleRepoFolder(folderKey, true);
          }
        } else if (row.classList.contains('mgg-repo-row') && e.key === 'Enter' && e.target === row) {
          e.preventDefault();
          const name = row.getAttribute('data-row-repo');
          const parsed = MGG.parseRepoInput(name);
          if (parsed) {
            if (!MGG.dialogs.requestCloseDialog()) return;
            callbacks.switchToRepo(parsed);
          }
        }
      });
    });

    listEl.querySelectorAll('.mgg-repo-fav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.getAttribute('data-fav-repo');
        MGG.toggleRepoFavorite(name);
        renderRepoSwitcher();
        renderRepoManagerList(root);
      });
    });

    listEl.querySelectorAll('.mgg-repo-switch-btn, .mgg-repo-row-name').forEach((el) => {
      el.addEventListener('click', () => {
        const name = el.getAttribute('data-repo') || el.getAttribute('data-switch-repo');
        const parsed = MGG.parseRepoInput(name);
        if (parsed) {
          if (!MGG.dialogs.requestCloseDialog()) return;
          callbacks.switchToRepo(parsed);
        }
      });
    });

    // Edición inline de grupo personalizado (soporta jerarquías con /, ej. Trabajo/SISCOB)
    listEl.querySelectorAll('.mgg-repo-edit-grp').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.getAttribute('data-grp-repo');
        const row = btn.closest('.mgg-repo-row');
        if (!row || row.querySelector('.mgg-inline-grp-editor')) return;

        const curr = state.savedRepos.find((r) => r.fullName.toLowerCase() === name.toLowerCase());
        const editor = document.createElement('div');
        editor.className = 'mgg-inline-grp-editor';
        editor.innerHTML = `
          <input type="text" class="mgg-input mgg-inline-grp-input" value="${MGG.escapeHtml(
            curr?.group || ''
          )}" placeholder="Grupo o ruta (ej. Trabajo/SISCOB — vacío = sin grupo)" />
          <button type="button" class="mgg-btn mgg-btn-sm mgg-inline-grp-save">Guardar</button>
          <button type="button" class="mgg-btn mgg-btn-sm mgg-btn-close mgg-inline-grp-cancel">✕</button>
        `;
        row.appendChild(editor);

        const inp = editor.querySelector('.mgg-inline-grp-input');
        const saveBtn = editor.querySelector('.mgg-inline-grp-save');
        const cancelBtn = editor.querySelector('.mgg-inline-grp-cancel');

        MGG.dialogs.markDialogDirty(true);
        inp.focus();
        inp.select();

        const commitGroup = () => {
          MGG.setRepoGroup(name, inp.value);
          MGG.dialogs.markDialogDirty(false);
          renderRepoSwitcher();
          renderRepoManagerList(root);
        };
        const cancelGroup = () => {
          editor.remove();
          MGG.dialogs.markDialogDirty(false);
        };

        saveBtn.addEventListener('click', commitGroup);
        cancelBtn.addEventListener('click', cancelGroup);
        inp.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            commitGroup();
          } else if (ev.key === 'Escape') {
            ev.preventDefault();
            ev.stopPropagation();
            cancelGroup();
          }
        });
      });
    });

    listEl.querySelectorAll('.mgg-repo-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.getAttribute('data-del-repo');
        MGG.removeSavedRepo(name);
        renderRepoSwitcher();
        renderRepoManagerList(root);
        callbacks.setStatus(`Repositorio "${name}" eliminado de la lista.`);
      });
    });
  }

  function addRepoFromForm(rootEl = null) {
    const root = getPopupOrOverlayRoot(rootEl);
    const repoInput = root?.querySelector('#mgg-add-repo-input');
    const groupInput = root?.querySelector('#mgg-add-repo-group');
    if (!repoInput) return false;

    const parsed = MGG.parseRepoInput(repoInput.value);
    if (!parsed) {
      callbacks.setStatus(
        'Formato inválido. Usa "owner/repo" o pega una URL válida de GitHub.'
      );
      return false;
    }

    const group = groupInput?.value?.trim() || '';
    MGG.upsertSavedRepo(parsed, { group, touchVisit: false });
    repoInput.value = '';
    if (groupInput) groupInput.value = '';

    renderRepoSwitcher();
    renderRepoManagerList(root);
    callbacks.setStatus(`Repositorio "${parsed.fullName}" agregado a tu lista.`);
    return true;
  }

  // =====================================================================
  // 2. GESTOR MULTI-PAT Y CUOTAS
  // =====================================================================

  function addNewToken(rootEl = null) {
    const root = getPopupOrOverlayRoot(rootEl);
    const aliasInput = root?.querySelector('#mgg-new-token-alias');
    const valueInput = root?.querySelector('#mgg-new-token-value');
    const cleanVal = MGG.sanitizeToken(valueInput?.value);

    if (!cleanVal) {
      callbacks.setStatus('Pega un token válido antes de agregar.');
      return false;
    }

    if (state.tokens.some((t) => t.value === cleanVal)) {
      callbacks.setStatus('Ese PAT ya se encuentra en tu lista.');
      return false;
    }

    const label = aliasInput?.value?.trim() || `PAT #${state.tokens.length + 1}`;
    state.tokens.push({
      id: `pat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      value: cleanVal,
      remaining: null,
      limit: null,
      resetAt: null,
      status: 'unknown',
      ssoUrl: null,
      samlOrgs: {}
    });

    const curr = state.tokens[state.activeTokenIndex];
    if (
      state.tokens.length === 1 ||
      !curr ||
      MGG.isTokenCurrentlyExhausted(curr) ||
      curr.status === 'invalid'
    ) {
      state.activeTokenIndex = state.tokens.length - 1;
    }

    if (aliasInput) aliasInput.value = '';
    if (valueInput) valueInput.value = '';

    MGG.saveGlobalTokens();
    callbacks.updateControlsUI();
    renderTokenList(root);
    callbacks.setStatus(`PAT "${label}" agregado. Recargando datos...`);
    callbacks.loadRepoData();
    return true;
  }

  function renderTokenList(rootEl = null) {
    const root = getPopupOrOverlayRoot(rootEl);
    const listEl = root?.querySelector('#mgg-token-list');
    if (!listEl) return;

    if (state.tokens.length === 0) {
      listEl.innerHTML =
        '<div style="font-size:11.5px; color:#55bd6d; padding:4px 2px;">Sin PATs guardados. En repos con SAML SSO puedes usar directamente <strong>Modo: Sesión Web (SAML)</strong>.</div>';
      return;
    }

    const currentOwner = state.repo?.owner || '';

    listEl.innerHTML = state.tokens
      .map((tok, idx) => {
        const isActive = idx === state.activeTokenIndex;
        const samlBlocked = MGG.isTokenSamlBlockedForOwner(tok, currentOwner);
        let badgeClass = 'mgg-badge-ok';
        let badgeText = 'Sin consultar';
        let ssoBtn = '';

        if (samlBlocked) {
          badgeClass = 'mgg-badge-saml';
          badgeText = `SAML SSO en ${currentOwner || 'org'} (403)`;
          const ssoHref = MGG.getTokenSamlUrlForOwner(tok, currentOwner);
          ssoBtn = `<a href="${MGG.escapeHtml(
            ssoHref
          )}" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sm mgg-btn-sso">Autorizar SSO ↗</a>`;
        } else if (tok.status === 'invalid') {
          badgeClass = 'mgg-badge-err';
          badgeText = 'Inválido / Expirado (401)';
        } else if (MGG.isTokenCurrentlyExhausted(tok)) {
          badgeClass = 'mgg-badge-err';
          const resetStr = tok.resetAt ? ` (reset ${MGG.formatResetTime(tok.resetAt)})` : '';
          badgeText = `Agotado 0/${tok.limit || 5000}${resetStr}`;
        } else if (tok.remaining !== null && tok.remaining !== undefined) {
          badgeClass = tok.remaining < 100 ? 'mgg-badge-warn' : 'mgg-badge-ok';
          badgeText = `Cuota: ${tok.remaining}/${tok.limit || 5000}`;
        }

        const useBtn = isActive
          ? '<span class="mgg-btn mgg-btn-sm mgg-btn-active-pill">ACTIVO</span>'
          : `<button type="button" class="mgg-btn mgg-btn-sm mgg-use-tok" data-idx="${idx}">Usar</button>`;

        return `
          <div class="mgg-token-row ${isActive ? 'mgg-token-active' : ''}" tabindex="0" data-tok-idx="${idx}">
            <div class="mgg-token-info">
              <span class="mgg-token-alias">${MGG.escapeHtml(tok.label)}</span>
              <span class="mgg-token-mask">${MGG.escapeHtml(MGG.maskToken(tok.value))}</span>
              <span class="mgg-token-badge ${badgeClass}">${MGG.escapeHtml(badgeText)}</span>
            </div>
            <div class="mgg-token-actions">
              ${ssoBtn}
              ${useBtn}
              <button type="button" class="mgg-btn mgg-btn-sm mgg-btn-close mgg-del-tok" data-idx="${idx}">Eliminar</button>
            </div>
          </div>
        `;
      })
      .join('');

    const tokRows = Array.from(listEl.querySelectorAll('.mgg-token-row'));
    tokRows.forEach((row, rIdx) => {
      row.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          tokRows[Math.min(tokRows.length - 1, rIdx + 1)]?.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          tokRows[Math.max(0, rIdx - 1)]?.focus();
        } else if (e.key === 'Enter' && e.target === row) {
          row.querySelector('.mgg-use-tok')?.click();
        }
      });
    });

    listEl.querySelectorAll('.mgg-use-tok').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-idx'));
        if (!Number.isNaN(idx) && state.tokens[idx]) {
          state.activeTokenIndex = idx;
          MGG.clearTokenSamlForOwner(state.tokens[idx], currentOwner);
          if (state.tokens[idx].status === 'saml') state.tokens[idx].status = 'unknown';
          MGG.saveGlobalTokens();
          callbacks.updateControlsUI();
          renderTokenList(root);
          callbacks.setStatus(`Cambiado manualmente a ${state.tokens[idx].label}. Recargando...`);
          callbacks.loadRepoData();
        }
      });
    });

    listEl.querySelectorAll('.mgg-del-tok').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-idx'));
        if (Number.isNaN(idx) || !state.tokens[idx]) return;
        const removed = state.tokens.splice(idx, 1)[0];
        if (state.activeTokenIndex >= state.tokens.length) {
          state.activeTokenIndex = Math.max(0, state.tokens.length - 1);
        }
        MGG.saveGlobalTokens();
        callbacks.updateControlsUI();
        renderTokenList(root);
        callbacks.setStatus(`PAT "${removed.label}" eliminado.`);
      });
    });
  }

  // =====================================================================
  // 3. SIDEBAR: PREFIJOS, ÁRBOL DE RAMAS Y TAGS
  // =====================================================================

  function applyPrefixAction(rawPrefix, shouldAdd) {
    const clean = String(rawPrefix || '').trim().toLowerCase();
    if (!clean) {
      callbacks.setStatus('Escribe un prefijo o ante-texto (ej. feature, CHG, release).');
      return;
    }

    const matching = state.branches.filter((b) => {
      const lower = b.name.toLowerCase();
      return lower.startsWith(clean) || lower.startsWith(`${clean}/`);
    });

    if (matching.length === 0) {
      callbacks.setStatus(`No se encontraron ramas con el ante-texto "${rawPrefix}".`);
      return;
    }

    matching.forEach((b) => {
      if (shouldAdd) state.selectedBranches.add(b.name);
      else state.selectedBranches.delete(b.name);
    });

    MGG.saveCurrentRepoConfig();
    renderBranchSidebar();
    callbacks.loadSelectedBranchesCommits();
    callbacks.setStatus(
      `${shouldAdd ? 'Agregadas' : 'Quitadas'} ${matching.length} rama(s) con prefijo "${rawPrefix}".`
    );
  }

  function renderPrefixChips() {
    const container = ui.overlay?.querySelector('#mgg-prefix-chips');
    if (!container) return;

    const groups = new Map();
    for (const b of state.branches) {
      const slash = b.name.indexOf('/');
      if (slash > 0) {
        const prefix = b.name.slice(0, slash);
        if (!groups.has(prefix)) groups.set(prefix, []);
        groups.get(prefix).push(b.name);
      }
    }

    if (groups.size === 0) {
      container.innerHTML = '';
      return;
    }

    const sortedPrefixes = Array.from(groups.keys()).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    );

    container.innerHTML = sortedPrefixes
      .map((prefix) => {
        const list = groups.get(prefix);
        const selCount = list.filter((n) => state.selectedBranches.has(n)).length;
        const cls =
          selCount === list.length
            ? 'mgg-chip-full'
            : selCount > 0
              ? 'mgg-chip-partial'
              : '';
        return `<button type="button" class="mgg-prefix-chip ${cls}" data-prefix="${MGG.escapeHtml(
          prefix
        )}" title="Clic para agregar/quitar todas las ramas de ${MGG.escapeHtml(
          prefix
        )}/">${MGG.escapeHtml(prefix)}/ (${selCount}/${list.length})</button>`;
      })
      .join('');

    container.querySelectorAll('.mgg-prefix-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const prefix = btn.getAttribute('data-prefix');
        const list = groups.get(prefix) || [];
        const allSelected = list.every((n) => state.selectedBranches.has(n));
        applyPrefixAction(`${prefix}/`, !allSelected);
      });
    });
  }

  function renderTagsSidebar() {
    const sectionEl = ui.overlay?.querySelector('#mgg-tags-section');
    const titleEl = ui.overlay?.querySelector('#mgg-tags-title');
    const listEl = ui.overlay?.querySelector('#mgg-tags-list');
    if (!titleEl || !listEl || !sectionEl) return;

    const filteredTags = state.tags.filter(
      (t) => !state.branchFilter || t.name.toLowerCase().includes(state.branchFilter)
    );

    const isCollapsed = !state.branchFilter && state.tagsCollapsed;
    titleEl.textContent = `${isCollapsed ? '▸' : '▾'} 🏷 TAGS (${filteredTags.length})`;
    listEl.classList.toggle('mgg-collapsed', isCollapsed);
    sectionEl.classList.toggle('mgg-tags-is-collapsed', isCollapsed);

    if (filteredTags.length === 0) {
      listEl.innerHTML =
        '<div style="font-size:10.5px; color:#7a682a; padding:4px 6px;">Sin tags en este repositorio</div>';
      return;
    }

    listEl.innerHTML = filteredTags
      .map((t) => {
        const shortSha = t.sha ? t.sha.slice(0, 7) : '';
        return `
          <div class="mgg-tag-item" tabindex="0" data-mgg-ctx="1" data-tag-sha="${MGG.escapeHtml(
            t.sha
          )}" data-tag-name="${MGG.escapeHtml(t.name)}" title="Tag: ${MGG.escapeHtml(
          t.name
        )}${shortSha ? ` (${shortSha})` : ''} — Clic para ubicar | Clic derecho para opciones">
            <span class="mgg-tag-item-name">🏷 ${MGG.escapeHtml(t.name)}</span>
            <span class="mgg-tag-item-sha">${MGG.escapeHtml(shortSha)}</span>
            <button type="button" class="mgg-btn mgg-btn-sm mgg-btn-close mgg-tag-item-del" data-del-tag="${MGG.escapeHtml(
              t.name
            )}" data-del-sha="${MGG.escapeHtml(t.sha)}" title="Eliminar tag ${MGG.escapeHtml(
          t.name
        )}">✕</button>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('.mgg-tag-item').forEach((item) => {
      const sha = item.getAttribute('data-tag-sha');
      const name = item.getAttribute('data-tag-name');

      item.addEventListener('click', (e) => {
        if (e.target.closest('.mgg-tag-item-del')) return;
        if (!sha) {
          callbacks.setStatus(`El tag "${name}" no tiene SHA resuelto.`);
          return;
        }
        const found = callbacks.selectAndScrollToSha(sha);
        if (!found) {
          callbacks.setStatus(
            `Tag "${name}" (${sha.slice(0, 7)}) fuera de la vista actual. Abriendo Explorador...`
          );
          MGG.explorer.openForCommit(sha);
        }
      });

      item.addEventListener('contextmenu', (e) => {
        callbacks.openTagContextMenu(e, name, sha);
      });

      item.addEventListener('keydown', (e) => {
        const allItems = Array.from(listEl.querySelectorAll('.mgg-tag-item'));
        const curIdx = allItems.indexOf(item);
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          allItems[Math.min(allItems.length - 1, curIdx + 1)]?.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          allItems[Math.max(0, curIdx - 1)]?.focus();
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          item.click();
        } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault();
          const rect = item.getBoundingClientRect();
          callbacks.openTagContextMenu(
            { preventDefault() {}, stopPropagation() {}, clientX: rect.left + 40, clientY: rect.bottom },
            name,
            sha
          );
        }
      });
    });

    listEl.querySelectorAll('.mgg-tag-item-del').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const tagName = btn.getAttribute('data-del-tag');
        const tagSha = btn.getAttribute('data-del-sha');
        MGG.dialogs.openDeleteTagDialog(tagName, tagSha);
      });
    });
  }

  function renderBranchSidebar() {
    const listEl = ui.overlay?.querySelector('#mgg-branch-list');
    const countEl = ui.overlay?.querySelector('#mgg-branch-count');
    if (!listEl || !countEl) return;

    const orderedSelected = MGG.getOrderedSelectedBranches();
    const colorByBranch = new Map();
    orderedSelected.forEach((name, idx) => colorByBranch.set(name, MGG.getBranchColor(idx)));

    countEl.textContent = `${state.selectedBranches.size}/${state.branches.length}`;
    renderPrefixChips();
    renderTagsSidebar();

    const filtered = state.branches.filter((b) =>
      b.name.toLowerCase().includes(state.branchFilter)
    );

    if (filtered.length === 0) {
      listEl.innerHTML =
        '<div class="mgg-empty-state" style="padding:16px;">Sin ramas coincidentes</div>';
      return;
    }

    const treeRoot = MGG.buildBranchTree(filtered);

    function renderBranchRowHtml(leafName, branch) {
      const isChecked = state.selectedBranches.has(branch.name);
      const color = isChecked ? colorByBranch.get(branch.name) : '#194d26';
      const dotShadow = isChecked ? `0 0 6px ${color}` : 'none';
      const dateStr = MGG.formatShortDate(branch.timestamp);
      const dateHtml = dateStr
        ? `<span class="mgg-branch-date">${MGG.escapeHtml(dateStr)}</span>`
        : '';

      return `
        <label class="mgg-branch-item ${
          isChecked ? 'mgg-selected' : ''
        }" data-mgg-ctx="1" tabindex="0" data-branch-row="${MGG.escapeHtml(
        branch.name
      )}" title="${MGG.escapeHtml(branch.name)} (Clic derecho para opciones)">
          <input type="checkbox" class="mgg-branch-chk" data-branch="${MGG.escapeHtml(
            branch.name
          )}" ${isChecked ? 'checked' : ''} />
          <span class="mgg-color-dot" style="background:${color}; box-shadow:${dotShadow};"></span>
          <span class="mgg-branch-name">${MGG.escapeHtml(leafName)}</span>
          ${dateHtml}
        </label>
      `;
    }

    function renderNodeHtml(node) {
      let html = '';

      for (const folder of node.sortedFolders) {
        const isCollapsed = !state.branchFilter && state.collapsedFolders.has(folder.fullPrefix);
        const total = folder.allBranches.length;
        const selectedCount = folder.allBranches.filter((b) =>
          state.selectedBranches.has(b.name)
        ).length;
        const allChecked = total > 0 && selectedCount === total;
        const indeterminate = selectedCount > 0 && selectedCount < total;

        html += `
          <div class="mgg-tree-folder">
            <div class="mgg-tree-folder-row" tabindex="0" data-folder-row="${MGG.escapeHtml(folder.fullPrefix)}" title="${MGG.escapeHtml(
              folder.fullPrefix
            )} (${selectedCount}/${total})">
              <button type="button" class="mgg-tree-toggle" data-folder="${MGG.escapeHtml(
                folder.fullPrefix
              )}">${isCollapsed ? '▸' : '▾'}</button>
              <input type="checkbox" class="mgg-folder-chk" data-folder="${MGG.escapeHtml(
                folder.fullPrefix
              )}" ${allChecked ? 'checked' : ''} data-indeterminate="${
          indeterminate ? '1' : '0'
        }" />
              <span class="mgg-tree-folder-name" data-folder="${MGG.escapeHtml(
                folder.fullPrefix
              )}">${MGG.escapeHtml(folder.name)}/</span>
              <span class="mgg-tree-count">${selectedCount}/${total}</span>
            </div>
            <div class="mgg-tree-children ${isCollapsed ? 'mgg-collapsed' : ''}">
              ${renderNodeHtml(folder)}
            </div>
          </div>
        `;
      }

      for (const item of node.branches) {
        html += renderBranchRowHtml(item.leafName, item.branch);
      }

      return html;
    }

    listEl.innerHTML = renderNodeHtml(treeRoot);

    listEl.querySelectorAll('.mgg-folder-chk').forEach((chk) => {
      if (chk.getAttribute('data-indeterminate') === '1') chk.indeterminate = true;
      chk.addEventListener('change', (e) => {
        const prefix = e.target.getAttribute('data-folder');
        const shouldAdd = e.target.checked;
        state.branches.forEach((b) => {
          if (b.name.startsWith(prefix)) {
            if (shouldAdd) state.selectedBranches.add(b.name);
            else state.selectedBranches.delete(b.name);
          }
        });
        MGG.saveCurrentRepoConfig();
        renderBranchSidebar();
        callbacks.loadSelectedBranchesCommits();
      });
    });

    const toggleFolder = (prefix) => {
      if (state.collapsedFolders.has(prefix)) state.collapsedFolders.delete(prefix);
      else state.collapsedFolders.add(prefix);
      MGG.saveCurrentRepoConfig();
      renderBranchSidebar();
    };

    listEl.querySelectorAll('.mgg-tree-toggle, .mgg-tree-folder-name').forEach((el) => {
      el.addEventListener('click', () => {
        toggleFolder(el.getAttribute('data-folder'));
      });
    });

    listEl.querySelectorAll('.mgg-branch-chk').forEach((checkbox) => {
      checkbox.addEventListener('change', (e) => {
        const name = e.target.getAttribute('data-branch');
        if (e.target.checked) state.selectedBranches.add(name);
        else state.selectedBranches.delete(name);
        MGG.saveCurrentRepoConfig();
        renderBranchSidebar();
        callbacks.loadSelectedBranchesCommits();
      });
    });

    listEl.querySelectorAll('.mgg-branch-item[data-branch-row]').forEach((row) => {
      row.addEventListener('contextmenu', (e) => {
        const branchName = row.getAttribute('data-branch-row');
        callbacks.openBranchContextMenu(e, branchName);
      });
    });

    // Navegación con flechas y Enter/Espacio en el árbol de ramas
    const visibleTreeRows = () =>
      Array.from(listEl.querySelectorAll('.mgg-tree-folder-row, .mgg-branch-item')).filter(
        (el) => el.offsetParent !== null
      );

    visibleTreeRows().forEach((rowEl) => {
      rowEl.addEventListener('keydown', (e) => {
        const rows = visibleTreeRows();
        const curIdx = rows.indexOf(rowEl);

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          rows[Math.min(rows.length - 1, curIdx + 1)]?.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          rows[Math.max(0, curIdx - 1)]?.focus();
        } else if (rowEl.classList.contains('mgg-tree-folder-row')) {
          const prefix = rowEl.getAttribute('data-folder-row');
          if (e.key === 'ArrowRight' && state.collapsedFolders.has(prefix)) {
            e.preventDefault();
            toggleFolder(prefix);
            listEl.querySelector(`.mgg-tree-folder-row[data-folder-row="${CSS.escape(prefix)}"]`)?.focus();
          } else if (e.key === 'ArrowLeft' && !state.collapsedFolders.has(prefix)) {
            e.preventDefault();
            toggleFolder(prefix);
            listEl.querySelector(`.mgg-tree-folder-row[data-folder-row="${CSS.escape(prefix)}"]`)?.focus();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            toggleFolder(prefix);
            listEl.querySelector(`.mgg-tree-folder-row[data-folder-row="${CSS.escape(prefix)}"]`)?.focus();
          } else if (e.key === ' ' && e.target === rowEl) {
            e.preventDefault();
            rowEl.querySelector('.mgg-folder-chk')?.click();
          }
        } else if (rowEl.classList.contains('mgg-branch-item')) {
          const branchName = rowEl.getAttribute('data-branch-row');
          if ((e.key === 'Enter' || e.key === ' ') && e.target === rowEl) {
            e.preventDefault();
            rowEl.querySelector('.mgg-branch-chk')?.click();
          } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault();
            const rect = rowEl.getBoundingClientRect();
            callbacks.openBranchContextMenu(
              { preventDefault() {}, stopPropagation() {}, clientX: rect.left + 40, clientY: rect.bottom },
              branchName
            );
          }
        }
      });
    });
  }

  // =====================================================================
  // 4. REDIMENSIONADORES DE DRAWERS / SIDEBAR Y PANEL INFERIOR (30% / 70%)
  // =====================================================================

  function bindPanelResizers() {
    const sidebar = ui.overlay?.querySelector('#mgg-sidebar');
    const sidebarHandle = ui.overlay?.querySelector('#mgg-sidebar-resizer');
    if (sidebar && sidebarHandle) {
      sidebar.style.width = `${state.sidebarWidth}px`;
      MGG.dialogs.bindResizer({
        handle: sidebarHandle,
        axis: 'x',
        getStartValue: () => sidebar.getBoundingClientRect().width,
        applyValue: (val) => {
          const maxW = Math.round(window.innerWidth * 0.55);
          const nextW = Math.min(maxW, Math.max(180, Math.round(val)));
          state.sidebarWidth = nextW;
          sidebar.style.width = `${nextW}px`;
        },
        resetValue: () => {
          state.sidebarWidth = 280;
          sidebar.style.width = '280px';
        }
      });
    }

    const tagsSection = ui.overlay?.querySelector('#mgg-tags-section');
    const tagsHandle = ui.overlay?.querySelector('#mgg-tags-resizer');
    if (tagsSection && tagsHandle) {
      tagsSection.style.height = `${state.tagsHeight}px`;
      MGG.dialogs.bindResizer({
        handle: tagsHandle,
        axis: 'y',
        invert: true,
        canResize: () => !state.tagsCollapsed,
        getStartValue: () => tagsSection.getBoundingClientRect().height,
        applyValue: (val) => {
          const maxH = Math.round(window.innerHeight * 0.6);
          const nextH = Math.min(maxH, Math.max(60, Math.round(val)));
          state.tagsHeight = nextH;
          tagsSection.style.height = `${nextH}px`;
        },
        resetValue: () => {
          state.tagsHeight = 155;
          tagsSection.style.height = '155px';
        }
      });
    }

  }

  function bindDetailPanelResizers(panel) {
    const topHandle = panel.querySelector('.mgg-detail-resizer');
    if (topHandle) {
      MGG.dialogs.bindResizer({
        handle: topHandle,
        axis: 'y',
        invert: true,
        getStartValue: () => panel.getBoundingClientRect().height,
        applyValue: (val) => {
          const maxH = Math.round(window.innerHeight * 0.78);
          const nextH = Math.min(maxH, Math.max(150, Math.round(val)));
          state.detailHeight = nextH;
          panel.style.height = `${nextH}px`;
        },
        resetValue: () => {
          state.detailHeight = 290;
          panel.style.height = '290px';
        }
      });
    }

    const leftPane = panel.querySelector('.mgg-detail-left');
    const bodyEl = panel.querySelector('.mgg-detail-body');
    const vHandle = panel.querySelector('.mgg-detail-v-resizer');
    if (leftPane && bodyEl && vHandle) {
      const initialPct =
        typeof state.detailLeftWidth === 'number' &&
        state.detailLeftWidth >= 15 &&
        state.detailLeftWidth <= 75
          ? state.detailLeftWidth
          : 30;
      leftPane.style.width = `${initialPct}%`;

      MGG.dialogs.bindResizer({
        handle: vHandle,
        axis: 'x',
        getStartValue: () => 0,
        applyValue: (_, ev) => {
          const bodyRect = bodyEl.getBoundingClientRect();
          if (!bodyRect.width) return;
          const rawPct = ((ev.clientX - bodyRect.left) / bodyRect.width) * 100;
          const nextPct = Math.min(72, Math.max(18, Math.round(rawPct)));
          state.detailLeftWidth = nextPct;
          leftPane.style.width = `${nextPct}%`;
        },
        resetValue: () => {
          state.detailLeftWidth = 30;
          leftPane.style.width = '30%';
        }
      });
    }

    const msgEl = panel.querySelector('.mgg-detail-msg');
    const msgHandle = panel.querySelector('.mgg-detail-msg-resizer');
    if (msgEl && msgHandle) {
      msgEl.style.height = `${state.detailMsgHeight}px`;
      MGG.dialogs.bindResizer({
        handle: msgHandle,
        axis: 'y',
        getStartValue: () => msgEl.getBoundingClientRect().height,
        applyValue: (val) => {
          const nextH = Math.min(360, Math.max(34, Math.round(val)));
          state.detailMsgHeight = nextH;
          msgEl.style.height = `${nextH}px`;
        },
        resetValue: () => {
          state.detailMsgHeight = 72;
          msgEl.style.height = '72px';
        }
      });
    }
  }

  function renderInlineFilesList(panel) {
    const listEl = panel.querySelector('#mgg-detail-files-list');
    if (!listEl) return;

    const q = detailState.fileFilter;
    const entries = detailState.files
      .map((file, idx) => ({ file, idx }))
      .filter(({ file }) => !q || file.filename.toLowerCase().includes(q));

    if (entries.length === 0) {
      listEl.innerHTML =
        '<div style="font-size:11px; color:#55bd6d; padding:8px;">Sin archivos coincidentes</div>';
      return;
    }

    const isMulti = detailState.commits.length > 1;

    listEl.innerHTML = entries
      .map(({ file, idx }) => {
        const isActive = idx === detailState.selectedFileIdx;
        const lastSlash = file.filename.lastIndexOf('/');
        const baseName = lastSlash !== -1 ? file.filename.slice(lastSlash + 1) : file.filename;
        const dirName = lastSlash !== -1 ? file.filename.slice(0, lastSlash) : '';
        const status = file.status || 'M';
        const multiCountBadge =
          isMulti && file.entries.length > 1
            ? `<span class="mgg-file-commit-count" title="Tocado en ${file.entries.length} commits">×${file.entries.length}</span>`
            : '';

        return `
          <div tabindex="0" class="mgg-exp-file-item ${
            isActive ? 'mgg-file-active' : ''
          }" data-mgg-ctx="1" data-inline-file-idx="${idx}" title="${MGG.escapeHtml(
          file.filename
        )} (Clic para ver diff | Doble clic para pantalla completa | Clic derecho para opciones)">
            <span class="mgg-file-status mgg-st-${MGG.escapeHtml(status)}">${MGG.escapeHtml(
          status
        )}</span>
            <div class="mgg-file-name-wrap">
              <span class="mgg-file-base">${MGG.escapeHtml(baseName)}</span>
              ${dirName ? `<span class="mgg-file-dir">${MGG.escapeHtml(dirName)}</span>` : ''}
            </div>
            ${multiCountBadge}
            <div class="mgg-file-nums">
              ${file.additions ? `<span class="mgg-stat-add">+${file.additions}</span>` : ''}
              ${file.deletions ? `<span class="mgg-stat-del">-${file.deletions}</span>` : ''}
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-inline-file-idx]').forEach((row) => {
      const idx = Number(row.getAttribute('data-inline-file-idx'));

      row.addEventListener('click', () => {
        if (Number.isNaN(idx)) return;
        detailState.selectedFileIdx = idx;
        renderInlineFilesList(panel);
        renderInlineFileDiff(panel);
        panel.querySelector(`[data-inline-file-idx="${idx}"]`)?.focus({ preventScroll: true });
      });

      row.addEventListener('keydown', (e) => {
        const rows = Array.from(listEl.querySelectorAll('[data-inline-file-idx]'));
        const pos = rows.indexOf(row);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const nextPos =
            e.key === 'ArrowDown'
              ? Math.min(rows.length - 1, pos + 1)
              : Math.max(0, pos - 1);
          const nextIdx = Number(rows[nextPos]?.getAttribute('data-inline-file-idx'));
          if (!Number.isNaN(nextIdx)) {
            detailState.selectedFileIdx = nextIdx;
            renderInlineFilesList(panel);
            renderInlineFileDiff(panel);
            const focused = panel.querySelector(`[data-inline-file-idx="${nextIdx}"]`);
            focused?.focus({ preventScroll: true });
            focused?.scrollIntoView({ block: 'nearest' });
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const file = detailState.files[idx];
          const primaryCommit = file?.entries?.[0]?.commit || detailState.commits[0];
          if (file && primaryCommit) MGG.explorer.openForCommit(primaryCommit, file.filename);
        }
      });

      row.addEventListener('dblclick', () => {
        const file = detailState.files[idx];
        const primaryCommit = file?.entries?.[0]?.commit || detailState.commits[0];
        if (file && primaryCommit) MGG.explorer.openForCommit(primaryCommit, file.filename);
      });

      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const file = detailState.files[idx];
        if (!file) return;
        detailState.selectedFileIdx = idx;
        renderInlineFilesList(panel);
        renderInlineFileDiff(panel);
        const primaryCommit = file.entries?.[0]?.commit || detailState.commits[0];

        MGG.dialogs.openContextMenu(e.clientX, e.clientY, `Archivo: ${file.filename}`, [
          {
            icon: '📂',
            label: 'Abrir en Explorador completo',
            onClick: () => {
              if (primaryCommit) MGG.explorer.openForCommit(primaryCommit, file.filename);
            }
          },
          {
            icon: '🕒',
            label: 'Ver historial de este archivo',
            variant: 'cyan',
            onClick: () => {
              if (primaryCommit) {
                MGG.explorer.openForCommit(primaryCommit, file.filename, false, 'history');
              }
            }
          },
          {
            icon: '📋',
            label: 'Copiar ruta del archivo',
            onClick: () => {
              navigator.clipboard?.writeText(file.filename);
              callbacks.setStatus(`Ruta copiada: ${file.filename}`);
            }
          },
          {
            icon: '↗',
            label: 'Ver archivo en GitHub',
            onClick: () => {
              if (file.blobUrl) window.open(file.blobUrl, '_blank', 'noopener,noreferrer');
            }
          }
        ]);
      });
    });
  }

  function renderInlineFileDiff(panel) {
    const pathEl = panel.querySelector('#mgg-detail-diff-path');
    const viewerEl = panel.querySelector('#mgg-detail-diff-viewer');
    const blobLink = panel.querySelector('#mgg-detail-blob-link');
    const splitBtn = panel.querySelector('#mgg-detail-view-split');
    const unifiedBtn = panel.querySelector('#mgg-detail-view-unified');

    if (splitBtn) splitBtn.classList.toggle('mgg-tab-active', state.diffViewMode === 'split');
    if (unifiedBtn) unifiedBtn.classList.toggle('mgg-tab-active', state.diffViewMode === 'unified');

    const file = detailState.files[detailState.selectedFileIdx];
    if (!file) {
      if (pathEl) pathEl.textContent = 'Sin archivos modificados';
      if (blobLink) blobLink.style.display = 'none';
      if (viewerEl) {
        viewerEl.innerHTML =
          '<div class="mgg-empty-state" style="padding:20px;">No hay cambios de archivo visibles en la selección actual.</div>';
      }
      return;
    }

    const label = file.previousFilename
      ? `${file.previousFilename} → ${file.filename}`
      : file.filename;
    if (pathEl) {
      pathEl.textContent = label;
      pathEl.title = label;
    }
    if (blobLink) {
      blobLink.style.display = 'inline-flex';
      blobLink.href = file.blobUrl || '#';
    }

    if (detailState.commits.length <= 1) {
      const entry = file.entries[0];
      const patch = entry?.file?.patch || '';
      if (!patch) {
        viewerEl.innerHTML = `
          <div class="mgg-empty-state" style="padding:18px;">
            Sin diff de texto para <strong>${MGG.escapeHtml(file.filename)}</strong> (archivo binario o sin cambios de contenido).
          </div>
        `;
        return;
      }
      viewerEl.innerHTML = MGG.diff.renderDiffHtml(patch, state.diffViewMode);
      viewerEl.scrollTop = 0;
      return;
    }

    const sectionsHtml = file.entries
      .map(({ commit, file: cFile }, eIdx) => {
        const diffBlock = cFile.patch
          ? MGG.diff.renderDiffHtml(cFile.patch, state.diffViewMode)
          : '<div class="mgg-empty-state" style="padding:12px;">Sin diff de texto en este commit (archivo binario o renombrado).</div>';

        return `
          <div class="mgg-multi-commit-banner">
            <div class="mgg-multi-commit-banner-meta">
              <span class="mgg-detail-sha">${MGG.escapeHtml(commit.shortSha)}</span>
              <span>${MGG.escapeHtml(commit.subject)}</span>
              <span style="color:#65b878;">(${MGG.escapeHtml(commit.author)} · ${MGG.escapeHtml(
          MGG.formatDate(commit.date)
        )})</span>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
              <span class="mgg-stat-add">+${cFile.additions || 0}</span>
              <span class="mgg-stat-del">-${cFile.deletions || 0}</span>
              <button type="button" class="mgg-btn mgg-btn-sm mgg-open-entry-exp" data-entry-idx="${eIdx}">Abrir ↗</button>
            </div>
          </div>
          ${diffBlock}
        `;
      })
      .join('');

    viewerEl.innerHTML = sectionsHtml;
    viewerEl.scrollTop = 0;

    viewerEl.querySelectorAll('.mgg-open-entry-exp').forEach((btn) => {
      btn.addEventListener('click', () => {
        const eIdx = Number(btn.getAttribute('data-entry-idx'));
        const entry = file.entries[eIdx];
        if (entry?.commit) MGG.explorer.openForCommit(entry.commit, file.filename);
      });
    });
  }

  async function showSelectionDetails() {
    const panel = ui.overlay?.querySelector('#mgg-detail-panel');
    if (!panel) return;
    if (!state.repo) {
      panel.classList.remove('mgg-visible');
      return;
    }

    const selectedCommits = state.orderedCommits.filter((c) => state.selectedShas.has(c.sha));
    if (selectedCommits.length === 0) {
      panel.classList.remove('mgg-visible');
      return;
    }

    const { owner, repo } = state.repo;
    const isMulti = selectedCommits.length > 1;
    const primaryCommit =
      (state.activeSha && state.commitMap.get(state.activeSha)) || selectedCommits[0];
    const selectionKey = selectedCommits.map((c) => c.sha).join(',');

    detailState.selectionKey = selectionKey;
    detailState.commits = selectedCommits;
    detailState.files = [];
    detailState.selectedFileIdx = 0;
    detailState.fileFilter = '';

    let topMetaHtml = '';
    let topActionsHtml = '';
    let descriptionText = '';

    if (!isMulti) {
      const commit = primaryCommit;
      const parentsText =
        commit.parents.length > 0
          ? commit.parents.map((p) => p.slice(0, 7)).join(', ')
          : 'Raíz (sin padres)';
      const branchesText = Array.from(commit.branches || []).join(', ');
      const tags = MGG.getTagsForSha(commit.sha);
      const tagsHtml =
        tags.length > 0
          ? tags
              .map(
                (t) =>
                  `<span class="mgg-tag-pill" data-mgg-ctx="1" data-pill-tag="${MGG.escapeHtml(
                    t
                  )}" data-pill-sha="${MGG.escapeHtml(
                    commit.sha
                  )}" title="Tag: ${MGG.escapeHtml(t)} (Clic derecho para eliminar)">🏷 ${MGG.escapeHtml(
                    t
                  )}</span>`
              )
              .join('')
          : '';
      const prNum = MGG.extractPrNumberFromMessage(commit.message);
      const prRevertLabel = prNum ? `↺ Revert PR #${prNum}` : '↺ PR Revert';
      const suggestedHeadBranch =
        commit.headBranches?.[0] || Array.from(commit.branches || [])[0] || '';

      const revRel = MGG.getRevertRelationForSha(commit.sha);
      const revertRelHtmlParts = [];
      if (revRel.reverts) {
        const tSha = revRel.reverts.targetSha;
        const lbl = tSha
          ? `🎯 Revierte a ${tSha.slice(0, 7)}`
          : revRel.reverts.rawSha
            ? `🎯 Revierte a ${revRel.reverts.rawSha.slice(0, 7)}`
            : revRel.reverts.prNum
              ? `🎯 Revierte PR #${revRel.reverts.prNum}`
              : '↺ Commit de Revert';
        revertRelHtmlParts.push(
          `<button type="button" class="mgg-revert-tag mgg-detail-revert-jump" data-jump-sha="${MGG.escapeHtml(
            tSha || ''
          )}" data-raw-sha="${MGG.escapeHtml(revRel.reverts.rawSha || '')}" data-pr-num="${
            revRel.reverts.prNum || ''
          }" title="Ir al commit original revertido">${MGG.escapeHtml(lbl)}</button>`
        );
      }
      for (const rSha of revRel.revertedBy) {
        revertRelHtmlParts.push(
          `<button type="button" class="mgg-reverted-tag mgg-detail-revert-jump" data-jump-sha="${MGG.escapeHtml(
            rSha
          )}" title="Ir al commit que hizo el Revert">⚠ Revertido por ${MGG.escapeHtml(
            rSha.slice(0, 7)
          )}</button>`
        );
      }
      if (revRel.recentRevert && revRel.revertedBy.length === 0) {
        revertRelHtmlParts.push(
          `<a href="${MGG.escapeHtml(
            revRel.recentRevert.url || '#'
          )}" target="_blank" rel="noopener noreferrer" class="mgg-reverted-tag" title="PR de Revert iniciado en esta sesión">↺ Revert PR #${
            revRel.recentRevert.prNum || ''
          } iniciado ↗</a>`
        );
      }
      const revertRelHtml = revertRelHtmlParts.join('');

      topMetaHtml = `
        <span class="mgg-detail-sha">${MGG.escapeHtml(commit.shortSha)}</span>
        ${tagsHtml}
        ${revertRelHtml}
        <span style="color:#65b878;">Padres (${commit.parents.length}): ${MGG.escapeHtml(
        parentsText
      )}</span>
        <span style="color:#65b878;">Autor: ${MGG.escapeHtml(commit.author)} (${MGG.escapeHtml(
        MGG.formatDate(commit.date)
      )})</span>
        <span style="color:#00f0ff;">Ramas: ${MGG.escapeHtml(branchesText)}</span>
      `;

      topActionsHtml = `
        <button type="button" id="mgg-open-explorer-btn" class="mgg-btn mgg-btn-sm">📂 Pantalla completa</button>
        <button type="button" id="mgg-detail-create-pr-btn" class="mgg-btn mgg-btn-sm mgg-btn-cyan" title="Crear Pull Request desde ${MGG.escapeHtml(
          suggestedHeadBranch || 'una rama'
        )}">🔀 Crear PR</button>
        <button type="button" id="mgg-create-tag-btn" class="mgg-btn mgg-btn-sm mgg-btn-tag">🏷 Crear Tag</button>
        <button type="button" id="mgg-pr-revert-btn" class="mgg-btn mgg-btn-sm mgg-btn-cyan">${MGG.escapeHtml(
          prRevertLabel
        )}</button>
        <button type="button" id="mgg-copy-sha" class="mgg-btn mgg-btn-sm">Copiar SHA</button>
        <a href="${MGG.escapeHtml(
          commit.htmlUrl
        )}" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sm">GitHub ↗</a>
      `;

      descriptionText = commit.message;
    } else {
      const authors = Array.from(new Set(selectedCommits.map((c) => c.author)));
      const authorsText =
        authors.length <= 3
          ? authors.join(', ')
          : `${authors.slice(0, 3).join(', ')} +${authors.length - 3}`;

      topMetaHtml = `
        <span class="mgg-multi-badge">${selectedCommits.length} COMMITS SELECCIONADOS</span>
        <span style="color:#65b878;">Autores: ${MGG.escapeHtml(authorsText)}</span>
        <span style="color:#00f0ff;">Rango: ${MGG.escapeHtml(
          selectedCommits[selectedCommits.length - 1].shortSha
        )} … ${MGG.escapeHtml(selectedCommits[0].shortSha)}</span>
      `;

      topActionsHtml = `
        <button type="button" id="mgg-open-explorer-btn" class="mgg-btn mgg-btn-sm">📂 Explorar activo</button>
        <button type="button" id="mgg-copy-sha" class="mgg-btn mgg-btn-sm">Copiar SHAs (${selectedCommits.length})</button>
        <button type="button" id="mgg-clear-multi-btn" class="mgg-btn mgg-btn-sm mgg-btn-close">✕ Limpiar selección</button>
      `;

      descriptionText = selectedCommits
        .map((c) => `• ${c.shortSha} | ${c.author} (${MGG.formatDate(c.date)})\n  ${c.subject}`)
        .join('\n');
    }

    panel.style.height = `${state.detailHeight}px`;
    panel.innerHTML = `
      <div class="mgg-detail-resizer" title="Arrastra para redimensionar panel de detalle (doble clic restablece)"></div>
      <div class="mgg-detail-top">
        <div class="mgg-detail-meta">${topMetaHtml}</div>
        <div class="mgg-detail-actions">${topActionsHtml}</div>
      </div>

      <div class="mgg-detail-body">
        <div class="mgg-detail-left">
          <pre class="mgg-detail-msg">${MGG.escapeHtml(descriptionText)}</pre>
          <div class="mgg-detail-msg-resizer" title="Arrastra para redimensionar descripción vs lista de archivos"></div>
          <div class="mgg-detail-files-head">
            <span>${isMulti ? 'ARCHIVOS COMBINADOS' : 'ARCHIVOS MODIFICADOS'}</span>
            <span id="mgg-detail-files-stats" style="color:#00f0ff;">Cargando...</span>
          </div>
          <input
            type="text"
            id="mgg-detail-files-filter"
            class="mgg-input mgg-detail-files-filter"
            placeholder="Filtrar archivos..."
          />
          <div id="mgg-detail-files-list" class="mgg-detail-files-list">
            <div style="font-size:11px; color:#55bd6d; padding:8px;">Cargando archivos modificados (${
              selectedCommits.length
            } commit${isMulti ? 's' : ''})...</div>
          </div>
        </div>

        <div class="mgg-detail-v-resizer" title="Arrastra para redimensionar izquierda (30%) vs derecha (70%) — Doble clic restablece"></div>

        <div class="mgg-detail-right">
          <div class="mgg-detail-diff-bar">
            <span id="mgg-detail-diff-path" class="mgg-detail-diff-path">Cargando cambios...</span>
            <div class="mgg-detail-diff-controls">
              <button type="button" id="mgg-detail-view-split" class="mgg-tab-btn">Split</button>
              <button type="button" id="mgg-detail-view-unified" class="mgg-tab-btn">Unificado</button>
              <button type="button" id="mgg-detail-file-history-btn" class="mgg-btn mgg-btn-sm" title="Abrir historial completo de este archivo">🕒 Historial</button>
              <a id="mgg-detail-blob-link" href="#" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sm" style="display:none;">Archivo ↗</a>
            </div>
          </div>
          <div id="mgg-detail-diff-viewer" class="mgg-detail-diff-viewer">
            <div class="mgg-empty-state" style="padding:20px;">Leyendo diff de la selección...</div>
          </div>
        </div>
      </div>
    `;

    panel.classList.add('mgg-visible');
    bindDetailPanelResizers(panel);

    panel.querySelectorAll('.mgg-detail-revert-jump').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tSha = btn.getAttribute('data-jump-sha');
        const rawSha = btn.getAttribute('data-raw-sha');
        const pNum = Number(btn.getAttribute('data-pr-num'));
        if (tSha && callbacks.selectAndScrollToSha(tSha)) return;
        if (rawSha) {
          MGG.explorer.openForCommit(rawSha);
        } else if (pNum > 0 && state.repo) {
          window.open(
            `https://github.com/${state.repo.owner}/${state.repo.repo}/pull/${pNum}`,
            '_blank',
            'noopener,noreferrer'
          );
        }
      });
    });

    panel.querySelectorAll('.mgg-tag-pill[data-pill-tag]').forEach((pill) => {
      pill.addEventListener('contextmenu', (e) => {
        callbacks.openTagContextMenu(
          e,
          pill.getAttribute('data-pill-tag'),
          pill.getAttribute('data-pill-sha')
        );
      });
    });

    panel.querySelector('#mgg-open-explorer-btn')?.addEventListener('click', () => {
      const currentFile = detailState.files[detailState.selectedFileIdx];
      const targetCommit = currentFile?.entries?.[0]?.commit || primaryCommit;
      MGG.explorer.openForCommit(targetCommit, currentFile?.filename || '', false, 'diff');
    });

    if (!isMulti) {
      const suggestedHeadBranch =
        primaryCommit.headBranches?.[0] || Array.from(primaryCommit.branches || [])[0] || '';
      const prNum = MGG.extractPrNumberFromMessage(primaryCommit.message);

      panel.querySelector('#mgg-detail-create-pr-btn')?.addEventListener('click', () => {
        MGG.dialogs.openCreatePrDialog({ head: suggestedHeadBranch });
      });

      panel.querySelector('#mgg-create-tag-btn')?.addEventListener('click', () => {
        MGG.dialogs.openCreateTagDialog(primaryCommit);
      });

      panel.querySelector('#mgg-pr-revert-btn')?.addEventListener('click', () => {
        MGG.dialogs.openPrRevertDialog(primaryCommit, prNum);
      });
    } else {
      panel
        .querySelector('#mgg-clear-multi-btn')
        ?.addEventListener('click', callbacks.clearNavigationAndSelection);
    }

    panel.querySelector('#mgg-copy-sha')?.addEventListener('click', (e) => {
      const textToCopy = isMulti
        ? selectedCommits.map((c) => c.sha).join('\n')
        : primaryCommit.sha;
      navigator.clipboard?.writeText(textToCopy);
      const prevTxt = e.target.textContent;
      e.target.textContent = '¡Copiado!';
      setTimeout(() => {
        e.target.textContent = prevTxt;
      }, 1200);
    });

    panel.querySelector('#mgg-detail-files-filter')?.addEventListener('input', (e) => {
      detailState.fileFilter = e.target.value.toLowerCase();
      renderInlineFilesList(panel);
    });

    panel.querySelector('#mgg-detail-view-split')?.addEventListener('click', () => {
      state.diffViewMode = 'split';
      MGG.saveCurrentRepoConfig();
      renderInlineFileDiff(panel);
    });

    panel.querySelector('#mgg-detail-view-unified')?.addEventListener('click', () => {
      state.diffViewMode = 'unified';
      MGG.saveCurrentRepoConfig();
      renderInlineFileDiff(panel);
    });

    panel.querySelector('#mgg-detail-file-history-btn')?.addEventListener('click', () => {
      const currentFile = detailState.files[detailState.selectedFileIdx];
      const targetCommit = currentFile?.entries?.[0]?.commit || primaryCommit;
      MGG.explorer.openForCommit(targetCommit, currentFile?.filename || '', false, 'history');
    });

    const diffResults = [];
    const batchSize = 4;
    for (let i = 0; i < selectedCommits.length; i += batchSize) {
      const batch = selectedCommits.slice(i, i + batchSize);
      const batchRes = await Promise.all(
        batch.map(async (c) => ({
          commit: c,
          res: await MGG.github.fetchCommitDiff(owner, repo, c.sha)
        }))
      );
      if (detailState.selectionKey !== selectionKey) return;
      diffResults.push(...batchRes);
    }

    const aggregatedMap = new Map();
    let totalAdd = 0;
    let totalDel = 0;

    for (const { commit, res } of diffResults) {
      if (!res || !res.ok || !Array.isArray(res.files)) continue;
      for (const f of res.files) {
        totalAdd += f.additions || 0;
        totalDel += f.deletions || 0;

        if (!aggregatedMap.has(f.filename)) {
          aggregatedMap.set(f.filename, {
            filename: f.filename,
            previousFilename: f.previousFilename || '',
            status: f.status || 'M',
            additions: f.additions || 0,
            deletions: f.deletions || 0,
            blobUrl: f.blobUrl || '',
            entries: [{ commit, file: f }]
          });
        } else {
          const agg = aggregatedMap.get(f.filename);
          agg.additions += f.additions || 0;
          agg.deletions += f.deletions || 0;
          agg.entries.push({ commit, file: f });
        }
      }
    }

    detailState.files = Array.from(aggregatedMap.values()).sort((a, b) =>
      a.filename.localeCompare(b.filename, undefined, { sensitivity: 'base' })
    );
    detailState.selectedFileIdx = 0;

    const statsEl = panel.querySelector('#mgg-detail-files-stats');
    if (statsEl) {
      statsEl.innerHTML = `<span class="mgg-stat-files">${detailState.files.length}</span> <span class="mgg-stat-add">+${totalAdd}</span> <span class="mgg-stat-del">-${totalDel}</span>`;
    }

    renderInlineFilesList(panel);
    renderInlineFileDiff(panel);
  }

  function clearDetailState() {
    detailState.selectionKey = null;
    detailState.commits = [];
    detailState.files = [];
    detailState.selectedFileIdx = 0;
    detailState.fileFilter = '';
    ui.overlay?.querySelector('#mgg-detail-panel')?.classList.remove('mgg-visible');
  }

  function showCommitDetails(commit) {
    if (!commit) {
      callbacks.clearNavigationAndSelection();
      return;
    }
    if (!state.selectedShas.has(commit.sha)) {
      state.selectedShas = new Set([commit.sha]);
    }
    state.activeSha = commit.sha;
    showSelectionDetails();
  }

  MGG.panels = {
    renderRepoSwitcher,
    renderRepoManagerList,
    setAllRepoFoldersCollapsed,
    addRepoFromForm,
    addNewToken,
    renderTokenList,
    applyPrefixAction,
    renderPrefixChips,
    renderTagsSidebar,
    renderBranchSidebar,
    bindPanelResizers,
    showSelectionDetails,
    showCommitDetails,
    clearDetailState
  };

  Object.assign(callbacks, {
    renderBranchSidebar,
    renderRepoSwitcher,
    renderRepoManagerList,
    renderTokenList,
    showSelectionDetails,
    showCommitDetails
  });
})();
