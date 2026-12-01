(() => {
  if (window.__MGG_UI_DIALOGS_INIT__) return;
  window.__MGG_UI_DIALOGS_INIT__ = true;

  const MGG = window.MGG;
  const { state, callbacks } = MGG;

  let dialogBackdropEl = null;
  let contextMenuEl = null;

  let dialogInitialSnapshot = '';
  let dialogManualDirty = false;
  let dialogLastFocusedEl = null;
  let backdropMouseDownTarget = null;
  let menuAnchorEl = null;

  // =====================================================================
  // 1. UTILIDAD GENÉRICA PARA PANELES REDIMENSIONABLES
  // =====================================================================

  function bindResizer({
    handle,
    axis = 'x',            // 'x' | 'y'
    invert = false,
    getStartValue,
    applyValue,
    resetValue,
    canResize = () => true,
    onEnd = () => MGG.saveCurrentRepoConfig()
  }) {
    if (!handle) return;

    handle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!canResize()) return;

      const startPos = axis === 'x' ? e.clientX : e.clientY;
      const startVal = getStartValue();
      const bodyCls = axis === 'x' ? 'mgg-no-select' : 'mgg-no-select-row';

      handle.classList.add('mgg-resizing');
      document.body.classList.add(bodyCls);

      const onMove = (ev) => {
        const currPos = axis === 'x' ? ev.clientX : ev.clientY;
        const delta = (currPos - startPos) * (invert ? -1 : 1);
        applyValue(startVal + delta, ev);
      };

      const onUp = () => {
        handle.classList.remove('mgg-resizing');
        document.body.classList.remove(bodyCls);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        onEnd();
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    if (typeof resetValue === 'function') {
      handle.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        resetValue();
        onEnd();
      });
    }
  }

  // =====================================================================
  // 2. MENÚ CONTEXTUAL FLOTANTE Y ANCLADO (CON TECLADO ↑/↓/Tab/Esc)
  // =====================================================================

  function ensureContextMenu() {
    if (contextMenuEl) return;
    contextMenuEl = document.createElement('div');
    contextMenuEl.id = 'mgg-context-menu';
    contextMenuEl.className = 'mgg-ctx-menu';
    contextMenuEl.setAttribute('role', 'menu');
    document.documentElement.appendChild(contextMenuEl);

    document.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (!contextMenuEl || !contextMenuEl.classList.contains('mgg-open')) return;
      if (contextMenuEl.contains(e.target)) return;
      if (menuAnchorEl && menuAnchorEl.contains(e.target)) return;
      closeContextMenu();
    });

    contextMenuEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    contextMenuEl.addEventListener('keydown', (e) => {
      const items = Array.from(contextMenuEl.querySelectorAll('.mgg-ctx-item:not([disabled])'));
      if (items.length === 0) return;
      const idx = items.indexOf(document.activeElement);

      if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault();
        items[(idx + 1 + items.length) % items.length].focus();
      } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
        e.preventDefault();
        items[(idx - 1 + items.length) % items.length].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1].focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        const prevAnchor = menuAnchorEl;
        closeContextMenu();
        prevAnchor?.focus?.();
      }
    });
  }

  function closeContextMenu() {
    if (menuAnchorEl) {
      menuAnchorEl.classList.remove('mgg-menu-active');
      menuAnchorEl.setAttribute('aria-expanded', 'false');
      menuAnchorEl = null;
    }
    if (!contextMenuEl) return;
    contextMenuEl.classList.remove('mgg-open');
    contextMenuEl.innerHTML = '';
  }

  function isContextMenuOpen() {
    return Boolean(contextMenuEl && contextMenuEl.classList.contains('mgg-open'));
  }

  function openContextMenu(clientX, clientY, headerTitle, items = [], options = {}) {
    ensureContextMenu();
    const { anchorEl = null, forceOpen = false } = options;

    // Toggle natural si se vuelve a dar clic sobre el mismo botón superior anclado
    if (anchorEl && !forceOpen && isContextMenuOpen() && menuAnchorEl === anchorEl) {
      closeContextMenu();
      return;
    }

    closeContextMenu();

    const validItems = items.filter(Boolean);
    if (validItems.length === 0) return;

    if (anchorEl) {
      menuAnchorEl = anchorEl;
      anchorEl.classList.add('mgg-menu-active');
      anchorEl.setAttribute('aria-expanded', 'true');
    }

    const headerHtml = headerTitle
      ? `<div class="mgg-ctx-header">${MGG.escapeHtml(headerTitle)}</div>`
      : '';

    const bodyHtml = validItems
      .map((item, idx) => {
        if (item.separator) return '<div class="mgg-ctx-sep"></div>';
        if (item.groupLabel) {
          return `<div class="mgg-ctx-group-label">${MGG.escapeHtml(item.groupLabel)}</div>`;
        }

        const variantCls =
          item.variant === 'cyan'
            ? 'mgg-ctx-cyan'
            : item.variant === 'warn'
              ? 'mgg-ctx-warn'
              : item.variant === 'danger'
                ? 'mgg-ctx-danger'
                : '';
        const disabledCls = item.disabled ? 'mgg-ctx-disabled' : '';
        const checkedCls = item.checked ? 'mgg-ctx-checked' : '';
        const iconHtml = item.icon ? `<span class="mgg-ctx-icon">${item.icon}</span>` : '';
        const checkHtml =
          typeof item.checked === 'boolean'
            ? `<span class="mgg-ctx-check">${item.checked ? '✓' : ''}</span>`
            : '';

        return `
          <button
            type="button"
            role="menuitem"
            class="mgg-ctx-item ${variantCls} ${disabledCls} ${checkedCls}"
            data-ctx-idx="${idx}"
            ${item.disabled ? 'disabled' : ''}
          >
            ${iconHtml}
            <span class="mgg-ctx-label">${MGG.escapeHtml(item.label)}</span>
            ${checkHtml}
          </button>
        `;
      })
      .join('');

    contextMenuEl.innerHTML = headerHtml + bodyHtml;
    document.documentElement.appendChild(contextMenuEl);

    contextMenuEl.style.left = '0px';
    contextMenuEl.style.top = '0px';
    contextMenuEl.classList.add('mgg-open');

    const menuRect = contextMenuEl.getBoundingClientRect();
    const pad = 8;
    let left = clientX;
    let top = clientY;

    if (left + menuRect.width > window.innerWidth - pad) {
      left = Math.max(pad, window.innerWidth - menuRect.width - pad);
    }
    if (top + menuRect.height > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - menuRect.height - pad);
    }

    contextMenuEl.style.left = `${Math.round(left)}px`;
    contextMenuEl.style.top = `${Math.round(top)}px`;

    const actionButtons = Array.from(
      contextMenuEl.querySelectorAll('.mgg-ctx-item:not([disabled])')
    );

    actionButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = Number(btn.getAttribute('data-ctx-idx'));
        const actionItem = validItems[idx];
        const keepOpen = Boolean(actionItem?.keepOpen);
        if (!keepOpen) closeContextMenu();
        if (actionItem && typeof actionItem.onClick === 'function') {
          actionItem.onClick();
        }
      });
    });

    if (actionButtons.length > 0) {
      actionButtons[0].focus({ preventScroll: true });
    }
  }

  function openAnchoredMenu(anchorEl, headerTitle, items = [], options = {}) {
    if (!anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    openContextMenu(rect.left, rect.bottom + 4, headerTitle, items, {
      ...options,
      anchorEl
    });
  }

  // =====================================================================
  // 3. MONTAJE, PROTECCIÓN CONTRA CIERRES ACCIDENTALES Y FOCUS TRAP
  // =====================================================================

  function getDialogFormSnapshot(box) {
    if (!box) return '';
    const fields = Array.from(
      box.querySelectorAll(
        'input:not([data-mgg-ignore-dirty]), textarea:not([data-mgg-ignore-dirty]), select:not([data-mgg-ignore-dirty])'
      )
    );
    return JSON.stringify(
      fields.map((el, i) => {
        const key = el.id || el.name || el.getAttribute('data-field') || `${el.type}_${i}`;
        if (el.type === 'checkbox' || el.type === 'radio') return [key, el.checked];
        return [key, el.value];
      })
    );
  }

  function captureDialogSnapshot() {
    const box = dialogBackdropEl?.querySelector('#mgg-dialog-box');
    dialogInitialSnapshot = getDialogFormSnapshot(box);
    dialogManualDirty = false;
    box?.querySelector('#mgg-unsaved-confirm')?.remove();
  }

  function markDialogDirty(isDirty = true) {
    dialogManualDirty = Boolean(isDirty);
    if (!dialogManualDirty) {
      dialogBackdropEl?.querySelector('#mgg-unsaved-confirm')?.remove();
    }
  }

  function hasDialogUnsavedChanges() {
    if (!isDialogOpen()) return false;
    if (dialogManualDirty) return true;
    const box = dialogBackdropEl?.querySelector('#mgg-dialog-box');
    if (!box) return false;
    return getDialogFormSnapshot(box) !== dialogInitialSnapshot;
  }

  function showUnsavedCloseConfirm() {
    const box = dialogBackdropEl?.querySelector('#mgg-dialog-box');
    if (!box) return;

    let bar = box.querySelector('#mgg-unsaved-confirm');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'mgg-unsaved-confirm';
      bar.className = 'mgg-unsaved-confirm';
      bar.setAttribute('role', 'alertdialog');
      bar.innerHTML = `
        <span>⚠ Hay cambios sin guardar en este popup. ¿Deseas descartarlos y cerrar?</span>
        <div class="mgg-unsaved-confirm-actions">
          <button type="button" id="mgg-unsaved-stay" class="mgg-btn mgg-btn-sm">Seguir editando</button>
          <button type="button" id="mgg-unsaved-discard" class="mgg-btn mgg-btn-sm mgg-btn-close">Descartar y cerrar</button>
        </div>
      `;
      box.prepend(bar);

      bar.querySelector('#mgg-unsaved-stay').addEventListener('click', () => {
        bar.remove();
      });

      bar.querySelector('#mgg-unsaved-discard').addEventListener('click', () => {
        closeDialog({ force: true });
      });
    }

    bar.classList.remove('mgg-shake');
    void bar.offsetWidth;
    bar.classList.add('mgg-shake');
    bar.querySelector('#mgg-unsaved-stay')?.focus();
  }

  function mount(modalEl) {
    if (!modalEl) return;
    ensureContextMenu();

    if (!dialogBackdropEl) {
      dialogBackdropEl = document.createElement('div');
      dialogBackdropEl.id = 'mgg-dialog-backdrop';
      dialogBackdropEl.className = 'mgg-dialog-backdrop';
      dialogBackdropEl.innerHTML =
        '<div id="mgg-dialog-box" class="mgg-dialog-box" role="dialog" aria-modal="true"></div>';

      // Evita cerrar si el usuario empezó a seleccionar texto dentro del popup y soltó fuera
      dialogBackdropEl.addEventListener('mousedown', (e) => {
        backdropMouseDownTarget = e.target;
      });

      dialogBackdropEl.addEventListener('click', (e) => {
        if (e.target === dialogBackdropEl && backdropMouseDownTarget === dialogBackdropEl) {
          requestCloseDialog();
        }
        backdropMouseDownTarget = null;
      });

      // Focus trap con Tab / Shift+Tab dentro del popup activo
      dialogBackdropEl.addEventListener('keydown', (e) => {
        if (!isDialogOpen()) return;
        if (e.key !== 'Tab') return;
        const box = dialogBackdropEl.querySelector('#mgg-dialog-box');
        if (!box) return;

        const focusables = Array.from(
          box.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);

        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey && (document.activeElement === first || !box.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !box.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      });

      modalEl.appendChild(dialogBackdropEl);
    }
  }

  function isDialogOpen() {
    return Boolean(dialogBackdropEl && dialogBackdropEl.classList.contains('mgg-open'));
  }

  function requestCloseDialog({ force = false } = {}) {
    if (!isDialogOpen()) return true;
    if (!force && hasDialogUnsavedChanges()) {
      showUnsavedCloseConfirm();
      return false;
    }
    return closeDialog({ force: true });
  }

  function closeDialog({ force = false } = {}) {
    if (!force && isDialogOpen() && hasDialogUnsavedChanges()) {
      showUnsavedCloseConfirm();
      return false;
    }
    closeContextMenu();
    if (!dialogBackdropEl) return true;
    const box = dialogBackdropEl.querySelector('#mgg-dialog-box');
    box?.classList.remove('mgg-dialog-lg');
    dialogBackdropEl.classList.remove('mgg-open');
    dialogInitialSnapshot = '';
    dialogManualDirty = false;
    backdropMouseDownTarget = null;
    const toRestore = dialogLastFocusedEl;
    dialogLastFocusedEl = null;
    if (toRestore && document.contains(toRestore)) {
      toRestore.focus?.({ preventScroll: true });
    }
    return true;
  }

  function prepareDialogOpen({ large = false } = {}) {
    closeContextMenu();
    if (!isDialogOpen()) {
      dialogLastFocusedEl = document.activeElement;
    }
    const box = dialogBackdropEl.querySelector('#mgg-dialog-box');
    box.classList.toggle('mgg-dialog-lg', large);
    box.innerHTML = '';
    dialogInitialSnapshot = '';
    dialogManualDirty = false;
    return box;
  }

  // =====================================================================
  // 4. DIÁLOGO: CREAR PULL REQUEST
  // =====================================================================

  function openCreatePrDialog(options = {}) {
    if (!dialogBackdropEl || !state.repo) return;
    const { owner, repo } = state.repo;
    const box = prepareDialogOpen();

    const allBranches = [...state.branches].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );

    if (allBranches.length < 2) {
      box.innerHTML = `
        <div class="mgg-dialog-title">
          <span>🔀 CREAR PULL REQUEST</span>
          <button type="button" id="mgg-dlg-close" class="mgg-btn mgg-btn-sm mgg-btn-close">✕</button>
        </div>
        <div style="font-size:12px; color:#ffb3c1;">
          Se necesitan al menos 2 ramas cargadas en el repositorio para crear un Pull Request.
        </div>
        <div class="mgg-dialog-actions">
          <button type="button" id="mgg-dlg-ok" class="mgg-btn mgg-btn-sm">Cerrar</button>
        </div>
      `;
      box.querySelector('#mgg-dlg-close').addEventListener('click', () => closeDialog({ force: true }));
      box.querySelector('#mgg-dlg-ok').addEventListener('click', () => closeDialog({ force: true }));
      captureDialogSnapshot();
      dialogBackdropEl.classList.add('mgg-open');
      box.querySelector('#mgg-dlg-ok')?.focus();
      return;
    }

    const branchNames = allBranches.map((b) => b.name);
    const orderedSelected = MGG.getOrderedSelectedBranches();
    const basePriority = ['develop', 'dev', 'main', 'master'];

    let defaultHead = options.head && branchNames.includes(options.head) ? options.head : '';
    let defaultBase = options.base && branchNames.includes(options.base) ? options.base : '';

    if (!defaultBase) {
      defaultBase =
        orderedSelected.find((n) => basePriority.includes(n.toLowerCase()) && n !== defaultHead) ||
        branchNames.find((n) => basePriority.includes(n.toLowerCase()) && n !== defaultHead) ||
        orderedSelected.find((n) => n !== defaultHead) ||
        branchNames.find((n) => n !== defaultHead) ||
        branchNames[0];
    }

    if (!defaultHead || defaultHead === defaultBase) {
      defaultHead =
        orderedSelected.find((n) => n !== defaultBase) ||
        branchNames.find((n) => n !== defaultBase) ||
        branchNames[0];
    }

    const hasApiToken = state.tokens.length > 0;
    const branchOptionsHtml = (selectedVal) =>
      branchNames
        .map(
          (name) =>
            `<option value="${MGG.escapeHtml(name)}" ${
              name === selectedVal ? 'selected' : ''
            }>${MGG.escapeHtml(name)}</option>`
        )
        .join('');

    box.innerHTML = `
      <div class="mgg-dialog-title">
        <span>🔀 CREAR PULL REQUEST (${MGG.escapeHtml(owner)}/${MGG.escapeHtml(repo)})</span>
        <button type="button" id="mgg-dlg-close" class="mgg-btn mgg-btn-sm mgg-btn-close">✕</button>
      </div>

      <div style="display:flex; align-items:flex-end; gap:8px;">
        <div class="mgg-dialog-field" style="flex:1; min-width:0;">
          <label for="mgg-pr-head-sel">Rama origen (compare / head):</label>
          <select id="mgg-pr-head-sel" class="mgg-select" style="width:100%;">
            ${branchOptionsHtml(defaultHead)}
          </select>
        </div>
        <button type="button" id="mgg-pr-swap-btn" class="mgg-btn mgg-btn-sm" style="height:28px;" title="Invertir rama origen y destino">⇄</button>
        <div class="mgg-dialog-field" style="flex:1; min-width:0;">
          <label for="mgg-pr-base-sel">Rama destino (base):</label>
          <select id="mgg-pr-base-sel" class="mgg-select" style="width:100%;">
            ${branchOptionsHtml(defaultBase)}
          </select>
        </div>
      </div>

      <div style="font-size:11px; color:#00f0ff;" id="mgg-pr-flow-preview"></div>

      <div class="mgg-dialog-field">
        <label for="mgg-pr-title-input">Título del Pull Request:</label>
        <input type="text" id="mgg-pr-title-input" class="mgg-input" placeholder="Título del PR..." />
      </div>

      <div class="mgg-dialog-field">
        <label for="mgg-pr-body-input">Descripción (opcional):</label>
        <textarea id="mgg-pr-body-input" class="mgg-textarea" rows="4" placeholder="Resumen de cambios, validaciones o ticket..."></textarea>
      </div>

      <label class="mgg-toggle-label">
        <input type="checkbox" id="mgg-pr-draft-chk" />
        <span>Crear como Draft Pull Request (borrador)</span>
      </label>

      <div id="mgg-dlg-feedback" class="mgg-dialog-feedback"></div>

      <div class="mgg-dialog-actions">
        <a id="mgg-pr-compare-link" href="#" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sm">Abrir comparación ↗</a>
        ${
          hasApiToken
            ? '<button type="button" id="mgg-pr-submit-api" class="mgg-btn mgg-btn-sm mgg-btn-cyan">Crear vía API (PAT)</button>'
            : ''
        }
        <button type="button" id="mgg-pr-submit-web" class="mgg-btn mgg-btn-sm">Crear PR (Sesión SAML)</button>
      </div>
    `;

    const headSel = box.querySelector('#mgg-pr-head-sel');
    const baseSel = box.querySelector('#mgg-pr-base-sel');
    const swapBtn = box.querySelector('#mgg-pr-swap-btn');
    const titleInput = box.querySelector('#mgg-pr-title-input');
    const bodyInput = box.querySelector('#mgg-pr-body-input');
    const draftChk = box.querySelector('#mgg-pr-draft-chk');
    const flowPreview = box.querySelector('#mgg-pr-flow-preview');
    const compareLink = box.querySelector('#mgg-pr-compare-link');
    const feedbackEl = box.querySelector('#mgg-dlg-feedback');

    let userEditedTitle = Boolean(options.title);
    if (options.title) titleInput.value = options.title;
    if (options.body) bodyInput.value = options.body;

    const refreshPreview = () => {
      const h = headSel.value;
      const b = baseSel.value;
      if (!userEditedTitle) {
        titleInput.value = `Merge ${h} into ${b}`;
      }
      flowPreview.textContent =
        h === b ? '⚠ La rama origen y la rama destino son iguales.' : `Flujo: ${h}  ➜  ${b}`;
      flowPreview.style.color = h === b ? '#ff4d6d' : '#00f0ff';
      compareLink.href = MGG.github.buildCompareUrl(
        owner,
        repo,
        h,
        b,
        titleInput.value,
        bodyInput.value
      );
    };

    titleInput.addEventListener('input', () => {
      userEditedTitle = titleInput.value.trim().length > 0;
      refreshPreview();
    });
    bodyInput.addEventListener('input', refreshPreview);
    headSel.addEventListener('change', refreshPreview);
    baseSel.addEventListener('change', refreshPreview);

    swapBtn.addEventListener('click', () => {
      const prevHead = headSel.value;
      headSel.value = baseSel.value;
      baseSel.value = prevHead;
      refreshPreview();
    });

    box.querySelector('#mgg-dlg-close').addEventListener('click', () => requestCloseDialog());
    refreshPreview();

    const validateFields = () => {
      const head = headSel.value;
      const base = baseSel.value;
      const title = titleInput.value.trim();
      if (!head || !base) {
        feedbackEl.style.color = '#ff4d6d';
        feedbackEl.textContent = 'Selecciona rama origen y rama destino.';
        return null;
      }
      if (head === base) {
        feedbackEl.style.color = '#ff4d6d';
        feedbackEl.textContent = 'La rama origen y la rama destino deben ser diferentes.';
        return null;
      }
      if (!title) {
        feedbackEl.style.color = '#ff4d6d';
        feedbackEl.textContent = 'Escribe un título para el Pull Request.';
        return null;
      }
      return { head, base, title, body: bodyInput.value, draft: draftChk.checked };
    };

    const showPrResult = (res, isApi) => {
      if (res.ok) {
        const prLabel = res.number ? `PR #${res.number}` : 'Pull Request';
        feedbackEl.style.color = '#00ff41';
        feedbackEl.innerHTML = `${MGG.escapeHtml(
          prLabel
        )} creado correctamente. <a href="${MGG.escapeHtml(
          res.url
        )}" target="_blank" rel="noopener noreferrer" style="color:#00f0ff; text-decoration:underline;">Abrir ${MGG.escapeHtml(
          prLabel
        )} en GitHub ↗</a>`;
        captureDialogSnapshot();
        window.open(res.url, '_blank', 'noopener,noreferrer');
        callbacks.setStatus(`${prLabel} creado (${headSel.value} → ${baseSel.value}).`);
        return;
      }

      feedbackEl.style.color = '#ff4d6d';
      if (isApi && res.isSaml) {
        feedbackEl.textContent =
          'El PAT está bloqueado por SAML SSO. Usa "Crear PR (Sesión SAML)" o "Abrir comparación ↗".';
      } else if (res.existingUrl) {
        feedbackEl.innerHTML = `${MGG.escapeHtml(
          res.error
        )} <a href="${MGG.escapeHtml(
          res.existingUrl
        )}" target="_blank" rel="noopener noreferrer" style="color:#00f0ff; text-decoration:underline;">Ver PR existente ↗</a>`;
      } else {
        feedbackEl.textContent = res.error || 'No se pudo crear el Pull Request.';
      }
    };

    const apiBtn = box.querySelector('#mgg-pr-submit-api');
    if (apiBtn) {
      apiBtn.addEventListener('click', async () => {
        const data = validateFields();
        if (!data) return;
        apiBtn.disabled = true;
        feedbackEl.style.color = '#00f0ff';
        feedbackEl.textContent = `Creando Pull Request (${data.head} → ${data.base}) vía API...`;

        const res = await MGG.github.apiCreatePullRequest(
          owner,
          repo,
          data.head,
          data.base,
          data.title,
          data.body,
          data.draft
        );
        apiBtn.disabled = false;
        showPrResult(res, true);
      });
    }

    const webBtn = box.querySelector('#mgg-pr-submit-web');
    webBtn.addEventListener('click', async () => {
      const data = validateFields();
      if (!data) return;
      webBtn.disabled = true;
      feedbackEl.style.color = '#ffca28';
      feedbackEl.textContent = `Creando Pull Request (${data.head} → ${data.base}) vía Sesión SAML...`;

      const res = await MGG.github.webCreatePullRequest(
        owner,
        repo,
        data.head,
        data.base,
        data.title,
        data.body,
        data.draft
      );
      webBtn.disabled = false;
      showPrResult(res, false);
    });

    captureDialogSnapshot();
    dialogBackdropEl.classList.add('mgg-open');
    titleInput.focus();
    titleInput.select();
  }

  // =====================================================================
  // 5. DIÁLOGOS: CREAR TAG Y ELIMINAR TAG
  // =====================================================================

  function openCreateTagDialog(commit) {
    if (!dialogBackdropEl || !state.repo || !commit) return;
    const { owner, repo } = state.repo;
    const box = prepareDialogOpen();
    const hasApiToken = state.tokens.length > 0;
    const shortSha = commit.shortSha || commit.sha.slice(0, 7);

    box.innerHTML = `
      <div class="mgg-dialog-title">
        <span>🏷 CREAR TAG EN COMMIT ${MGG.escapeHtml(shortSha)}</span>
        <button type="button" id="mgg-dlg-close" class="mgg-btn mgg-btn-sm mgg-btn-close">✕</button>
      </div>
      <div style="font-size:11px; color:#79d48f;">
        Commit: <strong>${MGG.escapeHtml(commit.subject || shortSha)}</strong>
      </div>
      <div class="mgg-dialog-field">
        <label for="mgg-tag-name-input">Nombre del Tag (sin espacios, ej. v1.4.0):</label>
        <input type="text" id="mgg-tag-name-input" class="mgg-input" placeholder="Nombre del tag..." />
      </div>
      <div class="mgg-dialog-field">
        <label for="mgg-tag-msg-input">Mensaje / Notas (opcional):</label>
        <textarea id="mgg-tag-msg-input" class="mgg-textarea" rows="2" placeholder="Descripción del tag..."></textarea>
      </div>
      <div class="mgg-dialog-field">
        <span>Comando Git equivalente:</span>
        <div class="mgg-dialog-cmd" id="mgg-tag-cmd-preview"></div>
      </div>
      <div id="mgg-dlg-feedback" class="mgg-dialog-feedback"></div>
      <div class="mgg-dialog-actions">
        <button type="button" id="mgg-tag-copy-cmd" class="mgg-btn mgg-btn-sm">Copiar comando Git</button>
        <a id="mgg-tag-open-gh" href="#" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sm">Abrir en GitHub ↗</a>
        ${
          hasApiToken
            ? '<button type="button" id="mgg-tag-submit-api" class="mgg-btn mgg-btn-sm mgg-btn-cyan">Crear vía API (PAT)</button>'
            : ''
        }
        <button type="button" id="mgg-tag-submit-web" class="mgg-btn mgg-btn-sm mgg-btn-tag">Crear Tag (Sesión SAML)</button>
      </div>
    `;

    const nameInput = box.querySelector('#mgg-tag-name-input');
    const msgInput = box.querySelector('#mgg-tag-msg-input');
    const cmdEl = box.querySelector('#mgg-tag-cmd-preview');
    const openGhEl = box.querySelector('#mgg-tag-open-gh');
    const feedbackEl = box.querySelector('#mgg-dlg-feedback');

    const updatePreview = () => {
      const tName = nameInput.value.trim() || 'MI_TAG';
      const tMsg = msgInput.value.trim();
      cmdEl.textContent = tMsg
        ? `git tag -a ${tName} ${commit.sha} -m "${tMsg.replace(/"/g, '\\"')}" && git push origin ${tName}`
        : `git tag ${tName} ${commit.sha} && git push origin ${tName}`;
      openGhEl.href = `https://github.com/${owner}/${repo}/releases/new?tag=${encodeURIComponent(
        nameInput.value.trim()
      )}&target=${encodeURIComponent(commit.sha)}`;
    };

    nameInput.addEventListener('input', updatePreview);
    msgInput.addEventListener('input', updatePreview);
    updatePreview();

    box.querySelector('#mgg-dlg-close').addEventListener('click', () => requestCloseDialog());

    box.querySelector('#mgg-tag-copy-cmd').addEventListener('click', (e) => {
      navigator.clipboard?.writeText(cmdEl.textContent);
      e.target.textContent = '¡Copiado!';
      setTimeout(() => {
        e.target.textContent = 'Copiar comando Git';
      }, 1200);
    });

    const validateTagName = () => {
      const raw = nameInput.value.trim();
      if (!raw) {
        feedbackEl.style.color = '#ff4d6d';
        feedbackEl.textContent = 'Escribe un nombre válido para el tag.';
        return null;
      }
      if (/\s/.test(raw)) {
        feedbackEl.style.color = '#ff4d6d';
        feedbackEl.textContent = 'El nombre del tag no puede contener espacios.';
        return null;
      }
      return raw;
    };

    const onTagCreated = async (tagName) => {
      captureDialogSnapshot();
      feedbackEl.style.color = '#00ff41';
      feedbackEl.textContent = `Tag "${tagName}" creado correctamente. Actualizando grafo...`;
      await MGG.github.fetchRepoTags(owner, repo);
      if (!state.tags.some((t) => t.name === tagName)) {
        state.tags.unshift({ name: tagName, sha: commit.sha, timestamp: Date.now() });
        MGG.rebuildTagsBySha();
      }
      callbacks.renderBranchSidebar();
      callbacks.renderGraph();
      if (state.activeSha && state.commitMap.has(state.activeSha)) {
        callbacks.showCommitDetails(state.commitMap.get(state.activeSha));
      }
      callbacks.setStatus(`Tag "${tagName}" creado en ${shortSha}.`);
      setTimeout(() => closeDialog({ force: true }), 900);
    };

    const apiBtn = box.querySelector('#mgg-tag-submit-api');
    if (apiBtn) {
      apiBtn.addEventListener('click', async () => {
        const tagName = validateTagName();
        if (!tagName) return;
        apiBtn.disabled = true;
        feedbackEl.style.color = '#00f0ff';
        feedbackEl.textContent = 'Creando tag vía API de GitHub...';

        const res = await MGG.github.apiCreateTag(owner, repo, commit.sha, tagName, msgInput.value);
        apiBtn.disabled = false;
        if (res.ok) {
          await onTagCreated(tagName);
        } else {
          feedbackEl.style.color = '#ff4d6d';
          feedbackEl.textContent = res.isSaml
            ? 'El PAT está bloqueado por SAML SSO. Usa "Crear Tag (Sesión SAML)".'
            : res.error || 'No se pudo crear el tag vía API.';
        }
      });
    }

    const webBtn = box.querySelector('#mgg-tag-submit-web');
    webBtn.addEventListener('click', async () => {
      const tagName = validateTagName();
      if (!tagName) return;
      webBtn.disabled = true;
      feedbackEl.style.color = '#ffca28';
      feedbackEl.textContent = 'Creando tag vía Sesión Web (SAML)...';

      const res = await MGG.github.webCreateTagViaRelease(
        owner,
        repo,
        commit.sha,
        tagName,
        tagName,
        msgInput.value.trim()
      );
      webBtn.disabled = false;
      if (res.ok) {
        await onTagCreated(tagName);
      } else {
        feedbackEl.style.color = '#ff4d6d';
        feedbackEl.textContent = res.error || 'No se pudo crear el tag con la sesión web.';
      }
    });

    captureDialogSnapshot();
    dialogBackdropEl.classList.add('mgg-open');
    nameInput.focus();
  }

  function openDeleteTagDialog(tagName, tagSha = '') {
    if (!dialogBackdropEl || !state.repo || !tagName) return;
    const { owner, repo } = state.repo;
    const box = prepareDialogOpen();
    const hasApiToken = state.tokens.length > 0;
    const deleteGitCmd = `git push origin :refs/tags/${tagName}`;

    box.innerHTML = `
      <div class="mgg-dialog-title">
        <span style="color:#ff6b86;">🗑 ELIMINAR TAG "${MGG.escapeHtml(tagName)}"</span>
        <button type="button" id="mgg-dlg-close" class="mgg-btn mgg-btn-sm mgg-btn-close">✕</button>
      </div>
      <div style="font-size:11.5px; color:#ffc7d2; line-height:1.45;">
        ¿Seguro que deseas eliminar el tag <strong>${MGG.escapeHtml(tagName)}</strong>${
      tagSha ? ` (<code>${MGG.escapeHtml(tagSha.slice(0, 7))}</code>)` : ''
    } en <strong>${MGG.escapeHtml(owner)}/${MGG.escapeHtml(repo)}</strong>? Esta acción borra la referencia remota en GitHub.
      </div>
      <div class="mgg-dialog-field">
        <span>Comando Git equivalente:</span>
        <div class="mgg-dialog-cmd">${MGG.escapeHtml(deleteGitCmd)}</div>
      </div>
      <div id="mgg-dlg-feedback" class="mgg-dialog-feedback"></div>
      <div class="mgg-dialog-actions">
        <button type="button" id="mgg-del-tag-copy" class="mgg-btn mgg-btn-sm">Copiar comando</button>
        <a href="https://github.com/${owner}/${repo}/tags" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sm">Ver Tags en GitHub ↗</a>
        ${
          hasApiToken
            ? '<button type="button" id="mgg-del-tag-api" class="mgg-btn mgg-btn-sm mgg-btn-close">Eliminar vía API (PAT)</button>'
            : ''
        }
        <button type="button" id="mgg-del-tag-web" class="mgg-btn mgg-btn-sm mgg-btn-close">Eliminar (Sesión SAML)</button>
      </div>
    `;

    const feedbackEl = box.querySelector('#mgg-dlg-feedback');
    box.querySelector('#mgg-dlg-close').addEventListener('click', () => requestCloseDialog());

    box.querySelector('#mgg-del-tag-copy').addEventListener('click', (e) => {
      navigator.clipboard?.writeText(deleteGitCmd);
      e.target.textContent = '¡Copiado!';
      setTimeout(() => {
        e.target.textContent = 'Copiar comando';
      }, 1200);
    });

    const onTagDeleted = async () => {
      state.tags = state.tags.filter((t) => t.name !== tagName);
      MGG.rebuildTagsBySha();
      feedbackEl.style.color = '#00ff41';
      feedbackEl.textContent = `Tag "${tagName}" eliminado correctamente.`;
      callbacks.renderBranchSidebar();
      callbacks.renderGraph();
      if (state.activeSha && state.commitMap.has(state.activeSha)) {
        callbacks.showCommitDetails(state.commitMap.get(state.activeSha));
      }
      callbacks.setStatus(`Tag "${tagName}" eliminado.`);
      setTimeout(() => closeDialog({ force: true }), 800);
    };

    const apiBtn = box.querySelector('#mgg-del-tag-api');
    if (apiBtn) {
      apiBtn.addEventListener('click', async () => {
        apiBtn.disabled = true;
        feedbackEl.style.color = '#00f0ff';
        feedbackEl.textContent = `Eliminando tag "${tagName}" vía API...`;
        const res = await MGG.github.apiDeleteTag(owner, repo, tagName);
        apiBtn.disabled = false;
        if (res.ok) {
          await onTagDeleted();
        } else {
          feedbackEl.style.color = '#ff4d6d';
          feedbackEl.textContent = res.isSaml
            ? 'PAT bloqueado por SAML SSO. Usa "Eliminar (Sesión SAML)".'
            : res.error || 'No se pudo eliminar el tag vía API.';
        }
      });
    }

    const webBtn = box.querySelector('#mgg-del-tag-web');
    webBtn.addEventListener('click', async () => {
      webBtn.disabled = true;
      feedbackEl.style.color = '#ffca28';
      feedbackEl.textContent = `Eliminando tag "${tagName}" vía Sesión Web (SAML)...`;
      const res = await MGG.github.webDeleteTag(owner, repo, tagName);
      webBtn.disabled = false;
      if (res.ok) {
        await onTagDeleted();
      } else {
        feedbackEl.style.color = '#ff4d6d';
        feedbackEl.textContent = res.error || 'No se pudo eliminar el tag con la sesión web.';
      }
    });

    captureDialogSnapshot();
    dialogBackdropEl.classList.add('mgg-open');
    box.querySelector('#mgg-dlg-close')?.focus();
  }

  // =====================================================================
  // 6. DIÁLOGO: PULL REQUEST REVERT
  // =====================================================================

  function openPrRevertDialog(commit, detectedPrNumber) {
    if (!dialogBackdropEl || !state.repo || !commit) return;
    const { owner, repo } = state.repo;
    const box = prepareDialogOpen();
    const shortSha = commit.shortSha || commit.sha.slice(0, 7);
    const isMerge = Array.isArray(commit.parents) && commit.parents.length > 1;
    const gitRevertCmd = isMerge ? `git revert -m 1 ${commit.sha}` : `git revert ${commit.sha}`;

    box.innerHTML = `
      <div class="mgg-dialog-title">
        <span>↺ PULL REQUEST REVERT</span>
        <button type="button" id="mgg-dlg-close" class="mgg-btn mgg-btn-sm mgg-btn-close">✕</button>
      </div>
      <div style="font-size:11.5px; color:#b7ffca;">
        Commit: <strong class="mgg-detail-sha">${MGG.escapeHtml(shortSha)}</strong> — ${MGG.escapeHtml(
      commit.subject || ''
    )}
      </div>
      <div class="mgg-dialog-field">
        <label for="mgg-pr-num-input">Número de Pull Request a revertir:</label>
        <input type="number" id="mgg-pr-num-input" class="mgg-input" min="1" value="${
          detectedPrNumber ? String(detectedPrNumber) : ''
        }" placeholder="Ej. 92" />
      </div>
      <div style="font-size:11px; color:#79d48f; line-height:1.45;">
        Ejecuta el mismo <strong>Revert</strong> nativo de GitHub usando tu sesión SAML activa: creará una rama <code>revert-N-...</code> y abrirá el nuevo Pull Request de reverso en otra pestaña para revisión (no hace merge directo).
      </div>
      <div class="mgg-dialog-field">
        <span>Alternativa en terminal local (Git):</span>
        <div class="mgg-dialog-cmd" id="mgg-revert-cmd">${MGG.escapeHtml(gitRevertCmd)}</div>
      </div>
      <div id="mgg-dlg-feedback" class="mgg-dialog-feedback"></div>
      <div class="mgg-dialog-actions">
        <button type="button" id="mgg-revert-copy-cmd" class="mgg-btn mgg-btn-sm">Copiar git revert</button>
        <a id="mgg-revert-open-pr" href="#" target="_blank" rel="noopener noreferrer" class="mgg-btn mgg-btn-sm">Abrir PR en GitHub ↗</a>
        <button type="button" id="mgg-revert-exec-btn" class="mgg-btn mgg-btn-sm mgg-btn-cyan">Ejecutar PR Revert ahora</button>
      </div>
    `;

    const prInput = box.querySelector('#mgg-pr-num-input');
    const openPrLink = box.querySelector('#mgg-revert-open-pr');
    const feedbackEl = box.querySelector('#mgg-dlg-feedback');
    const execBtn = box.querySelector('#mgg-revert-exec-btn');

    const updatePrLink = () => {
      const n = Number(prInput.value);
      if (n > 0) {
        openPrLink.href = `https://github.com/${owner}/${repo}/pull/${n}`;
        openPrLink.style.display = 'inline-flex';
      } else {
        openPrLink.style.display = 'none';
      }
    };

    prInput.addEventListener('input', updatePrLink);
    updatePrLink();

    box.querySelector('#mgg-dlg-close').addEventListener('click', () => requestCloseDialog());

    box.querySelector('#mgg-revert-copy-cmd').addEventListener('click', (e) => {
      navigator.clipboard?.writeText(gitRevertCmd);
      e.target.textContent = '¡Copiado!';
      setTimeout(() => {
        e.target.textContent = 'Copiar git revert';
      }, 1200);
    });

    execBtn.addEventListener('click', async () => {
      const prNum = Number(prInput.value);
      if (!prNum || prNum <= 0) {
        feedbackEl.style.color = '#ff4d6d';
        feedbackEl.textContent = 'Indica un número de Pull Request válido.';
        return;
      }

      execBtn.disabled = true;
      feedbackEl.style.color = '#00f0ff';
      feedbackEl.textContent = `Solicitando Revert del PR #${prNum} a GitHub...`;

      const res = await MGG.github.webRevertPullRequest(owner, repo, prNum);
      execBtn.disabled = false;

      if (res.ok) {
        captureDialogSnapshot();
        MGG.markRecentRevertedSha(commit.sha, prNum, res.url);
        callbacks.renderGraph();
        if (state.activeSha === commit.sha) {
          callbacks.showSelectionDetails();
        }
        feedbackEl.style.color = '#00ff41';
        feedbackEl.innerHTML = `PR Revert generado. <a href="${MGG.escapeHtml(
          res.url
        )}" target="_blank" rel="noopener noreferrer" style="color:#00f0ff; text-decoration:underline;">Abrir PR de reverso ↗</a>`;
        window.open(res.url, '_blank', 'noopener,noreferrer');
        callbacks.setStatus(`Revert del PR #${prNum} iniciado en GitHub y marcado en el grafo.`);
      } else {
        feedbackEl.style.color = '#ff4d6d';
        feedbackEl.textContent = res.error || 'No se pudo ejecutar el PR Revert.';
      }
    });

    captureDialogSnapshot();
    dialogBackdropEl.classList.add('mgg-open');
    prInput.focus();
  }

  // =====================================================================
  // 7. POPUP: GESTOR DE REPOSITORIOS (REEMPLAZA ACORDEÓN DIV)
  // =====================================================================

  function openReposDialog() {
    if (!dialogBackdropEl) return;
    const box = prepareDialogOpen({ large: true });

    box.innerHTML = `
      <div class="mgg-dialog-title">
        <span>📚 GESTOR DE REPOSITORIOS VISITADOS Y GUARDADOS</span>
        <div style="display:flex; align-items:center; gap:10px;">
          <span id="mgg-repo-drawer-count" style="font-size:11px; color:#00f0ff;">0 repositorios</span>
          <button type="button" id="mgg-dlg-close" class="mgg-btn mgg-btn-sm mgg-btn-close">✕</button>
        </div>
      </div>

      <div class="mgg-repo-add-form">
        <input
          type="text"
          id="mgg-add-repo-input"
          class="mgg-input"
          placeholder="Agregar repo: owner/repo o URL de GitHub..."
          style="flex: 1; min-width: 220px;"
        />
        <input
          type="text"
          id="mgg-add-repo-group"
          class="mgg-input"
          placeholder="Grupo / subgrupo (ej. Trabajo/Backend)"
          style="width: 220px;"
        />
        <button type="button" id="mgg-add-repo-btn" class="mgg-btn">+ Agregar Repo</button>
      </div>

      <div class="mgg-repo-toolbar">
        <input
          type="text"
          id="mgg-repo-search"
          class="mgg-input"
          data-mgg-ignore-dirty="1"
          placeholder="Buscar por nombre o grupo..."
          value="${MGG.escapeHtml(state.repoSearch || '')}"
          style="flex: 1; min-width: 160px;"
        />
        <select id="mgg-repo-view-mode" class="mgg-select" data-mgg-ignore-dirty="1" title="Modo de organización de repositorios">
          <option value="tree_name">Árbol: Nombre (/ _ -)</option>
          <option value="tree_group">Árbol: Grupos personalizados</option>
          <option value="tree_group_name">Árbol: Grupo → Nombre</option>
          <option value="list">Vista: Lista plana</option>
        </select>
        <select id="mgg-repo-group-filter" class="mgg-select" data-mgg-ignore-dirty="1" title="Filtrar por grupo o favoritos">
          <option value="all">Filtro: Todos</option>
          <option value="favorites">Filtro: ★ Favoritos</option>
          <option value="ungrouped">Filtro: Sin grupo</option>
        </select>
        <select id="mgg-repo-sort" class="mgg-select" data-mgg-ignore-dirty="1" title="Ordenar repositorios">
          <option value="recent_desc">Orden: Recientes ↓</option>
          <option value="fav_first">Orden: Favoritos primero</option>
          <option value="alpha_asc">Orden: Alfabético (A → Z)</option>
          <option value="alpha_desc">Orden: Alfabético (Z → A)</option>
        </select>
        <button type="button" id="mgg-repo-tree-expand" class="mgg-btn mgg-btn-sm" title="Expandir todas las ramas del árbol">⊞</button>
        <button type="button" id="mgg-repo-tree-collapse" class="mgg-btn mgg-btn-sm" title="Colapsar todas las ramas del árbol">⊟</button>
      </div>

      <div id="mgg-repo-list" class="mgg-repo-list mgg-popup-scroll-list"></div>
    `;

    const viewSel = box.querySelector('#mgg-repo-view-mode');
    viewSel.value = state.repoViewMode || 'tree_name';
    box.querySelector('#mgg-repo-sort').value = state.repoSort || 'recent_desc';
    box.querySelector('#mgg-dlg-close').addEventListener('click', () => requestCloseDialog());

    const submitAdd = () => {
      const added = MGG.panels.addRepoFromForm(box);
      if (added) captureDialogSnapshot();
    };

    box.querySelector('#mgg-add-repo-btn').addEventListener('click', submitAdd);
    box.querySelector('#mgg-add-repo-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitAdd();
    });
    box.querySelector('#mgg-add-repo-group').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitAdd();
    });

    box.querySelector('#mgg-repo-search').addEventListener('input', (e) => {
      state.repoSearch = e.target.value;
      MGG.panels.renderRepoManagerList(box);
    });
    viewSel.addEventListener('change', (e) => {
      state.repoViewMode = e.target.value;
      MGG.saveRepoUiPrefs();
      MGG.panels.renderRepoManagerList(box);
    });
    box.querySelector('#mgg-repo-group-filter').addEventListener('change', (e) => {
      state.repoGroupFilter = e.target.value;
      MGG.panels.renderRepoManagerList(box);
    });
    box.querySelector('#mgg-repo-sort').addEventListener('change', (e) => {
      state.repoSort = e.target.value;
      MGG.panels.renderRepoManagerList(box);
    });

    box.querySelector('#mgg-repo-tree-expand').addEventListener('click', () => {
      MGG.panels.setAllRepoFoldersCollapsed(false, box);
    });
    box.querySelector('#mgg-repo-tree-collapse').addEventListener('click', () => {
      MGG.panels.setAllRepoFoldersCollapsed(true, box);
    });

    MGG.panels.renderRepoManagerList(box);
    captureDialogSnapshot();
    dialogBackdropEl.classList.add('mgg-open');
    box.querySelector('#mgg-repo-search')?.focus();
  }

  // =====================================================================
  // 8. POPUP: POOL DE TOKENS GITHUB (PAT) (REEMPLAZA ACORDEÓN DIV)
  // =====================================================================

  function openTokensDialog() {
    if (!dialogBackdropEl) return;
    const box = prepareDialogOpen({ large: true });

    box.innerHTML = `
      <div class="mgg-dialog-title">
        <span>🔑 POOL DE TOKENS GITHUB (PAT) + SOPORTE SAML SSO</span>
        <button type="button" id="mgg-dlg-close" class="mgg-btn mgg-btn-sm mgg-btn-close">✕</button>
      </div>

      <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
        <label class="mgg-toggle-label">
          <input type="checkbox" id="mgg-auto-rotate-chk" data-mgg-ignore-dirty="1" ${
            state.autoRotate ? 'checked' : ''
          } />
          <span>Auto-rotar al agotar API (403/429) o error SAML</span>
        </label>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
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
          style="flex: 1; min-width: 240px;"
        />
        <button type="button" id="mgg-add-token-btn" class="mgg-btn">+ Agregar PAT</button>
      </div>

      <div id="mgg-token-list" class="mgg-token-list mgg-popup-scroll-list"></div>
    `;

    box.querySelector('#mgg-dlg-close').addEventListener('click', () => requestCloseDialog());

    box.querySelector('#mgg-auto-rotate-chk').addEventListener('change', (e) => {
      state.autoRotate = e.target.checked;
      MGG.saveGlobalTokens();
    });

    box.querySelector('#mgg-check-limits-btn').addEventListener('click', () => {
      MGG.github.checkAllTokensRateLimit();
    });

    const submitAddToken = () => {
      const added = MGG.panels.addNewToken(box);
      if (added) captureDialogSnapshot();
    };

    box.querySelector('#mgg-add-token-btn').addEventListener('click', submitAddToken);
    box.querySelector('#mgg-new-token-value').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitAddToken();
    });

    MGG.panels.renderTokenList(box);
    captureDialogSnapshot();
    dialogBackdropEl.classList.add('mgg-open');
    box.querySelector('#mgg-new-token-alias')?.focus();
  }

  MGG.dialogs = {
    mount,
    bindResizer,
    openContextMenu,
    openAnchoredMenu,
    closeContextMenu,
    isContextMenuOpen,
    openCreatePrDialog,
    openCreateTagDialog,
    openDeleteTagDialog,
    openPrRevertDialog,
    openReposDialog,
    openTokensDialog,
    closeDialog,
    requestCloseDialog,
    isDialogOpen,
    hasDialogUnsavedChanges,
    markDialogDirty,
    captureDialogSnapshot
  };
})();
