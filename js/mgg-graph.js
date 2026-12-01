(() => {
  if (window.__MGG_GRAPH_INIT__) return;
  window.__MGG_GRAPH_INIT__ = true;

  const MGG = window.MGG;
  const { CONSTANTS, state, ui, callbacks } = MGG;

  let draggedBranchName = null;
  let draggedMetaKey = null;

  // =====================================================================
  // 1. ORDENAMIENTO TOPOLÓGICO DE COMMITS (ALGORITMO DE KAHN)
  // =====================================================================

  function topoSortCommits(commitMap) {
    const inDegree = new Map();
    for (const sha of commitMap.keys()) inDegree.set(sha, 0);

    for (const commit of commitMap.values()) {
      for (const parentSha of commit.parents) {
        if (parentSha !== commit.sha && commitMap.has(parentSha)) {
          inDegree.set(parentSha, (inDegree.get(parentSha) || 0) + 1);
        }
      }
    }

    const ready = [];
    for (const [sha, deg] of inDegree.entries()) {
      if (deg === 0) ready.push(sha);
    }

    const result = [];
    const seen = new Set();

    while (ready.length > 0) {
      ready.sort((a, b) => {
        const ca = commitMap.get(a);
        const cb = commitMap.get(b);
        const diff = (cb.timestamp || 0) - (ca.timestamp || 0);
        if (diff !== 0) return diff;
        return a.localeCompare(b);
      });

      const currSha = ready.shift();
      if (seen.has(currSha)) continue;
      seen.add(currSha);

      const commit = commitMap.get(currSha);
      result.push(commit);

      for (const parentSha of commit.parents) {
        if (parentSha === currSha || !commitMap.has(parentSha)) continue;
        const nextDeg = inDegree.get(parentSha) - 1;
        inDegree.set(parentSha, nextDeg);
        if (nextDeg === 0) ready.push(parentSha);
      }
    }

    if (result.length < commitMap.size) {
      const rest = Array.from(commitMap.values())
        .filter((c) => !seen.has(c.sha))
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0) || a.sha.localeCompare(b.sha));
      result.push(...rest);
    }

    return result;
  }

  // =====================================================================
  // 2. PRIORIDAD DE PERTENENCIA (TRANSITIVA) Y ASIGNACIÓN DE COLUMNAS
  // =====================================================================

  function computeTransitiveOwnershipOrder(selected, branchHeadMap, firstParentSets) {
    const trunkPriority = CONSTANTS.TRUNK_PRIORITY;
    const rankBranch = (name) => {
      const idx = trunkPriority.indexOf(name.toLowerCase());
      return idx !== -1 ? idx : 1000;
    };

    const compareFallback = (a, b) => {
      const ra = rankBranch(a);
      const rb = rankBranch(b);
      if (ra !== rb) return ra - rb;
      return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    };

    // Construye un DAG estricto de relaciones base -> derivada entre ramas no troncales
    const inDeg = new Map();
    const adj = new Map();
    for (const name of selected) {
      inDeg.set(name, 0);
      adj.set(name, []);
    }

    for (let i = 0; i < selected.length; i++) {
      const a = selected[i];
      const headA = branchHeadMap.get(a);
      const rankA = rankBranch(a);

      for (let j = i + 1; j < selected.length; j++) {
        const b = selected[j];
        const headB = branchHeadMap.get(b);
        const rankB = rankBranch(b);

        // Las ramas troncales siempre ganan prioridad sobre derivadas sin depender de ciclos
        if (rankA !== rankB) {
          if (rankA < rankB) {
            adj.get(a).push(b);
            inDeg.set(b, inDeg.get(b) + 1);
          } else {
            adj.get(b).push(a);
            inDeg.set(a, inDeg.get(a) + 1);
          }
          continue;
        }

        const aIsBaseOfB = Boolean(headA && headA !== headB && firstParentSets.get(b)?.has(headA));
        const bIsBaseOfA = Boolean(headB && headB !== headA && firstParentSets.get(a)?.has(headB));

        if (aIsBaseOfB && !bIsBaseOfA) {
          adj.get(a).push(b);
          inDeg.set(b, inDeg.get(b) + 1);
        } else if (bIsBaseOfA && !aIsBaseOfB) {
          adj.get(b).push(a);
          inDeg.set(a, inDeg.get(a) + 1);
        }
      }
    }

    const ready = [];
    for (const [name, deg] of inDeg.entries()) {
      if (deg === 0) ready.push(name);
    }

    const order = [];
    const seen = new Set();

    while (ready.length > 0) {
      ready.sort(compareFallback);
      const curr = ready.shift();
      if (seen.has(curr)) continue;
      seen.add(curr);
      order.push(curr);

      for (const next of adj.get(curr) || []) {
        const d = inDeg.get(next) - 1;
        inDeg.set(next, d);
        if (d === 0) ready.push(next);
      }
    }

    if (order.length < selected.length) {
      const rest = selected.filter((n) => !seen.has(n)).sort(compareFallback);
      order.push(...rest);
    }

    return order;
  }

  function detectGraphDepthWarning(selected, commitMap, branchHeadMap, firstParentSets) {
    if (selected.length < 2 || commitMap.size === 0) return '';

    const trunkName = selected.find((b) => CONSTANTS.TRUNK_PRIORITY.includes(b.toLowerCase()));
    if (!trunkName) return '';

    const trunkSet = firstParentSets.get(trunkName);
    if (!trunkSet || trunkSet.size === 0) return '';

    // Buscar el último commit visible de la cadena first-parent de la rama troncal
    let tailSha = branchHeadMap.get(trunkName);
    const visited = new Set();
    while (tailSha && commitMap.has(tailSha) && !visited.has(tailSha)) {
      visited.add(tailSha);
      const node = commitMap.get(tailSha);
      const next = node.parents[0];
      if (!next || !commitMap.has(next)) break;
      tailSha = next;
    }

    const tailCommit = tailSha ? commitMap.get(tailSha) : null;
    if (!tailCommit || tailCommit.parents.length === 0) return '';

    // Si la troncal aún tiene padres fuera de commitMap, revisar si otra rama tiene commits más antiguos sin intersectar
    const tailTs = tailCommit.timestamp || 0;
    const disconnectedOldBranches = [];

    for (const bName of selected) {
      if (bName === trunkName) continue;
      const bSet = firstParentSets.get(bName);
      if (!bSet || bSet.size === 0) continue;

      let intersectsTrunk = false;
      let hasOlderThanTrunkTail = false;

      for (const sha of bSet) {
        if (trunkSet.has(sha)) {
          intersectsTrunk = true;
          break;
        }
        const c = commitMap.get(sha);
        if (c && tailTs > 0 && c.timestamp > 0 && c.timestamp < tailTs) {
          hasOlderThanTrunkTail = true;
        }
      }

      if (!intersectsTrunk && hasOlderThanTrunkTail) {
        disconnectedOldBranches.push(bName);
      }
    }

    if (disconnectedOldBranches.length === 0) return '';
    return `⚠ ${disconnectedOldBranches.length} rama(s) antigua(s) sin unir con ${trunkName} (usa +50 para ampliar profundidad)`;
  }

  function assignColumnsToCommits(orderedCommits = null) {
    const selected = MGG.getOrderedSelectedBranches();
    const commitMap = state.commitMap;
    const branchHeadMap = state.branchHeadMap;

    const colIndexByBranch = new Map();
    selected.forEach((branchName, idx) => colIndexByBranch.set(branchName, idx));

    const headBranchesBySha = new Map();
    selected.forEach((branchName) => {
      const headSha = branchHeadMap.get(branchName);
      if (headSha) {
        if (!headBranchesBySha.has(headSha)) headBranchesBySha.set(headSha, []);
        headBranchesBySha.get(headSha).push(branchName);
      }
    });

    for (const commit of commitMap.values()) {
      commit.firstParentBranches.clear();
      commit.headBranches = headBranchesBySha.get(commit.sha) || [];
      commit.colIndex = -1;
      commit.subLane = 0;
    }

    // 1. Marcar la cadena principal (first-parent) de cada rama desde su HEAD real
    const firstParentSets = new Map();
    selected.forEach((branchName) => {
      let currSha = branchHeadMap.get(branchName);
      const visited = new Set();
      while (currSha && commitMap.has(currSha) && !visited.has(currSha)) {
        visited.add(currSha);
        const node = commitMap.get(currSha);
        node.firstParentBranches.add(branchName);
        currSha = node.parents[0] || null;
      }
      firstParentSets.set(branchName, visited);
    });

    const ownershipOrder = computeTransitiveOwnershipOrder(
      selected,
      branchHeadMap,
      firstParentSets
    );

    // 2. Asignar primero los commits que forman parte de first-parent respetando ownershipOrder
    for (const commit of commitMap.values()) {
      if (commit.firstParentBranches.size > 0) {
        for (const branchName of ownershipOrder) {
          if (commit.firstParentBranches.has(branchName)) {
            commit.colIndex = colIndexByBranch.get(branchName);
            break;
          }
        }
      }
    }

    // 3. Asignar commits que son HEAD de una rama seleccionada
    for (const commit of commitMap.values()) {
      if (commit.colIndex === -1 && commit.headBranches.length > 0) {
        const ownerBranch =
          ownershipOrder.find((b) => commit.headBranches.includes(b)) || commit.headBranches[0];
        commit.colIndex = colIndexByBranch.get(ownerBranch) ?? 0;
      }
    }

    // 4. Propagar merges en orden topológico inverso (más profundos/antiguos primero) hacia sub-carriles
    const topoList =
      Array.isArray(orderedCommits) && orderedCommits.length === commitMap.size
        ? orderedCommits
        : topoSortCommits(commitMap);

    const mergesBottomUp = [...topoList]
      .reverse()
      .filter((c) => c.parents.length > 1 && c.colIndex !== -1);

    for (const mergeCommit of mergesBottomUp) {
      const targetCol = mergeCommit.colIndex;
      const stack = mergeCommit.parents.slice(1);
      const visited = new Set();
      while (stack.length > 0) {
        const sha = stack.pop();
        if (!sha || visited.has(sha) || !commitMap.has(sha)) continue;
        visited.add(sha);
        const node = commitMap.get(sha);
        if (node.colIndex === -1 && node.firstParentBranches.size === 0) {
          node.colIndex = targetCol;
          node.subLane = 1;
          for (const p of node.parents) stack.push(p);
        }
      }
    }

    // 5. Respetar pertenencia directa a una rama seleccionada para commits aún sin columna
    for (const commit of commitMap.values()) {
      if (commit.colIndex === -1 && commit.branches && commit.branches.size > 0) {
        for (const branchName of ownershipOrder) {
          if (commit.branches.has(branchName)) {
            commit.colIndex = colIndexByBranch.get(branchName);
            if (commit.firstParentBranches.size === 0) commit.subLane = 1;
            break;
          }
        }
      }
    }

    // 6. Respaldo final para cualquier commit restante
    const defaultColIdx = colIndexByBranch.get(ownershipOrder[0]) ?? 0;
    for (const commit of commitMap.values()) {
      if (commit.colIndex === -1) {
        commit.colIndex = defaultColIdx;
        if (commit.firstParentBranches.size === 0) commit.subLane = 1;
      }
    }

    state.graphDepthWarning = detectGraphDepthWarning(
      selected,
      commitMap,
      branchHeadMap,
      firstParentSets
    );
  }

  function buildGraphLayout() {
    const orderedCommits = topoSortCommits(state.commitMap);
    assignColumnsToCommits(orderedCommits);
    state.orderedCommits = orderedCommits;
    return orderedCommits;
  }

  // =====================================================================
  // 3. CÁLCULO DE CARRILES (SOURCETREE Y SUB-CARRILES POR COLUMNA)
  // =====================================================================

  function computeSourceTreeLanes(commits, commitMap) {
    const activeLanes = [];
    const laneBySha = new Map();
    const colorBySha = new Map();
    const edgeLanes = new Map();
    const paletteLen = CONSTANTS.MATRIX_PALETTE.length;
    let maxLanes = 1;
    let nextColor = 1;

    function allocFreeLane(startFrom = 0) {
      for (let i = startFrom; i < activeLanes.length; i++) {
        if (activeLanes[i] === null) return i;
      }
      for (let i = 0; i < startFrom && i < activeLanes.length; i++) {
        if (activeLanes[i] === null) return i;
      }
      activeLanes.push(null);
      return activeLanes.length - 1;
    }

    function pickDistinctColor(avoidColorIdx) {
      let c = nextColor % paletteLen;
      nextColor++;
      if (c === avoidColorIdx % paletteLen) {
        c = nextColor % paletteLen;
        nextColor++;
      }
      return c;
    }

    function findPrimaryLaneForCommit(commit) {
      const matching = [];
      for (let i = 0; i < activeLanes.length; i++) {
        if (activeLanes[i] && activeLanes[i].sha === commit.sha) {
          matching.push(i);
        }
      }
      if (matching.length === 0) return -1;
      if (matching.length === 1) return matching[0];

      // Prioriza carriles reales (no pass-through) que coincidan con la columna dueña del commit
      const preferredOwned = matching.find(
        (i) => !activeLanes[i].isPassThrough && activeLanes[i].colorIdx === commit.colIndex
      );
      if (preferredOwned !== undefined) return preferredOwned;

      const preferredNonPass = matching.find((i) => !activeLanes[i].isPassThrough);
      if (preferredNonPass !== undefined) return preferredNonPass;

      return matching[0];
    }

    for (const commit of commits) {
      let lane = findPrimaryLaneForCommit(commit);
      let colorIdx;

      if (lane === -1) {
        lane = allocFreeLane(0);
        colorIdx = commit.colIndex >= 0 ? commit.colIndex : pickDistinctColor(-1);
      } else {
        colorIdx = activeLanes[lane].colorIdx;
      }

      // Libera todos los demás carriles (incluidos pass-through) que convergían hacia este commit
      for (let i = 0; i < activeLanes.length; i++) {
        if (i !== lane && activeLanes[i] && activeLanes[i].sha === commit.sha) {
          activeLanes[i] = null;
        }
      }

      laneBySha.set(commit.sha, lane);
      const nodeColor = MGG.getBranchColor(colorIdx);
      colorBySha.set(commit.sha, nodeColor);

      const validParents = commit.parents.filter((p) => p && p !== commit.sha && commitMap.has(p));

      if (validParents.length === 0) {
        activeLanes[lane] = null;
      } else {
        const p0 = validParents[0];
        const existingP0 = activeLanes.findIndex(
          (slot, idx) => idx !== lane && slot && slot.sha === p0
        );

        // Mantiene ocupado el carril actual hasta llegar a la fila de p0 (evita cruzar nodos ajenos)
        activeLanes[lane] = {
          sha: p0,
          colorIdx,
          isPassThrough: existingP0 !== -1
        };
        edgeLanes.set(`${commit.sha}->${p0}`, {
          passLane: lane,
          color: nodeColor,
          isMerge: false
        });

        for (let pIdx = 1; pIdx < validParents.length; pIdx++) {
          const mp = validParents[pIdx];
          const existingMp = activeLanes.findIndex(
            (slot) => slot && slot.sha === mp && !slot.isPassThrough
          );
          const anyExistingMp =
            existingMp !== -1
              ? existingMp
              : activeLanes.findIndex((slot) => slot && slot.sha === mp);

          if (anyExistingMp !== -1) {
            edgeLanes.set(`${commit.sha}->${mp}`, {
              passLane: anyExistingMp,
              color: MGG.getBranchColor(activeLanes[anyExistingMp].colorIdx),
              isMerge: true
            });
          } else {
            const newLane = allocFreeLane(lane + 1);
            const mpNode = commitMap.get(mp);
            const mpColorIdx =
              mpNode && mpNode.subLane === 1
                ? pickDistinctColor(colorIdx)
                : mpNode && mpNode.colIndex >= 0
                  ? mpNode.colIndex
                  : pickDistinctColor(colorIdx);
            activeLanes[newLane] = { sha: mp, colorIdx: mpColorIdx, isPassThrough: false };
            edgeLanes.set(`${commit.sha}->${mp}`, {
              passLane: newLane,
              color: MGG.getBranchColor(mpColorIdx),
              isMerge: true
            });
          }
        }
      }

      while (activeLanes.length > 1 && activeLanes[activeLanes.length - 1] === null) {
        activeLanes.pop();
      }
      if (activeLanes.length > maxLanes) maxLanes = activeLanes.length;
    }

    return { laneBySha, colorBySha, edgeLanes, maxLanes };
  }

  function computeColumnSubLanes(commits, commitMap, selected) {
    const colCount = Math.max(1, selected.length);
    const colLanes = Array.from({ length: colCount }, () => [null]);
    const maxSubLanes = Array.from({ length: colCount }, () => 1);
    const subLaneBySha = new Map();
    const colorBySha = new Map();
    const edgeInfoMap = new Map();
    const paletteLen = CONSTANTS.MATRIX_PALETTE.length;
    let nextSubColor = 4;

    function allocColSubLane(colIdx) {
      const lanes = colLanes[colIdx];
      for (let i = 1; i < lanes.length; i++) {
        if (lanes[i] === null) return i;
      }
      lanes.push(null);
      return lanes.length - 1;
    }

    function pickSubColor(colIdx) {
      let c = nextSubColor % paletteLen;
      nextSubColor++;
      if (c === colIdx % paletteLen) {
        c = nextSubColor % paletteLen;
        nextSubColor++;
      }
      return c;
    }

    for (const commit of commits) {
      const colIdx = Math.max(0, Math.min(colCount - 1, commit.colIndex));
      const lanes = colLanes[colIdx];
      const isMainRail = commit.firstParentBranches.has(selected[colIdx]);

      let subLane = 0;
      let colorIdx = colIdx;

      if (isMainRail) {
        subLane = 0;
        colorIdx = colIdx;
      } else {
        let existingSub = lanes.findIndex(
          (slot, idx) => idx >= 1 && slot && slot.sha === commit.sha && !slot.isPassThrough
        );
        if (existingSub === -1) {
          existingSub = lanes.findIndex(
            (slot, idx) => idx >= 1 && slot && slot.sha === commit.sha
          );
        }

        if (existingSub !== -1) {
          subLane = existingSub;
          colorIdx = lanes[existingSub].colorIdx;
        } else {
          subLane = allocColSubLane(colIdx);
          colorIdx = pickSubColor(colIdx);
        }
      }

      // Libera todas las reservas duplicadas y pass-through que apuntaban a este commit
      for (let i = 0; i < lanes.length; i++) {
        if (i !== subLane && lanes[i] && lanes[i].sha === commit.sha) {
          lanes[i] = null;
        }
      }

      subLaneBySha.set(commit.sha, subLane);
      const nodeColor = MGG.getBranchColor(colorIdx);
      colorBySha.set(commit.sha, nodeColor);

      const validParents = commit.parents.filter((p) => p && p !== commit.sha && commitMap.has(p));

      if (validParents.length === 0) {
        lanes[subLane] = null;
      } else {
        const p0 = validParents[0];
        const p0Node = commitMap.get(p0);
        const p0Col = Math.max(0, Math.min(colCount - 1, p0Node.colIndex));

        if (p0Col === colIdx) {
          const p0IsMain = p0Node.firstParentBranches.has(selected[colIdx]);

          if (subLane === 0 && p0IsMain) {
            lanes[0] = { sha: p0, colorIdx: colIdx, isPassThrough: false };
            edgeInfoMap.set(`${commit.sha}->${p0}`, {
              sameCol: true,
              passSubLane: 0,
              color: nodeColor,
              isMerge: false
            });
          } else if (subLane > 0 && !p0IsMain) {
            const existingP0 = lanes.findIndex(
              (slot, idx) => idx >= 1 && idx !== subLane && slot && slot.sha === p0
            );
            // Mantiene el sub-carril reservado hasta la fila de p0 (pass-through si ya existe otro)
            lanes[subLane] = {
              sha: p0,
              colorIdx,
              isPassThrough: existingP0 !== -1
            };
            edgeInfoMap.set(`${commit.sha}->${p0}`, {
              sameCol: true,
              passSubLane: subLane,
              color: nodeColor,
              isMerge: false
            });
          } else {
            // Sub-rama que regresa al riel principal (0): mantiene pass-through en subLane hasta p0
            if (subLane > 0) {
              lanes[subLane] = { sha: p0, colorIdx, isPassThrough: true };
            } else {
              lanes[0] = null;
            }
            edgeInfoMap.set(`${commit.sha}->${p0}`, {
              sameCol: true,
              passSubLane: subLane,
              color: nodeColor,
              isMerge: false
            });
          }
        } else {
          // Fork desde otra columna seleccionada
          lanes[subLane] = null;
          edgeInfoMap.set(`${commit.sha}->${p0}`, {
            sameCol: false,
            passSubLane: subLane,
            color: nodeColor,
            isMerge: false
          });
        }

        // Padres secundarios de merge (pIdx >= 1)
        for (let pIdx = 1; pIdx < validParents.length; pIdx++) {
          const mp = validParents[pIdx];
          const mpNode = commitMap.get(mp);
          const mpCol = Math.max(0, Math.min(colCount - 1, mpNode.colIndex));

          if (mpCol === colIdx) {
            const mpIsMain = mpNode.firstParentBranches.has(selected[colIdx]);
            if (mpIsMain) {
              // Back-merge desde master hacia una sub-rama (ej. "Update branch"): se valida desvío al renderizar
              edgeInfoMap.set(`${commit.sha}->${mp}`, {
                sameCol: true,
                passSubLane: 0,
                color: MGG.getBranchColor(colIdx),
                isMerge: true,
                isBackMergeFromMain: subLane > 0
              });
            } else {
              let existingMp = lanes.findIndex(
                (slot, idx) => idx >= 1 && slot && slot.sha === mp && !slot.isPassThrough
              );
              if (existingMp === -1) {
                existingMp = lanes.findIndex(
                  (slot, idx) => idx >= 1 && slot && slot.sha === mp
                );
              }

              if (existingMp !== -1) {
                edgeInfoMap.set(`${commit.sha}->${mp}`, {
                  sameCol: true,
                  passSubLane: existingMp,
                  color: MGG.getBranchColor(lanes[existingMp].colorIdx),
                  isMerge: true
                });
              } else {
                const newSub = allocColSubLane(colIdx);
                const mpColorIdx = pickSubColor(colIdx);
                lanes[newSub] = { sha: mp, colorIdx: mpColorIdx, isPassThrough: false };
                edgeInfoMap.set(`${commit.sha}->${mp}`, {
                  sameCol: true,
                  passSubLane: newSub,
                  color: MGG.getBranchColor(mpColorIdx),
                  isMerge: true
                });
              }
            }
          } else {
            // Merge entre distintas columnas seleccionadas (PR entre ramas visibles)
            edgeInfoMap.set(`${commit.sha}->${mp}`, {
              sameCol: false,
              passSubLane: null,
              color: null,
              isMerge: true
            });
          }
        }
      }

      while (lanes.length > 1 && lanes[lanes.length - 1] === null) {
        lanes.pop();
      }
      if (lanes.length > maxSubLanes[colIdx]) {
        maxSubLanes[colIdx] = lanes.length;
      }
    }

    return { subLaneBySha, colorBySha, edgeInfoMap, maxSubLanes };
  }

  // =====================================================================
  // 4. PRIMITIVAS DE TRAZADO SVG Y FLECHAS DE FLUJO
  // =====================================================================

  function getTargetNodeStopDist(commit) {
    const isHead = commit.headBranches && commit.headBranches.length > 0;
    const isMerge = commit.parents && commit.parents.length > 1;
    if (isHead) return 8.6;
    if (isMerge) return 6.2;
    return 5.4;
  }

  function buildArrowPolygon(fx, fy, tx, ty, stopDist, color, fromSha, toSha, size = 6.2) {
    const dx = tx - fx;
    const dy = ty - fy;
    const len = Math.hypot(dx, dy);
    if (len < stopDist + 3.5) return '';

    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;

    const tipX = tx - ux * stopDist;
    const tipY = ty - uy * stopDist;
    const baseLen = size;
    const halfW = size * 0.5;
    const notchLen = size * 0.72;

    const p1x = tipX - ux * baseLen + px * halfW;
    const p1y = tipY - uy * baseLen + py * halfW;
    const nx = tipX - ux * notchLen;
    const ny = tipY - uy * notchLen;
    const p2x = tipX - ux * baseLen - px * halfW;
    const p2y = tipY - uy * baseLen - py * halfW;

    const pts = `${tipX.toFixed(1)},${tipY.toFixed(1)} ${p1x.toFixed(1)},${p1y.toFixed(
      1
    )} ${nx.toFixed(1)},${ny.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`;
    return `<polygon class="mgg-edge mgg-arrow" data-from="${fromSha}" data-to="${toSha}" points="${pts}" fill="${color}" style="color:${color};" />`;
  }

  function buildMidpointArrow(fx, fy, tx, ty, color, fromSha, toSha, size = 5.4) {
    const dx = tx - fx;
    const dy = ty - fy;
    const len = Math.hypot(dx, dy);
    if (len < 120) return '';
    const mx = (fx + tx) / 2;
    const my = (fy + ty) / 2;
    return buildArrowPolygon(
      fx,
      fy,
      mx + (dx / len) * (size * 0.5),
      my + (dy / len) * (size * 0.5),
      0,
      color,
      fromSha,
      toSha,
      size
    );
  }

  function shouldDrawArrow(isIntegrationEdge) {
    if (state.arrowMode === 'none') return false;
    if (state.arrowMode === 'integrations') return isIntegrationEdge;
    return true;
  }

  function buildMergeFlowPath(x2, y2, x1, y1) {
    const dx = x1 - x2;
    const dir = dx >= 0 ? 1 : -1;
    const r = Math.min(8, Math.abs(dx) * 0.45, Math.max(0, y2 - y1) * 0.45);
    if (r < 2) return `M ${x2} ${y2} L ${x2} ${y1} L ${x1} ${y1}`;
    return `M ${x2} ${y2} L ${x2} ${y1 + r} Q ${x2} ${y1}, ${x2 + dir * r} ${y1} L ${x1} ${y1}`;
  }

  function buildBranchFlowPath(x2, y2, x1, y1) {
    const dx = x1 - x2;
    const dir = dx >= 0 ? 1 : -1;
    const r = Math.min(8, Math.abs(dx) * 0.45, Math.max(0, y2 - y1) * 0.45);
    if (r < 2) return `M ${x2} ${y2} L ${x1} ${y2} L ${x1} ${y1}`;
    return `M ${x2} ${y2} L ${x1 - dir * r} ${y2} Q ${x1} ${y2}, ${x1} ${y2 - r} L ${x1} ${y1}`;
  }

  function buildFlowDetourPath(x2, y2, x1, y1, detourX) {
    const dy = Math.max(1, y2 - y1);
    const d1 = detourX - x2;
    const d2 = x1 - detourX;
    const dir1 = d1 >= 0 ? 1 : -1;
    const dir2 = d2 >= 0 ? 1 : -1;
    const r1 = Math.min(7, Math.abs(d1) * 0.45, dy * 0.35);
    const r2 = Math.min(7, Math.abs(d2) * 0.45, dy * 0.35);

    const segs = [`M ${x2} ${y2}`];
    if (Math.abs(d1) >= 1.5) {
      if (r1 < 1.5) segs.push(`L ${detourX} ${y2}`);
      else segs.push(`L ${detourX - dir1 * r1} ${y2} Q ${detourX} ${y2}, ${detourX} ${y2 - r1}`);
    }

    if (Math.abs(d2) < 1.5) {
      segs.push(`L ${x1} ${y1}`);
    } else if (r2 < 1.5) {
      segs.push(`L ${detourX} ${y1} L ${x1} ${y1}`);
    } else {
      segs.push(
        `L ${detourX} ${y1 + r2} Q ${detourX} ${y1}, ${detourX + dir2 * r2} ${y1} L ${x1} ${y1}`
      );
    }

    return segs.join(' ');
  }

  function hasIntermediateNodeAtX(commits, row1, row2, targetX, getX) {
    for (let r = row1 + 1; r < row2; r++) {
      if (Math.abs(getX(commits[r]) - targetX) < 4.5) return true;
    }
    return false;
  }

  // =====================================================================
  // 5. INTERACCIONES DE COLUMNAS (RESIZE + DRAG & DROP + CLIC DERECHO)
  // =====================================================================

  function getMetaCellStyle(metaKey) {
    const w = state.metaWidths[metaKey];
    if (metaKey === 'msg' && (w === null || w === undefined)) {
      return 'flex: 1 1 260px; min-width: 220px;';
    }
    const px = Number(w) || CONSTANTS.DEFAULT_META_WIDTHS[metaKey] || 120;
    return `width: ${px}px; flex: 0 0 ${px}px;`;
  }

  function bindColumnInteractions(graphScroll, selected) {
    graphScroll.querySelectorAll('.mgg-branch-col-resizer').forEach((handle) => {
      handle.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        e.preventDefault();

        const branchName = handle.getAttribute('data-branch');
        const headerEl = handle.closest('.mgg-col-header');
        if (headerEl) headerEl.draggable = false;

        const startX = e.clientX;
        const startW = headerEl
          ? headerEl.getBoundingClientRect().width
          : MGG.getBranchWidth(branchName);
        handle.classList.add('mgg-resizing');
        document.body.classList.add('mgg-no-select');

        let rafId = null;
        const onMove = (ev) => {
          const nextW = Math.min(
            CONSTANTS.MAX_BRANCH_COL_WIDTH,
            Math.max(CONSTANTS.MIN_BRANCH_COL_WIDTH, Math.round(startW + (ev.clientX - startX)))
          );
          if (state.columnWidths[branchName] === nextW) return;
          state.columnWidths[branchName] = nextW;
          if (!rafId) {
            rafId = requestAnimationFrame(() => {
              rafId = null;
              renderGraph();
            });
          }
        };

        const onUp = () => {
          if (rafId) cancelAnimationFrame(rafId);
          document.body.classList.remove('mgg-no-select');
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          MGG.saveCurrentRepoConfig();
          renderGraph();
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });

      handle.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        const branchName = handle.getAttribute('data-branch');
        delete state.columnWidths[branchName];
        MGG.saveCurrentRepoConfig();
        renderGraph();
      });
    });

    graphScroll.querySelectorAll('.mgg-st-graph-resizer').forEach((handle) => {
      handle.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const headerEl = handle.closest('.mgg-col-header');
        const startX = e.clientX;
        const startW = headerEl ? headerEl.getBoundingClientRect().width : 140;
        handle.classList.add('mgg-resizing');
        document.body.classList.add('mgg-no-select');

        let rafId = null;
        const onMove = (ev) => {
          const nextW = Math.min(600, Math.max(85, Math.round(startW + (ev.clientX - startX))));
          if (state.sourceTreeGraphWidth === nextW) return;
          state.sourceTreeGraphWidth = nextW;
          if (!rafId) {
            rafId = requestAnimationFrame(() => {
              rafId = null;
              renderGraph();
            });
          }
        };

        const onUp = () => {
          if (rafId) cancelAnimationFrame(rafId);
          document.body.classList.remove('mgg-no-select');
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          MGG.saveCurrentRepoConfig();
          renderGraph();
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });

      handle.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        state.sourceTreeGraphWidth = null;
        MGG.saveCurrentRepoConfig();
        renderGraph();
      });
    });

    graphScroll.querySelectorAll('.mgg-meta-resizer').forEach((handle) => {
      handle.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const metaKey = handle.getAttribute('data-meta');
        const headerEl = handle.closest('.mgg-meta-col-head');
        if (headerEl) headerEl.draggable = false;

        const startX = e.clientX;
        const startW = headerEl
          ? headerEl.getBoundingClientRect().width
          : state.metaWidths[metaKey] || 120;
        const minW = metaKey === 'msg' ? 140 : 56;
        const maxW = metaKey === 'msg' ? 1100 : 380;

        handle.classList.add('mgg-resizing');
        document.body.classList.add('mgg-no-select');

        let rafId = null;
        const onMove = (ev) => {
          const nextW = Math.min(maxW, Math.max(minW, Math.round(startW + (ev.clientX - startX))));
          if (state.metaWidths[metaKey] === nextW) return;
          state.metaWidths[metaKey] = nextW;
          if (!rafId) {
            rafId = requestAnimationFrame(() => {
              rafId = null;
              renderGraph();
            });
          }
        };

        const onUp = () => {
          if (rafId) cancelAnimationFrame(rafId);
          document.body.classList.remove('mgg-no-select');
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          MGG.saveCurrentRepoConfig();
          renderGraph();
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });

      handle.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        const metaKey = handle.getAttribute('data-meta');
        state.metaWidths[metaKey] = CONSTANTS.DEFAULT_META_WIDTHS[metaKey];
        MGG.saveCurrentRepoConfig();
        renderGraph();
      });
    });

    const branchHeaders = graphScroll.querySelectorAll('.mgg-col-header[draggable="true"]');
    branchHeaders.forEach((colEl) => {
      const branchName = colEl.getAttribute('data-branch');

      colEl.addEventListener('contextmenu', (e) => {
        callbacks.openBranchContextMenu(e, branchName);
      });

      colEl.addEventListener('dragstart', (e) => {
        if (e.target?.classList?.contains('mgg-col-resizer')) {
          e.preventDefault();
          return;
        }
        draggedMetaKey = null;
        draggedBranchName = branchName;
        colEl.classList.add('mgg-col-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', `branch:${branchName}`);
        }
      });

      colEl.addEventListener('dragover', (e) => {
        if (!draggedBranchName || draggedBranchName === branchName) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        const rect = colEl.getBoundingClientRect();
        const isAfter = e.clientX > rect.left + rect.width / 2;
        colEl.classList.toggle('mgg-drop-before', !isAfter);
        colEl.classList.toggle('mgg-drop-after', isAfter);
      });

      colEl.addEventListener('dragleave', () => {
        colEl.classList.remove('mgg-drop-before', 'mgg-drop-after');
      });

      colEl.addEventListener('drop', (e) => {
        if (!draggedBranchName) return;
        e.preventDefault();
        const isAfter = colEl.classList.contains('mgg-drop-after');
        colEl.classList.remove('mgg-drop-before', 'mgg-drop-after');

        const sourceName = draggedBranchName;
        if (!sourceName || sourceName === branchName) return;

        const nextOrder = [...selected];
        const fromIdx = nextOrder.indexOf(sourceName);
        if (fromIdx === -1) return;
        nextOrder.splice(fromIdx, 1);

        let targetIdx = nextOrder.indexOf(branchName);
        if (targetIdx === -1) return;
        if (isAfter) targetIdx += 1;

        nextOrder.splice(targetIdx, 0, sourceName);

        // Solo al arrastrar manualmente fijamos el orden personalizado
        const remaining = state.customColumnOrder.filter((n) => !nextOrder.includes(n));
        state.customColumnOrder = [...nextOrder, ...remaining];
        MGG.saveCurrentRepoConfig();

        draggedBranchName = null;
        callbacks.recomputeColumnsAndRender();
      });

      colEl.addEventListener('dragend', () => {
        draggedBranchName = null;
        branchHeaders.forEach((el) =>
          el.classList.remove('mgg-col-dragging', 'mgg-drop-before', 'mgg-drop-after')
        );
      });
    });

    const metaHeaders = graphScroll.querySelectorAll('.mgg-meta-col-head[draggable="true"]');
    metaHeaders.forEach((colEl) => {
      const metaKey = colEl.getAttribute('data-meta-col');

      colEl.addEventListener('dragstart', (e) => {
        if (e.target?.classList?.contains('mgg-col-resizer')) {
          e.preventDefault();
          return;
        }
        draggedBranchName = null;
        draggedMetaKey = metaKey;
        colEl.classList.add('mgg-col-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', `meta:${metaKey}`);
        }
      });

      colEl.addEventListener('dragover', (e) => {
        if (!draggedMetaKey || draggedMetaKey === metaKey) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        const rect = colEl.getBoundingClientRect();
        const isAfter = e.clientX > rect.left + rect.width / 2;
        colEl.classList.toggle('mgg-drop-before', !isAfter);
        colEl.classList.toggle('mgg-drop-after', isAfter);
      });

      colEl.addEventListener('dragleave', () => {
        colEl.classList.remove('mgg-drop-before', 'mgg-drop-after');
      });

      colEl.addEventListener('drop', (e) => {
        if (!draggedMetaKey) return;
        e.preventDefault();
        const isAfter = colEl.classList.contains('mgg-drop-after');
        colEl.classList.remove('mgg-drop-before', 'mgg-drop-after');

        const sourceKey = draggedMetaKey;
        if (!sourceKey || sourceKey === metaKey) return;

        const nextOrder = [...state.metaColumnOrder];
        const fromIdx = nextOrder.indexOf(sourceKey);
        if (fromIdx === -1) return;
        nextOrder.splice(fromIdx, 1);

        let targetIdx = nextOrder.indexOf(metaKey);
        if (targetIdx === -1) return;
        if (isAfter) targetIdx += 1;

        nextOrder.splice(targetIdx, 0, sourceKey);
        state.metaColumnOrder = nextOrder;
        MGG.saveCurrentRepoConfig();

        draggedMetaKey = null;
        renderGraph();
      });

      colEl.addEventListener('dragend', () => {
        draggedMetaKey = null;
        metaHeaders.forEach((el) =>
          el.classList.remove('mgg-col-dragging', 'mgg-drop-before', 'mgg-drop-after')
        );
      });
    });
  }

  // =====================================================================
  // 6. RENDERIZADO PRINCIPAL DEL GRAFO
  // =====================================================================

  function syncRowSelectionClasses() {
    const graphScroll = ui.overlay?.querySelector('#mgg-graph-scroll');
    if (!graphScroll) return;

    const revertTargets = new Set();
    const revertSources = new Set();

    const inspectShas = state.activeSha ? [state.activeSha] : Array.from(state.selectedShas);
    for (const s of inspectShas) {
      const rel = MGG.getRevertRelationForSha(s);
      if (rel.reverts?.targetSha) revertTargets.add(rel.reverts.targetSha);
      for (const revSha of rel.revertedBy) revertSources.add(revSha);
    }

    graphScroll.querySelectorAll('.mgg-commit-row').forEach((row) => {
      const sha = row.getAttribute('data-sha');
      const isSelected = state.selectedShas.has(sha);
      row.classList.toggle('mgg-row-active', sha === state.activeSha);
      row.classList.toggle('mgg-row-multi', isSelected);
      row.classList.toggle('mgg-row-revert-target', revertTargets.has(sha));
      row.classList.toggle('mgg-row-revert-source', revertSources.has(sha));
      row.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    });
  }

  function renderGraph() {
    const graphScroll = ui.overlay?.querySelector('#mgg-graph-scroll');
    if (!graphScroll) return;

    const prevScrollLeft = graphScroll.scrollLeft;
    const prevScrollTop = graphScroll.scrollTop;

    const selected = MGG.getOrderedSelectedBranches();
    const commits = state.orderedCommits;

    MGG.rebuildRevertRelations();

    if (selected.length === 0 || commits.length === 0) {
      graphScroll.innerHTML =
        '<div class="mgg-empty-state">No hay commits para mostrar con la selección actual.</div>';
      return;
    }

    const ROW_HEIGHT = CONSTANTS.ROW_HEIGHT;
    const isSourceTreeView = state.graphLayout === 'sourcetree';
    const totalHeight = commits.length * ROW_HEIGHT;
    const rowIndexBySha = new Map();
    commits.forEach((c, idx) => rowIndexBySha.set(c.sha, idx));

    let graphWidth = 0;
    let colHeadersHtml = '';
    let svgRails = '';
    const svgUnderlays = [];
    const svgPaths = [];
    const svgArrows = [];
    const svgNodes = [];

    if (isSourceTreeView) {
      const { laneBySha, colorBySha, edgeLanes, maxLanes } = computeSourceTreeLanes(
        commits,
        state.commitMap
      );
      const autoWidth = Math.max(
        110,
        maxLanes * CONSTANTS.COMPACT_LANE_WIDTH + CONSTANTS.COMPACT_PAD_X * 2
      );
      graphWidth = state.sourceTreeGraphWidth
        ? Math.max(autoWidth, state.sourceTreeGraphWidth)
        : autoWidth;

      colHeadersHtml = `
        <div class="mgg-col-header" style="width:${graphWidth}px; color:#00ff41; justify-content:flex-start; padding-left:10px; cursor:default;">
          <span>GRAFO</span>
          <span class="mgg-col-resizer mgg-st-graph-resizer" title="Arrastra para redimensionar (doble clic restablece)"></span>
        </div>
      `;

      const laneX = (l) => CONSTANTS.COMPACT_PAD_X + l * CONSTANTS.COMPACT_LANE_WIDTH;

      commits.forEach((commit, rowIdx) => {
        const myLane = laneBySha.get(commit.sha) ?? 0;
        const x1 = laneX(myLane);
        const y1 = rowIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
        const commitColor = colorBySha.get(commit.sha) || '#00ff41';
        const stopDist = getTargetNodeStopDist(commit);

        commit.parents.forEach((parentSha, pIdx) => {
          const parentRow = rowIndexBySha.get(parentSha);
          if (parentRow === undefined) {
            const endY = Math.min(totalHeight, y1 + ROW_HEIGHT * 0.45);
            svgPaths.push(
              `<line class="mgg-edge" data-from="${commit.sha}" data-to="${parentSha}" x1="${x1}" y1="${y1}" x2="${x1}" y2="${endY}" stroke="${commitColor}" style="color:${commitColor};" stroke-width="1.9" stroke-opacity="0.35" stroke-dasharray="2 3" />`
            );
            return;
          }

          const parentLane = laneBySha.get(parentSha) ?? 0;
          const x2 = laneX(parentLane);
          const y2 = parentRow * ROW_HEIGHT + ROW_HEIGHT / 2;
          const edgeInfo = edgeLanes.get(`${commit.sha}->${parentSha}`);
          const passLane = edgeInfo ? edgeInfo.passLane : pIdx > 0 ? parentLane : myLane;
          const passX = laneX(passLane);
          const isIntegrationEdge = pIdx > 0 || x1 !== x2 || passX !== x1;
          const edgeColor = edgeInfo
            ? edgeInfo.color
            : pIdx > 0
              ? colorBySha.get(parentSha) || commitColor
              : commitColor;

          let d;
          let arrowFromX = x2;
          let arrowFromY = y2;

          if (x1 === x2 && passX === x1) {
            d = `M ${x2} ${y2} L ${x1} ${y1}`;
            arrowFromX = x1;
            arrowFromY = y2;
          } else if (passX !== x1 && passX !== x2) {
            d = buildFlowDetourPath(x2, y2, x1, y1, passX);
            arrowFromX = passX;
            arrowFromY = y1;
          } else if (passX === x2) {
            const elbow = Math.min(ROW_HEIGHT * 0.46, Math.max(7, (y2 - y1) * 0.45));
            d = `M ${x2} ${y2} L ${x2} ${y1 + elbow} L ${x1} ${y1}`;
            arrowFromX = x2;
            arrowFromY = y1 + elbow;
          } else {
            const elbow = Math.min(ROW_HEIGHT * 0.46, Math.max(7, (y2 - y1) * 0.45));
            d = `M ${x2} ${y2} L ${x1} ${y2 - elbow} L ${x1} ${y1}`;
            arrowFromX = x1;
            arrowFromY = y2 - elbow;
          }

          svgUnderlays.push(
            `<path d="${d}" fill="none" stroke="#040805" stroke-width="4.0" stroke-linecap="round" stroke-linejoin="round" />`
          );
          svgPaths.push(
            `<path class="mgg-edge" data-from="${commit.sha}" data-to="${parentSha}" d="${d}" fill="none" stroke="${edgeColor}" style="color:${edgeColor};" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />`
          );

          if (shouldDrawArrow(isIntegrationEdge)) {
            const arrowSize = isIntegrationEdge ? 5.6 : 4.8;
            const poly = buildArrowPolygon(
              arrowFromX,
              arrowFromY,
              x1,
              y1,
              stopDist,
              edgeColor,
              commit.sha,
              parentSha,
              arrowSize
            );
            if (poly) svgArrows.push(poly);
          }
        });

        const isMerge = commit.parents.length > 1;
        const isHead = commit.headBranches.length > 0;
        if (isHead) {
          svgNodes.push(
            `<circle cx="${x1}" cy="${y1}" r="6.8" fill="none" stroke="${commitColor}" stroke-width="1.3" stroke-opacity="0.7" />`
          );
        }
        if (isMerge) {
          svgNodes.push(
            `<circle cx="${x1}" cy="${y1}" r="4.3" fill="#040805" stroke="${commitColor}" stroke-width="2" />`,
            `<circle cx="${x1}" cy="${y1}" r="1.5" fill="${commitColor}" />`
          );
        } else {
          svgNodes.push(
            `<circle cx="${x1}" cy="${y1}" r="3.8" fill="${commitColor}" stroke="#040805" stroke-width="1.4" />`
          );
        }
      });
    } else {
      const { subLaneBySha, colorBySha, edgeInfoMap, maxSubLanes } = computeColumnSubLanes(
        commits,
        state.commitMap,
        selected
      );

      // Reserva espacio mínimo para sub-carriles + márgenes laterales para desvíos limpios
      const colWidths = selected.map((name, idx) => {
        const userW = MGG.getBranchWidth(name);
        const lanesNeeded = maxSubLanes[idx] || 1;
        const minForLanes = 40 + (lanesNeeded - 1) * CONSTANTS.SUB_LANE_STEP;
        return Math.max(userW, minForLanes);
      });

      const colStarts = [];
      let acc = 0;
      for (let i = 0; i < colWidths.length; i++) {
        colStarts.push(acc);
        acc += colWidths[i];
      }
      graphWidth = acc;

      colHeadersHtml = selected
        .map((branchName, idx) => {
          const color = MGG.getBranchColor(idx);
          const w = colWidths[idx];
          const displayLabel = MGG.formatBranchHeaderLabel(branchName);
          return `
            <div
              class="mgg-col-header"
              draggable="true"
              data-mgg-ctx="1"
              data-branch="${MGG.escapeHtml(branchName)}"
              style="width:${w}px; color:${color};"
              title="${MGG.escapeHtml(
                branchName
              )} (Arrastra para mover | Borde derecho para redimensionar | Clic derecho para opciones)"
            >
              <span class="mgg-color-dot" style="background:${color}; box-shadow:0 0 6px ${color};"></span>
              <span class="mgg-col-header-label">${MGG.escapeHtml(displayLabel)}</span>
              <span class="mgg-col-resizer mgg-branch-col-resizer" data-branch="${MGG.escapeHtml(
                branchName
              )}" title="Arrastra para redimensionar (doble clic restablece)"></span>
            </div>
          `;
        })
        .join('');

      const getColBaseX = (colIdx) => {
        const idx = Math.max(0, Math.min(selected.length - 1, colIdx));
        const lanesNeeded = maxSubLanes[idx] || 1;
        if (lanesNeeded <= 1) {
          return colStarts[idx] + Math.round(colWidths[idx] / 2);
        }
        const totalSpan = (lanesNeeded - 1) * CONSTANTS.SUB_LANE_STEP;
        return colStarts[idx] + Math.max(20, Math.round((colWidths[idx] - totalSpan) / 2));
      };

      const getSubLaneX = (colIdx, subLane) => {
        const idx = Math.max(0, Math.min(selected.length - 1, colIdx));
        const maxRight = colStarts[idx] + colWidths[idx] - 12;
        return Math.min(maxRight, getColBaseX(idx) + (subLane || 0) * CONSTANTS.SUB_LANE_STEP);
      };

      const getCommitX = (commit) => {
        const idx = Math.max(0, Math.min(selected.length - 1, commit.colIndex));
        const sub = subLaneBySha.get(commit.sha) ?? 0;
        return getSubLaneX(idx, sub);
      };

      const getCommitColor = (commit) =>
        colorBySha.get(commit.sha) || MGG.getBranchColor(commit.colIndex);

      svgRails = selected
        .map((_, idx) => {
          const x = getColBaseX(idx);
          const color = MGG.getBranchColor(idx);
          return `<line x1="${x}" y1="0" x2="${x}" y2="${totalHeight}" stroke="${color}" stroke-opacity="0.14" stroke-width="1" stroke-dasharray="2 5" />`;
        })
        .join('');

      // Desvíos separados por columna y lado (izquierda/derecha) fuera de las coordenadas de sub-carriles
      const activeDetoursByKey = new Map();
      const DETOUR_STEP = 7;

      function allocateDetourX(colIdx, dirSide, startRow, endRow) {
        const sideKey = `${colIdx}:${dirSide < 0 ? 'L' : 'R'}`;
        if (!activeDetoursByKey.has(sideKey)) activeDetoursByKey.set(sideKey, []);
        const list = activeDetoursByKey.get(sideKey).filter((d) => d.endRow > startRow);

        let slot = 1;
        while (list.some((d) => d.slot === slot)) slot++;
        list.push({ endRow, slot });
        activeDetoursByKey.set(sideKey, list);

        const minLeft = colStarts[colIdx] + 5;
        const maxRight = colStarts[colIdx] + colWidths[colIdx] - 5;

        if (dirSide < 0) {
          const anchorLeft = getColBaseX(colIdx) - 10;
          return Math.max(minLeft, anchorLeft - (slot - 1) * DETOUR_STEP);
        }

        const lastSubX = getSubLaneX(colIdx, (maxSubLanes[colIdx] || 1) - 1);
        const anchorRight = lastSubX + 10;
        return Math.min(maxRight, anchorRight + (slot - 1) * DETOUR_STEP);
      }

      commits.forEach((commit, rowIdx) => {
        const myCol = Math.max(0, Math.min(selected.length - 1, commit.colIndex));
        const x1 = getCommitX(commit);
        const y1 = rowIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
        const commitColor = getCommitColor(commit);
        const stopDist = getTargetNodeStopDist(commit);

        commit.parents.forEach((parentSha, pIdx) => {
          const parentRow = rowIndexBySha.get(parentSha);
          if (parentRow === undefined) {
            const endY = Math.min(totalHeight, y1 + ROW_HEIGHT * 0.45);
            svgPaths.push(
              `<line class="mgg-edge" data-from="${commit.sha}" data-to="${parentSha}" x1="${x1}" y1="${y1}" x2="${x1}" y2="${endY}" stroke="${commitColor}" style="color:${commitColor};" stroke-width="1.9" stroke-opacity="0.35" stroke-dasharray="2 3" />`
            );
            return;
          }

          const parentCommit = commits[parentRow];
          const parentCol = Math.max(0, Math.min(selected.length - 1, parentCommit.colIndex));
          const x2 = getCommitX(parentCommit);
          const y2 = parentRow * ROW_HEIGHT + ROW_HEIGHT / 2;
          const parentColor = getCommitColor(parentCommit);
          const isMergeEdge = pIdx > 0;
          const isSameCol = myCol === parentCol;
          const edgeInfo = edgeInfoMap.get(`${commit.sha}->${parentSha}`);

          const edgeColor =
            (edgeInfo && edgeInfo.color) || (isMergeEdge ? parentColor : commitColor);
          let isIntegrationEdge = isMergeEdge || Math.abs(x1 - x2) >= 2;

          let d;
          let arrowFromX = x2;
          let arrowFromY = y2;
          let midArrowSeg = null;

          if (isSameCol) {
            if (edgeInfo?.isBackMergeFromMain) {
              // Back-merge de master -> sub-rama: evita pisar nodos intermedios en el riel 0
              isIntegrationEdge = true;
              const mainRailBlocked = hasIntermediateNodeAtX(commits, rowIdx, parentRow, x2, getCommitX);
              if (!mainRailBlocked) {
                d = buildMergeFlowPath(x2, y2, x1, y1);
                arrowFromX = x2;
                arrowFromY = y1;
              } else {
                const subRailBlocked = hasIntermediateNodeAtX(commits, rowIdx, parentRow, x1, getCommitX);
                if (!subRailBlocked) {
                  d = buildBranchFlowPath(x2, y2, x1, y1);
                  arrowFromX = x1;
                  arrowFromY = y2;
                } else {
                  const detourX = allocateDetourX(myCol, 1, rowIdx, parentRow);
                  d = buildFlowDetourPath(x2, y2, x1, y1, detourX);
                  arrowFromX = detourX;
                  arrowFromY = y1;
                }
              }
            } else {
              const passSub =
                edgeInfo && edgeInfo.passSubLane !== null && edgeInfo.passSubLane !== undefined
                  ? edgeInfo.passSubLane
                  : isMergeEdge
                    ? subLaneBySha.get(parentSha) ?? 0
                    : subLaneBySha.get(commit.sha) ?? 0;
              const passX = getSubLaneX(myCol, passSub);

              if (Math.abs(x1 - x2) < 1 && Math.abs(passX - x1) < 1) {
                d = `M ${x2} ${y2} L ${x1} ${y1}`;
                arrowFromX = x1;
                arrowFromY = y2;
              } else if (Math.abs(passX - x1) >= 1 && Math.abs(passX - x2) >= 1) {
                isIntegrationEdge = true;
                d = buildFlowDetourPath(x2, y2, x1, y1, passX);
                arrowFromX = passX;
                arrowFromY = y1;
              } else if (Math.abs(passX - x2) < 1) {
                isIntegrationEdge = true;
                d = buildMergeFlowPath(x2, y2, x1, y1);
                arrowFromX = x2;
                arrowFromY = y1;
              } else {
                isIntegrationEdge = true;
                d = buildBranchFlowPath(x2, y2, x1, y1);
                arrowFromX = x1;
                arrowFromY = y2;
              }
            }
          } else if (isMergeEdge) {
            // Merge entre columnas distintas (PR)
            const srcColBlocked = hasIntermediateNodeAtX(commits, rowIdx, parentRow, x2, getCommitX);
            if (!srcColBlocked) {
              d = buildMergeFlowPath(x2, y2, x1, y1);
              arrowFromX = x2;
              arrowFromY = y1;
              midArrowSeg = [x2, y1, x1, y1];
            } else {
              const dirSide = x1 < x2 ? -1 : 1;
              const detourX = allocateDetourX(parentCol, dirSide, rowIdx, parentRow);
              d = buildFlowDetourPath(x2, y2, x1, y1, detourX);
              arrowFromX = detourX;
              arrowFromY = y1;
              midArrowSeg = [detourX, y1, x1, y1];
            }
          } else {
            // Bifurcación (fork) desde otra columna
            const dstColBlocked = hasIntermediateNodeAtX(commits, rowIdx, parentRow, x1, getCommitX);
            if (!dstColBlocked) {
              d = buildBranchFlowPath(x2, y2, x1, y1);
              arrowFromX = x1;
              arrowFromY = y2;
              midArrowSeg = [x2, y2, x1, y2];
            } else {
              const dirSide = x2 < x1 ? -1 : 1;
              const detourX = allocateDetourX(myCol, dirSide, rowIdx, parentRow);
              d = buildFlowDetourPath(x2, y2, x1, y1, detourX);
              arrowFromX = detourX;
              arrowFromY = y1;
              midArrowSeg = [x2, y2, detourX, y2];
            }
          }

          if (!isSameCol || Math.abs(x1 - x2) >= 1 || d.includes('Q')) {
            svgUnderlays.push(
              `<path d="${d}" fill="none" stroke="#040805" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round" />`
            );
          }

          svgPaths.push(
            `<path class="mgg-edge" data-from="${commit.sha}" data-to="${parentSha}" d="${d}" fill="none" stroke="${edgeColor}" style="color:${edgeColor};" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />`
          );

          if (shouldDrawArrow(isIntegrationEdge)) {
            const arrowSize = isIntegrationEdge ? 6.2 : 5.0;
            const poly = buildArrowPolygon(
              arrowFromX,
              arrowFromY,
              x1,
              y1,
              stopDist,
              edgeColor,
              commit.sha,
              parentSha,
              arrowSize
            );
            if (poly) svgArrows.push(poly);

            if (midArrowSeg) {
              const midPoly = buildMidpointArrow(
                midArrowSeg[0],
                midArrowSeg[1],
                midArrowSeg[2],
                midArrowSeg[3],
                edgeColor,
                commit.sha,
                parentSha,
                5.4
              );
              if (midPoly) svgArrows.push(midPoly);
            }
          }
        });

        const isMerge = commit.parents.length > 1;
        const isHead = commit.headBranches.length > 0;

        if (isHead) {
          svgNodes.push(
            `<circle cx="${x1}" cy="${y1}" r="7.2" fill="none" stroke="${commitColor}" stroke-width="1.3" stroke-opacity="0.7" />`
          );
        }

        if (isMerge) {
          svgNodes.push(
            `<circle cx="${x1}" cy="${y1}" r="4.6" fill="#040805" stroke="${commitColor}" stroke-width="2.1" />`,
            `<circle cx="${x1}" cy="${y1}" r="1.6" fill="${commitColor}" />`
          );
        } else {
          svgNodes.push(
            `<circle cx="${x1}" cy="${y1}" r="3.9" fill="${commitColor}" stroke="#040805" stroke-width="1.5" />`
          );
        }
      });
    }

    const metaHeadersHtml = state.metaColumnOrder
      .map((metaKey) => {
        const alignStyle =
          metaKey === 'sha'
            ? 'justify-content:center;'
            : metaKey === 'date'
              ? 'justify-content:flex-end;'
              : 'justify-content:flex-start;';
        return `
          <div
            class="mgg-meta-col-head"
            draggable="true"
            data-meta-col="${metaKey}"
            style="${getMetaCellStyle(metaKey)} ${alignStyle}"
            title="Arrastra para mover columna | Arrastra el borde derecho para redimensionar (doble clic restablece)"
          >
            <span>${MGG.escapeHtml(CONSTANTS.META_COL_LABELS[metaKey])}</span>
            <span class="mgg-col-resizer mgg-meta-resizer" data-meta="${metaKey}" title="Redimensionar (doble clic restablece)"></span>
          </div>
        `;
      })
      .join('');

    const rowsHtml = commits
      .map((commit) => {
        const branchPills = commit.headBranches
          .map((bName) => {
            const idx = selected.indexOf(bName);
            const color = MGG.getBranchColor(Math.max(0, idx));
            const label = MGG.formatBranchHeaderLabel(bName);
            return `<span class="mgg-head-pill" data-mgg-ctx="1" data-pill-branch="${MGG.escapeHtml(
              bName
            )}" title="${MGG.escapeHtml(
              bName
            )} (Clic derecho para opciones)" style="color:${color}; border-color:${color};">${MGG.escapeHtml(
              label
            )}</span>`;
          })
          .join('');

        const tagPills = state.showTags
          ? MGG.getTagsForSha(commit.sha)
              .map(
                (tName) =>
                  `<span class="mgg-tag-pill" data-mgg-ctx="1" data-pill-tag="${MGG.escapeHtml(
                    tName
                  )}" data-pill-sha="${MGG.escapeHtml(commit.sha)}" title="Tag: ${MGG.escapeHtml(
                    tName
                  )} (Clic derecho para opciones / eliminar)">🏷 ${MGG.escapeHtml(tName)}</span>`
              )
              .join('')
          : '';

        const mergeBadge =
          commit.parents.length > 1 ? '<span class="mgg-merge-tag">MERGE</span>' : '';

        const revRel = MGG.getRevertRelationForSha(commit.sha);
        const revertBadge = revRel.reverts
          ? `<span class="mgg-revert-tag" data-jump-sha="${MGG.escapeHtml(
              revRel.reverts.targetSha || ''
            )}" data-raw-sha="${MGG.escapeHtml(
              revRel.reverts.rawSha || ''
            )}" data-pr-num="${revRel.reverts.prNum || ''}" title="${
              revRel.reverts.targetSha
                ? `Revierte ${revRel.reverts.targetSha.slice(0, 7)} (clic para ir al commit original)`
                : revRel.reverts.rawSha
                  ? `Revierte ${revRel.reverts.rawSha.slice(0, 7)} (fuera del rango cargado — clic para explorar)`
                  : 'Commit de Revert'
            }">↺ REVERT</span>`
          : '';

        const revertedBadge =
          revRel.revertedBy.length > 0
            ? `<span class="mgg-reverted-tag" data-jump-sha="${MGG.escapeHtml(
                revRel.revertedBy[0]
              )}" title="Revertido por ${revRel.revertedBy[0].slice(
                0,
                7
              )} (clic para ir al commit de revert)">⚠ REVERTIDO</span>`
            : revRel.recentRevert
              ? `<span class="mgg-reverted-tag" data-revert-url="${MGG.escapeHtml(
                  revRel.recentRevert.url || ''
                )}" title="PR de Revert iniciado en esta sesión (clic para abrir en GitHub)">↺ REVERT PR</span>`
              : '';

        const metaCellsHtml = state.metaColumnOrder
          .map((metaKey) => {
            const style = getMetaCellStyle(metaKey);
            if (metaKey === 'msg') {
              return `
                <div class="mgg-meta-cell mgg-cell-msg" style="${style}">
                  ${branchPills}
                  ${tagPills}
                  ${mergeBadge}
                  ${revertBadge}
                  ${revertedBadge}
                  <span class="mgg-msg-text" title="${MGG.escapeHtml(
                    commit.subject
                  )} (Clic: ver archivos | ↑/↓: navegar | Shift+↑/↓ o Ctrl+Clic: selección múltiple | Doble clic / Enter: Explorador)">${MGG.escapeHtml(
                commit.subject
              )}</span>
                </div>
              `;
            }
            if (metaKey === 'sha') {
              return `<div class="mgg-meta-cell mgg-cell-sha" style="${style}">${MGG.escapeHtml(
                commit.shortSha
              )}</div>`;
            }
            if (metaKey === 'author') {
              return `<div class="mgg-meta-cell mgg-cell-author" style="${style}" title="${MGG.escapeHtml(
                commit.author
              )}">${MGG.escapeHtml(commit.author)}</div>`;
            }
            return `<div class="mgg-meta-cell mgg-cell-date" style="${style}">${MGG.escapeHtml(
              MGG.formatDate(commit.date)
            )}</div>`;
          })
          .join('');

        const isActiveRow = state.activeSha === commit.sha ? 'mgg-row-active' : '';
        const isMultiRow = state.selectedShas.has(commit.sha) ? 'mgg-row-multi' : '';
        const isRevertCls = revRel.reverts ? 'mgg-is-revert-commit' : '';
        const isRevertedCls =
          revRel.revertedBy.length > 0 || revRel.recentRevert ? 'mgg-is-reverted-commit' : '';

        return `
          <div class="mgg-commit-row ${isActiveRow} ${isMultiRow} ${isRevertCls} ${isRevertedCls}" tabindex="0" role="row" aria-selected="${
          state.selectedShas.has(commit.sha) ? 'true' : 'false'
        }" data-mgg-ctx="1" data-sha="${MGG.escapeHtml(
          commit.sha
        )}" style="height:${ROW_HEIGHT}px;">
            <div class="mgg-graph-spacer" style="width:${graphWidth}px;"></div>
            <div class="mgg-row-meta">
              ${metaCellsHtml}
            </div>
          </div>
        `;
      })
      .join('');

    graphScroll.innerHTML = `
      <div class="mgg-canvas-wrapper">
        <div class="mgg-grid-header">
          <div class="mgg-branch-cols-header" style="width:${graphWidth}px;">
            ${colHeadersHtml}
          </div>
          <div class="mgg-meta-headers">
            ${metaHeadersHtml}
          </div>
        </div>
        <div class="mgg-rows-container" style="min-height:${totalHeight}px;">
          <svg
            class="mgg-svg-layer"
            width="${graphWidth}"
            height="${totalHeight}"
            viewBox="0 0 ${graphWidth} ${totalHeight}"
          >
            ${svgRails}
            <g class="mgg-underlay-group">${svgUnderlays.join('')}</g>
            <g class="mgg-edges-group">${svgPaths.join('')}</g>
            <g class="mgg-arrows-group">${svgArrows.join('')}</g>
            <g class="mgg-nodes-group">${svgNodes.join('')}</g>
          </svg>
          ${rowsHtml}
        </div>
      </div>
    `;

    graphScroll.scrollLeft = prevScrollLeft;
    graphScroll.scrollTop = prevScrollTop;

    bindColumnInteractions(graphScroll, selected);

    const svgEl = graphScroll.querySelector('.mgg-svg-layer');
    const edgeIndex = new Map();
    if (svgEl) {
      svgEl.querySelectorAll('.mgg-edge').forEach((el) => {
        const from = el.getAttribute('data-from');
        const to = el.getAttribute('data-to');
        if (from) {
          if (!edgeIndex.has(from)) edgeIndex.set(from, []);
          edgeIndex.get(from).push(el);
        }
        if (to) {
          if (!edgeIndex.has(to)) edgeIndex.set(to, []);
          edgeIndex.get(to).push(el);
        }
      });
    }

    let highlightedEdges = [];
    let hoveredRevertRows = [];

    const rowByShaMap = new Map();
    graphScroll.querySelectorAll('.mgg-commit-row').forEach((row) => {
      rowByShaMap.set(row.getAttribute('data-sha'), row);
    });

    graphScroll.querySelectorAll('.mgg-commit-row').forEach((row) => {
      const sha = row.getAttribute('data-sha');

      row.addEventListener('mouseenter', () => {
        if (svgEl) {
          highlightedEdges.forEach((el) => el.classList.remove('mgg-edge-hot'));
          highlightedEdges = edgeIndex.get(sha) || [];
          if (highlightedEdges.length > 0) {
            svgEl.classList.add('mgg-hovering');
            highlightedEdges.forEach((el) => el.classList.add('mgg-edge-hot'));
          }
        }

        hoveredRevertRows.forEach((el) => el.classList.remove('mgg-row-revert-hover'));
        hoveredRevertRows = [];
        const rel = MGG.getRevertRelationForSha(sha);
        if (rel.reverts?.targetSha && rowByShaMap.has(rel.reverts.targetSha)) {
          const targetRow = rowByShaMap.get(rel.reverts.targetSha);
          targetRow.classList.add('mgg-row-revert-hover');
          hoveredRevertRows.push(targetRow);
        }
        for (const revSha of rel.revertedBy) {
          if (rowByShaMap.has(revSha)) {
            const revRow = rowByShaMap.get(revSha);
            revRow.classList.add('mgg-row-revert-hover');
            hoveredRevertRows.push(revRow);
          }
        }
      });

      row.addEventListener('mouseleave', () => {
        if (svgEl) {
          svgEl.classList.remove('mgg-hovering');
          highlightedEdges.forEach((el) => el.classList.remove('mgg-edge-hot'));
          highlightedEdges = [];
        }
        hoveredRevertRows.forEach((el) => el.classList.remove('mgg-row-revert-hover'));
        hoveredRevertRows = [];
      });

      row.addEventListener('click', (e) => {
        const jumpEl = e.target.closest('[data-jump-sha], [data-revert-url]');
        if (jumpEl) {
          e.stopPropagation();
          const tSha = jumpEl.getAttribute('data-jump-sha');
          const rawSha = jumpEl.getAttribute('data-raw-sha');
          const pNum = Number(jumpEl.getAttribute('data-pr-num'));
          const revUrl = jumpEl.getAttribute('data-revert-url');
          if (tSha && callbacks.selectAndScrollToSha(tSha)) return;
          if (rawSha) {
            MGG.explorer.openForCommit(rawSha);
            return;
          }
          if (revUrl) {
            window.open(revUrl, '_blank', 'noopener,noreferrer');
            return;
          }
          if (pNum > 0 && state.repo) {
            window.open(
              `https://github.com/${state.repo.owner}/${state.repo.repo}/pull/${pNum}`,
              '_blank',
              'noopener,noreferrer'
            );
            return;
          }
        }
        row.focus({ preventScroll: true });
        callbacks.handleCommitRowClick(e, sha);
      });

      row.addEventListener('dblclick', () => {
        const commit = state.commitMap.get(sha);
        if (commit) MGG.explorer.openForCommit(commit);
      });

      row.addEventListener('contextmenu', (e) => {
        const tagPill = e.target.closest('.mgg-tag-pill[data-pill-tag]');
        if (tagPill) {
          callbacks.openTagContextMenu(
            e,
            tagPill.getAttribute('data-pill-tag'),
            tagPill.getAttribute('data-pill-sha')
          );
          return;
        }
        const branchPill = e.target.closest('.mgg-head-pill[data-pill-branch]');
        if (branchPill) {
          callbacks.openBranchContextMenu(e, branchPill.getAttribute('data-pill-branch'));
          return;
        }
        const commit = state.commitMap.get(sha);
        if (commit) {
          if (!state.selectedShas.has(sha)) {
            state.lastAnchorSha = sha;
            callbacks.applySelection([sha], sha, { pushHistory: true });
          }
          callbacks.openCommitContextMenu(e, commit);
        }
      });
    });

    syncRowSelectionClasses();
  }

  MGG.graph = {
    topoSortCommits,
    assignColumnsToCommits,
    buildGraphLayout,
    computeSourceTreeLanes,
    computeColumnSubLanes,
    renderGraph,
    syncRowSelectionClasses
  };
})();
