(() => {
  if (window.__MGG_EXPLORER_INIT__) return;
  window.__MGG_EXPLORER_INIT__ = true;

  const MGG = window.MGG;
  const { state, callbacks } = MGG;

  let explorerEl = null;
  let navStack = [];

  // =====================================================================
  // 1. MONTAJE Y EVENTOS DEL EXPLORADOR
  // =====================================================================

  function mount(modalEl) {
    if (!modalEl) return;
    MGG.dialogs.mount(modalEl);

    if (!explorerEl) {
      explorerEl = document.createElement('div');
      explorerEl.id = 'mgg-explorer-overlay';
      explorerEl.className = 'mgg-explorer-overlay';
      explorerEl.innerHTML = `
        <div class="mgg-exp-header">
          <div class="mgg-exp-title">
            <button type="button" id="mgg-exp-back-btn" class="mgg-btn mgg-btn-sm" style="display:none;" title="Volver al commit anterior inspeccionado">← Volver</button>
            <span class="mgg-detail-sha" id="mgg-exp-sha"></span>
            <span class="mgg-exp-commit-meta" id="mgg-exp-meta"></span>
          </div>
          <div class="mgg-exp-toolbar">
            <span class="mgg-exp-stats" id="mgg-exp-stats"></span>
            <button type="button" id="mgg-exp-view-split" class="mgg-tab-btn">Split / Merge</button>
            <button type="button" id="mgg-exp-view-unified" class="mgg-tab-btn">Unificado</button>
            <button type="button" id="mgg-exp-tag-btn" class="mgg-btn mgg-btn-sm mgg-btn-tag" title="Crear Tag en este commit">🏷 Crear Tag</button>
            <button type="button" id="mgg-exp-revert-btn" class="mgg-btn mgg-btn-sm mgg-btn-cyan" style="display:none;" title="Revertir este Pull Request">↺ PR Revert</button>
            <a id="mgg-exp-gh-link" href="#" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sm">GitHub ↗</a>
            <button type="button" id="mgg-exp-close-btn" class="mgg-btn mgg-btn-sm mgg-btn-close">✕ Volver al Grafo</button>
          </div>
        </div>

        <div class="mgg-exp-body">
          <aside class="mgg-exp-sidebar" id="mgg-exp-sidebar">
            <div class="mgg-sidebar-resizer" id="mgg-exp-resizer" title="Arrastra para redimensionar panel de archivos (doble clic restablece)"></div>
            <div class="mgg-sidebar-title">
              <span>ARCHIVOS MODIFICADOS</span>
              <span id="mgg-exp-file-count">0</span>
            </div>
            <input
              type="text"
              id="mgg-exp-file-filter"
              class="mgg-input"
              placeholder="Filtrar archivos..."
            />
            <div class="mgg-quick-actions">
              <button type="button" id="mgg-exp-prev-file" class="mgg-btn mgg-btn-sm">▲ Ant. archivo</button>
              <button type="button" id="mgg-exp-next-file" class="mgg-btn mgg-btn-sm">▼ Sig. archivo</button>
            </div>
            <div id="mgg-exp-file-list" class="mgg-exp-file-list"></div>
          </aside>

          <section class="mgg-exp-main">
            <div class="mgg-exp-subbar">
              <div class="mgg-exp-filepath" id="mgg-exp-filepath">Selecciona un archivo</div>
              <div class="mgg-exp-tabs">
                <button type="button" id="mgg-exp-tab-diff" class="mgg-tab-btn mgg-tab-active">Diff / Merge</button>
                <button type="button" id="mgg-exp-tab-history" class="mgg-tab-btn">Historial (Quién / Cuándo)</button>
              </div>
              <div class="mgg-exp-nav" id="mgg-exp-change-nav">
                <button type="button" id="mgg-exp-prev-change" class="mgg-btn mgg-btn-sm" title="Cambio anterior">▲ Cambio</button>
                <span id="mgg-exp-change-counter">0/0</span>
                <button type="button" id="mgg-exp-next-change" class="mgg-btn mgg-btn-sm" title="Siguiente cambio">▼ Cambio</button>
                <a id="mgg-exp-blob-link" href="#" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sm">Ver archivo ↗</a>
              </div>
            </div>
            <div id="mgg-exp-viewer" class="mgg-exp-viewer"></div>
          </section>
        </div>
      `;
      modalEl.appendChild(explorerEl);
      bindExplorerEvents();
    }
  }

  function bindExplorerEvents() {
    explorerEl.querySelector('#mgg-exp-close-btn').addEventListener('click', close);

    explorerEl.querySelector('#mgg-exp-back-btn').addEventListener('click', () => {
      if (navStack.length === 0) return;
      const prev = navStack.pop();
      openForCommit(prev.commit, prev.filePath, false, 'diff');
    });

    explorerEl.querySelector('#mgg-exp-view-split').addEventListener('click', () => {
      state.diffViewMode = 'split';
      MGG.saveCurrentRepoConfig();
      syncDiffModeButtons();
      renderActiveFileViewer();
    });

    explorerEl.querySelector('#mgg-exp-view-unified').addEventListener('click', () => {
      state.diffViewMode = 'unified';
      MGG.saveCurrentRepoConfig();
      syncDiffModeButtons();
      renderActiveFileViewer();
    });

    explorerEl.querySelector('#mgg-exp-tab-diff').addEventListener('click', () => {
      state.explorer.activeTab = 'diff';
      syncTabButtons();
      renderActiveFileViewer();
    });

    explorerEl.querySelector('#mgg-exp-tab-history').addEventListener('click', () => {
      state.explorer.activeTab = 'history';
      syncTabButtons();
      renderActiveFileViewer();
    });

    explorerEl.querySelector('#mgg-exp-file-filter').addEventListener('input', (e) => {
      state.explorer.fileFilter = e.target.value.toLowerCase();
      renderFileList();
    });

    explorerEl.querySelector('#mgg-exp-prev-file').addEventListener('click', () => stepFile(-1));
    explorerEl.querySelector('#mgg-exp-next-file').addEventListener('click', () => stepFile(1));
    explorerEl.querySelector('#mgg-exp-prev-change').addEventListener('click', () => stepChange(-1));
    explorerEl.querySelector('#mgg-exp-next-change').addEventListener('click', () => stepChange(1));

    explorerEl.querySelector('#mgg-exp-tag-btn').addEventListener('click', () => {
      if (state.explorer.commit) MGG.dialogs.openCreateTagDialog(state.explorer.commit);
    });

    explorerEl.querySelector('#mgg-exp-revert-btn').addEventListener('click', () => {
      if (!state.explorer.commit) return;
      const prNum = MGG.extractPrNumberFromMessage(state.explorer.commit.message);
      MGG.dialogs.openPrRevertDialog(state.explorer.commit, prNum);
    });

    // Trampa de foco Tab dentro del explorador a pantalla completa
    explorerEl.addEventListener('keydown', (e) => {
      if (!isOpen() || MGG.dialogs.isDialogOpen() || MGG.dialogs.isContextMenuOpen()) return;
      if (e.key !== 'Tab') return;
      const focusables = Array.from(
        explorerEl.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]'
        )
      ).filter((el) => el.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || !explorerEl.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !explorerEl.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    });

    const sidebar = explorerEl.querySelector('#mgg-exp-sidebar');
    const handle = explorerEl.querySelector('#mgg-exp-resizer');
    MGG.dialogs.bindResizer({
      handle,
      axis: 'x',
      getStartValue: () => sidebar.getBoundingClientRect().width,
      applyValue: (val) => {
        const nextW = Math.min(820, Math.max(180, Math.round(val)));
        state.explorerSidebarWidth = nextW;
        sidebar.style.width = `${nextW}px`;
      },
      resetValue: () => {
        state.explorerSidebarWidth = 300;
        sidebar.style.width = '300px';
      }
    });
  }

  function syncDiffModeButtons() {
    if (!explorerEl) return;
    explorerEl
      .querySelector('#mgg-exp-view-split')
      ?.classList.toggle('mgg-tab-active', state.diffViewMode === 'split');
    explorerEl
      .querySelector('#mgg-exp-view-unified')
      ?.classList.toggle('mgg-tab-active', state.diffViewMode === 'unified');
  }

  function syncTabButtons() {
    if (!explorerEl) return;
    const isDiff = state.explorer.activeTab === 'diff';
    explorerEl.querySelector('#mgg-exp-tab-diff')?.classList.toggle('mgg-tab-active', isDiff);
    explorerEl.querySelector('#mgg-exp-tab-history')?.classList.toggle('mgg-tab-active', !isDiff);
    const navEl = explorerEl.querySelector('#mgg-exp-change-nav');
    if (navEl) navEl.style.display = isDiff ? 'inline-flex' : 'none';
  }

  function isOpen() {
    return Boolean(explorerEl && explorerEl.classList.contains('mgg-open'));
  }

  function close() {
    MGG.dialogs.closeContextMenu();
    if (!explorerEl) return;
    explorerEl.classList.remove('mgg-open');
    state.explorer.isOpen = false;
    navStack = [];
  }

  // =====================================================================
  // 2. APERTURA Y LISTADO DE ARCHIVOS
  // =====================================================================

  async function openForCommit(
    commitOrSha,
    focusFilePath = '',
    pushCurrentToStack = false,
    initialTab = 'diff'
  ) {
    if (!state.repo || !explorerEl) return;
    const { owner, repo } = state.repo;

    if (pushCurrentToStack && state.explorer.isOpen && state.explorer.commit) {
      const currFile = state.explorer.files[state.explorer.selectedFileIdx]?.filename || '';
      navStack.push({ commit: state.explorer.commit, filePath: currFile });
    }

    let commitObj =
      typeof commitOrSha === 'string' ? state.commitMap.get(commitOrSha) : commitOrSha;
    if (!commitObj) {
      const sha = String(commitOrSha || '');
      commitObj = {
        sha,
        shortSha: sha.slice(0, 7),
        subject: sha.slice(0, 7),
        message: sha,
        author: 'Desconocido',
        date: '',
        htmlUrl: `https://github.com/${owner}/${repo}/commit/${sha}`
      };
    }

    state.explorer.isOpen = true;
    state.explorer.commitSha = commitObj.sha;
    state.explorer.commit = commitObj;
    state.explorer.files = [];
    state.explorer.selectedFileIdx = 0;
    state.explorer.activeTab = initialTab === 'history' ? 'history' : 'diff';
    state.explorer.fileFilter = '';
    state.explorer.changeAnchors = [];
    state.explorer.currentChangeIdx = -1;

    const sidebar = explorerEl.querySelector('#mgg-exp-sidebar');
    if (sidebar) sidebar.style.width = `${state.explorerSidebarWidth}px`;

    const backBtn = explorerEl.querySelector('#mgg-exp-back-btn');
    backBtn.style.display = navStack.length > 0 ? 'inline-flex' : 'none';

    explorerEl.querySelector('#mgg-exp-file-filter').value = '';
    explorerEl.querySelector('#mgg-exp-sha').textContent =
      commitObj.shortSha || commitObj.sha.slice(0, 7);

    const dateFormatted = MGG.formatDate(commitObj.date);
    const metaText = `${commitObj.subject || ''}  •  ${commitObj.author || ''}${
      dateFormatted ? ` (${dateFormatted})` : ''
    }`;
    const metaEl = explorerEl.querySelector('#mgg-exp-meta');
    metaEl.textContent = metaText;
    metaEl.title = metaText;

    const ghLink = explorerEl.querySelector('#mgg-exp-gh-link');
    ghLink.href =
      commitObj.htmlUrl || `https://github.com/${owner}/${repo}/commit/${commitObj.sha}`;

    const prNum = MGG.extractPrNumberFromMessage(commitObj.message);
    const revertBtn = explorerEl.querySelector('#mgg-exp-revert-btn');
    if (prNum) {
      revertBtn.style.display = 'inline-flex';
      revertBtn.textContent = `↺ Revert PR #${prNum}`;
    } else {
      revertBtn.style.display = 'none';
    }

    explorerEl.querySelector('#mgg-exp-stats').innerHTML =
      '<span class="mgg-stat-files">Cargando...</span>';
    explorerEl.querySelector('#mgg-exp-file-count').textContent = '0';
    explorerEl.querySelector('#mgg-exp-file-list').innerHTML =
      '<div class="mgg-empty-state" style="padding:18px;">Leyendo archivos modificados...</div>';
    explorerEl.querySelector('#mgg-exp-viewer').innerHTML =
      '<div class="mgg-empty-state">Cargando diff de archivos desde GitHub...</div>';

    syncDiffModeButtons();
    syncTabButtons();
    explorerEl.classList.add('mgg-open');

    const res = await MGG.github.fetchCommitDiff(owner, repo, commitObj.sha);
    if (!state.explorer.isOpen || state.explorer.commitSha !== commitObj.sha) return;

    if (!res || !res.ok) {
      explorerEl.querySelector('#mgg-exp-stats').innerHTML =
        '<span class="mgg-stat-del">Error</span>';
      explorerEl.querySelector('#mgg-exp-viewer').innerHTML = `<div class="mgg-error-box">${MGG.escapeHtml(
        res?.error || 'No se pudieron cargar los cambios de este commit.'
      )}</div>`;
      return;
    }

    state.explorer.files = Array.isArray(res.files) ? res.files : [];
    const stats = res.stats || { additions: 0, deletions: 0, total: state.explorer.files.length };

    explorerEl.querySelector('#mgg-exp-stats').innerHTML = `
      <span class="mgg-stat-files">${stats.total} archivo(s)</span>
      <span class="mgg-stat-add">+${stats.additions}</span>
      <span class="mgg-stat-del">-${stats.deletions}</span>
    `;

    if (focusFilePath) {
      const idx = state.explorer.files.findIndex((f) => f.filename === focusFilePath);
      state.explorer.selectedFileIdx = idx !== -1 ? idx : 0;
    } else {
      state.explorer.selectedFileIdx = 0;
    }

    renderFileList();
    renderActiveFileViewer();
  }

  function getFilteredFileEntries() {
    const q = state.explorer.fileFilter;
    return state.explorer.files
      .map((file, idx) => ({ file, idx }))
      .filter(({ file }) => !q || file.filename.toLowerCase().includes(q));
  }

  function renderFileList() {
    const listEl = explorerEl.querySelector('#mgg-exp-file-list');
    const countEl = explorerEl.querySelector('#mgg-exp-file-count');
    const entries = getFilteredFileEntries();

    countEl.textContent = `${entries.length}/${state.explorer.files.length}`;

    if (entries.length === 0) {
      listEl.innerHTML =
        '<div class="mgg-empty-state" style="padding:16px;">Sin archivos coincidentes</div>';
      return;
    }

    listEl.innerHTML = entries
      .map(({ file, idx }) => {
        const isActive = idx === state.explorer.selectedFileIdx;
        const lastSlash = file.filename.lastIndexOf('/');
        const baseName = lastSlash !== -1 ? file.filename.slice(lastSlash + 1) : file.filename;
        const dirName = lastSlash !== -1 ? file.filename.slice(0, lastSlash) : '';
        const status = file.status || 'M';

        return `
          <div tabindex="0" class="mgg-exp-file-item ${
            isActive ? 'mgg-file-active' : ''
          }" data-mgg-ctx="1" data-file-idx="${idx}" title="${MGG.escapeHtml(file.filename)}">
            <span class="mgg-file-status mgg-st-${MGG.escapeHtml(status)}">${MGG.escapeHtml(
          status
        )}</span>
            <div class="mgg-file-name-wrap">
              <span class="mgg-file-base">${MGG.escapeHtml(baseName)}</span>
              ${dirName ? `<span class="mgg-file-dir">${MGG.escapeHtml(dirName)}</span>` : ''}
            </div>
            <div class="mgg-file-nums">
              ${file.additions ? `<span class="mgg-stat-add">+${file.additions}</span>` : ''}
              ${file.deletions ? `<span class="mgg-stat-del">-${file.deletions}</span>` : ''}
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('.mgg-exp-file-item').forEach((row) => {
      const idx = Number(row.getAttribute('data-file-idx'));
      row.addEventListener('click', () => {
        if (Number.isNaN(idx)) return;
        state.explorer.selectedFileIdx = idx;
        renderFileList();
        renderActiveFileViewer();
        explorerEl.querySelector(`.mgg-exp-file-item[data-file-idx="${idx}"]`)?.focus({
          preventScroll: true
        });
      });

      row.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          stepFile(1);
          explorerEl
            .querySelector(`.mgg-exp-file-item[data-file-idx="${state.explorer.selectedFileIdx}"]`)
            ?.focus({ preventScroll: true });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          stepFile(-1);
          explorerEl
            .querySelector(`.mgg-exp-file-item[data-file-idx="${state.explorer.selectedFileIdx}"]`)
            ?.focus({ preventScroll: true });
        }
      });

      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const file = state.explorer.files[idx];
        if (!file) return;
        state.explorer.selectedFileIdx = idx;
        renderFileList();
        renderActiveFileViewer();

        MGG.dialogs.openContextMenu(e.clientX, e.clientY, `Archivo: ${file.filename}`, [
          {
            icon: '📄',
            label: 'Ver Diff / Merge',
            onClick: () => {
              state.explorer.activeTab = 'diff';
              syncTabButtons();
              renderActiveFileViewer();
            }
          },
          {
            icon: '🕒',
            label: 'Ver Historial (Quién / Cuándo)',
            variant: 'cyan',
            onClick: () => {
              state.explorer.activeTab = 'history';
              syncTabButtons();
              renderActiveFileViewer();
            }
          },
          { separator: true },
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
            label: 'Abrir archivo en GitHub',
            onClick: () => {
              if (file.blobUrl) window.open(file.blobUrl, '_blank', 'noopener,noreferrer');
            }
          }
        ]);
      });
    });
  }

  function stepFile(delta) {
    const entries = getFilteredFileEntries();
    if (entries.length === 0) return;
    const pos = entries.findIndex((e) => e.idx === state.explorer.selectedFileIdx);
    const nextPos = pos === -1 ? 0 : (pos + delta + entries.length) % entries.length;
    state.explorer.selectedFileIdx = entries[nextPos].idx;
    renderFileList();
    renderActiveFileViewer();

    const activeRow = explorerEl.querySelector(
      `.mgg-exp-file-item[data-file-idx="${state.explorer.selectedFileIdx}"]`
    );
    activeRow?.scrollIntoView({ block: 'nearest' });
  }

  // =====================================================================
  // 3. VISOR DE DIFF E HISTORIAL POR ARCHIVO (CON CONTROL DE CONCURRENCIA)
  // =====================================================================

  function renderActiveFileViewer() {
    const viewer = explorerEl.querySelector('#mgg-exp-viewer');
    const pathEl = explorerEl.querySelector('#mgg-exp-filepath');
    const blobLink = explorerEl.querySelector('#mgg-exp-blob-link');
    const counterEl = explorerEl.querySelector('#mgg-exp-change-counter');

    const file = state.explorer.files[state.explorer.selectedFileIdx];
    if (!file) {
      pathEl.textContent = 'Sin archivos en este commit';
      counterEl.textContent = '0/0';
      blobLink.style.display = 'none';
      viewer.innerHTML =
        '<div class="mgg-empty-state">Este commit no contiene cambios de archivo visibles (puede ser un commit vacío o un merge sin cambios propios en el primer diff).</div>';
      return;
    }

    const label = file.previousFilename
      ? `${file.previousFilename} → ${file.filename}`
      : file.filename;
    pathEl.textContent = label;
    pathEl.title = label;

    blobLink.style.display = 'inline-flex';
    blobLink.href = file.blobUrl || '#';

    if (state.explorer.activeTab === 'history') {
      renderFileHistoryTab(file);
      return;
    }

    if (!file.patch) {
      counterEl.textContent = '0/0';
      state.explorer.changeAnchors = [];
      state.explorer.currentChangeIdx = -1;
      viewer.innerHTML = `
        <div class="mgg-empty-state">
          <p>GitHub no devolvió diff de texto para <strong>${MGG.escapeHtml(
            file.filename
          )}</strong> (archivo binario, renombrado sin cambios o diff demasiado extenso).</p>
          <p style="margin-top:10px;">
            <a href="${MGG.escapeHtml(
              file.blobUrl || '#'
            )}" target="_blank" rel="noopener noreferrer" class="mgg-btn">Abrir archivo en GitHub ↗</a>
          </p>
        </div>
      `;
      return;
    }

    viewer.innerHTML = MGG.diff.renderDiffHtml(file.patch, state.diffViewMode);

    const anchors = Array.from(viewer.querySelectorAll('.mgg-change-anchor'));
    state.explorer.changeAnchors = anchors;
    // Inicia en -1 para que el primer clic en "▼ Cambio" salte al cambio 1/N sin brincárselo
    state.explorer.currentChangeIdx = -1;
    updateChangeCounterUI();
    viewer.scrollTop = 0;
  }

  function updateChangeCounterUI() {
    const counterEl = explorerEl.querySelector('#mgg-exp-change-counter');
    const total = state.explorer.changeAnchors.length;
    const curr = state.explorer.currentChangeIdx;
    if (total === 0) {
      counterEl.textContent = '0/0';
    } else if (curr < 0) {
      counterEl.textContent = `0/${total}`;
    } else {
      counterEl.textContent = `${curr + 1}/${total}`;
    }
  }

  function stepChange(delta) {
    const anchors = state.explorer.changeAnchors;
    if (!anchors || anchors.length === 0) return;

    anchors.forEach((el) => el.classList.remove('mgg-change-active'));
    const nextIdx =
      state.explorer.currentChangeIdx === -1
        ? delta >= 0
          ? 0
          : anchors.length - 1
        : (state.explorer.currentChangeIdx + delta + anchors.length) % anchors.length;

    state.explorer.currentChangeIdx = nextIdx;
    const target = anchors[nextIdx];
    target.classList.add('mgg-change-active');
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    updateChangeCounterUI();
  }

  async function renderFileHistoryTab(file) {
    const viewer = explorerEl.querySelector('#mgg-exp-viewer');
    const { owner, repo } = state.repo;
    const sha = state.explorer.commitSha;
    const targetFilename = file.filename;

    viewer.innerHTML = `<div class="mgg-empty-state">Cargando historial de ediciones de <strong>${MGG.escapeHtml(
      targetFilename
    )}</strong>...</div>`;

    const res = await MGG.github.fetchFileHistory(owner, repo, sha, targetFilename);

    // Control de concurrencia: ignora respuestas viejas si el usuario cambió de archivo/commit/pestaña
    const activeFile = state.explorer.files[state.explorer.selectedFileIdx];
    if (
      !state.explorer.isOpen ||
      state.explorer.activeTab !== 'history' ||
      state.explorer.commitSha !== sha ||
      activeFile?.filename !== targetFilename
    ) {
      return;
    }

    if (!res || !res.ok) {
      viewer.innerHTML = `<div class="mgg-error-box">${MGG.escapeHtml(
        res?.error || 'No se pudo cargar el historial de este archivo.'
      )}</div>`;
      return;
    }

    const commits = Array.isArray(res.commits) ? res.commits : [];
    if (commits.length === 0) {
      viewer.innerHTML =
        '<div class="mgg-empty-state">Sin commits históricos encontrados para este archivo.</div>';
      return;
    }

    viewer.innerHTML = `
      <div class="mgg-history-list">
        ${commits
          .map((c) => {
            const isCurrent = c.sha === state.explorer.commitSha;
            const inGraph = state.commitMap.has(c.sha);
            return `
              <div class="mgg-history-card ${isCurrent ? 'mgg-history-current' : ''}">
                <div class="mgg-history-info">
                  <div class="mgg-history-msg" title="${MGG.escapeHtml(c.message)}">${MGG.escapeHtml(
              c.subject
            )}</div>
                  <div class="mgg-history-meta">
                    <span class="mgg-detail-sha">${MGG.escapeHtml(c.shortSha)}</span>
                    <span>Editó: <strong>${MGG.escapeHtml(c.author)}</strong></span>
                    <span>Cuándo: <strong>${MGG.escapeHtml(
                      MGG.formatDate(c.date) || 'Sin fecha'
                    )}</strong></span>
                    ${isCurrent ? '<span class="mgg-merge-tag">ACTUAL</span>' : ''}
                  </div>
                </div>
                <div style="display:flex; gap:6px; flex-shrink:0;">
                  ${
                    isCurrent
                      ? '<button type="button" class="mgg-btn mgg-btn-sm mgg-hist-back-diff">Ver Diff</button>'
                      : `<button type="button" class="mgg-btn mgg-btn-sm mgg-hist-open-diff" data-sha="${MGG.escapeHtml(
                          c.sha
                        )}">Inspeccionar Diff</button>`
                  }
                  ${
                    inGraph
                      ? `<button type="button" class="mgg-btn mgg-btn-sm mgg-btn-cyan mgg-hist-goto-graph" data-sha="${MGG.escapeHtml(
                          c.sha
                        )}">Ver en Grafo</button>`
                      : ''
                  }
                  <a href="${MGG.escapeHtml(
                    c.htmlUrl
                  )}" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sm">GitHub ↗</a>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    viewer.querySelectorAll('.mgg-hist-back-diff').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.explorer.activeTab = 'diff';
        syncTabButtons();
        renderActiveFileViewer();
      });
    });

    viewer.querySelectorAll('.mgg-hist-open-diff').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetSha = btn.getAttribute('data-sha');
        const targetCommit = commits.find((x) => x.sha === targetSha) || targetSha;
        openForCommit(targetCommit, targetFilename, true, 'diff');
      });
    });

    viewer.querySelectorAll('.mgg-hist-goto-graph').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetSha = btn.getAttribute('data-sha');
        close();
        callbacks.selectAndScrollToSha(targetSha);
      });
    });
  }

  MGG.explorer = {
    mount,
    openForCommit,
    close,
    isOpen
  };
})();
