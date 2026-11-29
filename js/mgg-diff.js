(() => {
  if (window.__MGG_DIFF_INIT__) return;
  window.__MGG_DIFF_INIT__ = true;

  const MGG = window.MGG;
  const { state } = MGG;

  function parsePatchToRows(patch) {
    if (!patch || !patch.trim()) return [];

    const rawLines = String(patch).split(/\r?\n/);
    const hasAnyHunk = rawLines.some((l) => l.startsWith('@@'));
    const rows = [];

    let inHunk = !hasAnyHunk;
    let oldLine = 1;
    let newLine = 1;

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];

      // Evita línea fantasma producida por un salto de línea final del patch
      if (i === rawLines.length - 1 && line === '') continue;

      if (line.startsWith('@@')) {
        inHunk = true;
        const m = line.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@(.*)$/);
        if (m) {
          oldLine = Number(m[1]);
          newLine = Number(m[2]);
        }
        rows.push({ type: 'hunk', text: line });
        continue;
      }

      if (!inHunk) continue;

      if (line.startsWith('\\ No newline at end of file')) {
        rows.push({ type: 'meta', text: line });
        continue;
      }

      const prefix = line[0];
      const content = line.slice(1);

      if (prefix === '+') {
        rows.push({ type: 'add', oldNum: '', newNum: newLine++, text: content });
      } else if (prefix === '-') {
        rows.push({ type: 'del', oldNum: oldLine++, newNum: '', text: content });
      } else if (prefix === ' ') {
        rows.push({ type: 'ctx', oldNum: oldLine++, newNum: newLine++, text: content });
      } else if (line === '') {
        // Línea de contexto vacía dentro de un hunk (cuando algún diff omite el espacio inicial)
        rows.push({ type: 'ctx', oldNum: oldLine++, newNum: newLine++, text: '' });
      } else {
        rows.push({ type: 'ctx', oldNum: oldLine++, newNum: newLine++, text: line });
      }
    }

    return rows;
  }

  function buildSplitRows(unifiedRows) {
    const split = [];
    let i = 0;

    while (i < unifiedRows.length) {
      const row = unifiedRows[i];

      if (row.type === 'hunk' || row.type === 'meta') {
        split.push({ type: row.type, text: row.text });
        i++;
        continue;
      }

      if (row.type === 'ctx') {
        split.push({
          type: 'pair',
          isChangeStart: false,
          left: { type: 'ctx', num: row.oldNum, text: row.text },
          right: { type: 'ctx', num: row.newNum, text: row.text }
        });
        i++;
        continue;
      }

      // Agrupa bloques contiguos de eliminaciones y adiciones sin romperse ante notas meta intermedias
      const dels = [];
      const adds = [];
      const deferredMetas = [];

      while (i < unifiedRows.length) {
        const cur = unifiedRows[i];
        if (cur.type === 'del') {
          dels.push(cur);
          i++;
        } else if (cur.type === 'add') {
          adds.push(cur);
          i++;
        } else if (
          cur.type === 'meta' &&
          i + 1 < unifiedRows.length &&
          (unifiedRows[i + 1].type === 'add' || unifiedRows[i + 1].type === 'del')
        ) {
          deferredMetas.push(cur);
          i++;
        } else {
          break;
        }
      }

      const maxLen = Math.max(dels.length, adds.length);
      for (let k = 0; k < maxLen; k++) {
        const d = dels[k] || null;
        const a = adds[k] || null;
        split.push({
          type: 'pair',
          isChangeStart: k === 0,
          left: d
            ? { type: 'del', num: d.oldNum, text: d.text }
            : { type: 'empty', num: '', text: '' },
          right: a
            ? { type: 'add', num: a.newNum, text: a.text }
            : { type: 'empty', num: '', text: '' }
        });
      }

      for (const metaRow of deferredMetas) {
        split.push({ type: 'meta', text: metaRow.text });
      }
    }

    return split;
  }

  function renderSplitDiffHtml(patch) {
    const unifiedRows = parsePatchToRows(patch);
    const splitRows = buildSplitRows(unifiedRows);

    const bodyHtml = splitRows
      .map((row) => {
        if (row.type === 'hunk') {
          return `<tr class="mgg-diff-hunk"><td colspan="6">${MGG.escapeHtml(row.text)}</td></tr>`;
        }
        if (row.type === 'meta') {
          return `<tr class="mgg-diff-meta"><td colspan="6">${MGG.escapeHtml(row.text)}</td></tr>`;
        }

        const l = row.left;
        const r = row.right;
        const anchorCls = row.isChangeStart ? 'mgg-change-anchor' : '';

        const lLnCls =
          l.type === 'del' ? 'mgg-diff-del-ln' : l.type === 'empty' ? 'mgg-diff-empty' : '';
        const lCodeCls =
          l.type === 'del' ? 'mgg-diff-del' : l.type === 'empty' ? 'mgg-diff-empty' : '';
        const lSign = l.type === 'del' ? '-' : '';

        const rLnCls =
          r.type === 'add' ? 'mgg-diff-add-ln' : r.type === 'empty' ? 'mgg-diff-empty' : '';
        const rCodeCls =
          r.type === 'add' ? 'mgg-diff-add' : r.type === 'empty' ? 'mgg-diff-empty' : '';
        const rSign = r.type === 'add' ? '+' : '';

        return `
          <tr class="${anchorCls}">
            <td class="mgg-diff-ln ${lLnCls}">${l.num}</td>
            <td class="mgg-diff-sign ${lCodeCls}">${lSign}</td>
            <td class="mgg-diff-code mgg-diff-split-sep ${lCodeCls}">${MGG.escapeHtml(l.text)}</td>
            <td class="mgg-diff-ln ${rLnCls}">${r.num}</td>
            <td class="mgg-diff-sign ${rCodeCls}">${rSign}</td>
            <td class="mgg-diff-code ${rCodeCls}">${MGG.escapeHtml(r.text)}</td>
          </tr>
        `;
      })
      .join('');

    return `
      <table class="mgg-diff-table">
        <thead>
          <tr>
            <th style="width:44px;">#</th>
            <th style="width:18px;"></th>
            <th class="mgg-diff-split-sep">Anterior (Base / Padre)</th>
            <th style="width:44px;">#</th>
            <th style="width:18px;"></th>
            <th>Nuevo (Commit actual)</th>
          </tr>
        </thead>
        <tbody>${bodyHtml}</tbody>
      </table>
    `;
  }

  function renderUnifiedDiffHtml(patch) {
    const unifiedRows = parsePatchToRows(patch);
    let prevWasChange = false;

    const bodyHtml = unifiedRows
      .map((row) => {
        if (row.type === 'hunk') {
          prevWasChange = false;
          return `<tr class="mgg-diff-hunk"><td colspan="4">${MGG.escapeHtml(row.text)}</td></tr>`;
        }
        if (row.type === 'meta') {
          prevWasChange = false;
          return `<tr class="mgg-diff-meta"><td colspan="4">${MGG.escapeHtml(row.text)}</td></tr>`;
        }

        const isChange = row.type === 'add' || row.type === 'del';
        const anchorCls = isChange && !prevWasChange ? 'mgg-change-anchor' : '';
        prevWasChange = isChange;

        const lnCls =
          row.type === 'add' ? 'mgg-diff-add-ln' : row.type === 'del' ? 'mgg-diff-del-ln' : '';
        const codeCls =
          row.type === 'add' ? 'mgg-diff-add' : row.type === 'del' ? 'mgg-diff-del' : '';
        const sign = row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' ';

        return `
          <tr class="${anchorCls}">
            <td class="mgg-diff-ln ${lnCls}">${row.oldNum}</td>
            <td class="mgg-diff-ln ${lnCls}">${row.newNum}</td>
            <td class="mgg-diff-sign ${codeCls}">${sign}</td>
            <td class="mgg-diff-code ${codeCls}">${MGG.escapeHtml(row.text)}</td>
          </tr>
        `;
      })
      .join('');

    return `
      <table class="mgg-diff-table">
        <thead>
          <tr>
            <th style="width:44px;">Ant.</th>
            <th style="width:44px;">Nvo.</th>
            <th style="width:18px;"></th>
            <th>Cambio Unificado</th>
          </tr>
        </thead>
        <tbody>${bodyHtml}</tbody>
      </table>
    `;
  }

  function renderDiffHtml(patch, mode = state.diffViewMode) {
    return mode === 'unified' ? renderUnifiedDiffHtml(patch) : renderSplitDiffHtml(patch);
  }

  MGG.diff = {
    parsePatchToRows,
    buildSplitRows,
    renderSplitDiffHtml,
    renderUnifiedDiffHtml,
    renderDiffHtml
  };
})();
