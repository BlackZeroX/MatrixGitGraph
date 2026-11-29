(() => {
  if (window.__MGG_GITHUB_API_INIT__) return;
  window.__MGG_GITHUB_API_INIT__ = true;

  const MGG = window.MGG;
  const { state, callbacks } = MGG;

  function normalizeFileStatus(raw) {
    const s = String(raw || '').toLowerCase();
    if (s.startsWith('add') || s === 'a') return 'A';
    if (s.startsWith('rem') || s.startsWith('del') || s === 'd') return 'D';
    if (s.startsWith('ren') || s === 'r') return 'R';
    return 'M';
  }

  function extractOwnerFromApiUrl(url) {
    const m = String(url || '').match(/\/repos\/([^/]+)\/[^/?#]+/i);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function extractSsoUrl(ssoHeader) {
    if (!ssoHeader) return 'https://github.com/settings/tokens';
    const match = String(ssoHeader).match(/url=([^\s;]+)/i);
    return match ? match[1] : 'https://github.com/settings/tokens';
  }

  function extractErrorMessage(res) {
    if (!res) return '';
    if (res.data && typeof res.data === 'object' && typeof res.data.message === 'string') {
      return res.data.message;
    }
    if (typeof res.error === 'string') return res.error;
    return '';
  }

  function isSamlEnforcementResponse(res) {
    if (!res || res.status !== 403) return false;
    if (res.ssoHeader && String(res.ssoHeader).toLowerCase().includes('required')) return true;
    const msg = extractErrorMessage(res).toLowerCase();
    return msg.includes('saml') || msg.includes('single sign-on');
  }

  function isRateLimitResponse(res) {
    if (!res) return false;
    if (isSamlEnforcementResponse(res)) return false;
    if (res.status === 429) return true;
    if (res.status === 403) {
      if (res.rateRemaining === 0) return true;
      const msg = extractErrorMessage(res).toLowerCase();
      if (msg.includes('rate limit') || msg.includes('secondary rate') || msg.includes('abuse')) {
        return true;
      }
    }
    return false;
  }

  async function rawFetchWithToken(url, tokenValue, options = {}) {
    try {
      const method = options.method || 'GET';
      const responseType = options.responseType || 'json';
      const headers = {
        Accept: responseType === 'text' ? 'text/plain' : 'application/vnd.github+json',
        ...(options.headers || {})
      };
      if (tokenValue) headers.Authorization = `Bearer ${tokenValue}`;
      if (options.body !== undefined && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }

      const fetchOpts = { method, headers, cache: 'no-store' };
      if (options.body !== undefined) {
        fetchOpts.body =
          typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
      }

      const res = await fetch(url, fetchOpts);

      const remHeader = res.headers.get('x-ratelimit-remaining');
      const limHeader = res.headers.get('x-ratelimit-limit');
      const resetHeader = res.headers.get('x-ratelimit-reset');
      const ssoHeader = res.headers.get('x-github-sso');
      const linkHeader = res.headers.get('link') || '';

      const rateRemaining = remHeader !== null ? Number(remHeader) : null;
      const rateLimit = limHeader !== null ? Number(limHeader) : null;
      const rateResetAt = resetHeader !== null ? Number(resetHeader) * 1000 : null;

      let data = null;
      if (res.status !== 204) {
        if (responseType === 'text' && res.ok) {
          data = await res.text().catch(() => '');
        } else {
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('json')) {
            data = await res.json().catch(() => null);
          } else {
            data = await res.text().catch(() => '');
          }
        }
      }

      const msgLower =
        data && typeof data === 'object' && typeof data.message === 'string'
          ? data.message.toLowerCase()
          : '';

      return {
        ok: res.ok,
        status: res.status,
        data,
        hasNextLink: /rel="next"/i.test(linkHeader),
        rateRemaining,
        rateLimit,
        rateResetAt,
        ssoHeader,
        isSaml:
          res.status === 403 &&
          ((ssoHeader && ssoHeader.toLowerCase().includes('required')) ||
            msgLower.includes('saml') ||
            msgLower.includes('single sign-on')),
        ssoUrl: ssoHeader ? extractSsoUrl(ssoHeader) : 'https://github.com/settings/tokens'
      };
    } catch (err) {
      return { ok: false, status: 0, error: err?.message || String(err) };
    }
  }

  async function githubApiFetch(url, options = {}) {
    const owner = options.owner || extractOwnerFromApiUrl(url) || state.repo?.owner || '';
    const rotateOn404 = Boolean(options.rotateOn404);

    if (state.tokens.length === 0) {
      const res = await rawFetchWithToken(url, '', options);
      if (res.rateRemaining !== null && res.rateRemaining !== undefined) {
        state.anonRateRemaining = res.rateRemaining;
      }
      callbacks.updateRateDisplay();
      return res;
    }

    const total = state.tokens.length;
    const startIdx = Math.min(Math.max(0, state.activeTokenIndex), total - 1);

    let indices = [startIdx];
    if (state.autoRotate && total > 1) {
      const healthy = [];
      for (let offset = 0; offset < total; offset++) {
        const idx = (startIdx + offset) % total;
        const tok = state.tokens[idx];
        const blockedForOrg = MGG.isTokenSamlBlockedForOwner(tok, owner);
        if (!MGG.isTokenCurrentlyExhausted(tok) && tok.status !== 'invalid' && !blockedForOrg) {
          healthy.push(idx);
        }
      }
      indices = healthy.length > 0 ? healthy : [startIdx];
    }

    let lastRes = null;

    for (const idx of indices) {
      const tok = state.tokens[idx];
      const res = await rawFetchWithToken(url, tok.value, options);
      lastRes = res;

      if (res.rateRemaining !== null && res.rateRemaining !== undefined) {
        tok.remaining = res.rateRemaining;
      }
      if (res.rateLimit !== null && res.rateLimit !== undefined) tok.limit = res.rateLimit;
      if (res.rateResetAt) tok.resetAt = res.rateResetAt;

      if (res.ok) {
        tok.status = 'ok';
        MGG.clearTokenSamlForOwner(tok, owner);
        if (state.activeTokenIndex !== idx) state.activeTokenIndex = idx;
        MGG.saveGlobalTokens();
        callbacks.updateControlsUI();
        return res;
      }

      if (res.status === 0) break;

      if (isSamlEnforcementResponse(res)) {
        MGG.markTokenSamlForOwner(tok, owner, res.ssoUrl);
        MGG.saveGlobalTokens();
        callbacks.updateControlsUI();
        if (state.autoRotate) continue;
        break;
      }

      if (isRateLimitResponse(res)) {
        tok.status = 'exhausted';
        tok.remaining = 0;
        MGG.saveGlobalTokens();
        callbacks.updateControlsUI();
        if (state.autoRotate) continue;
        break;
      }

      if (res.status === 401) {
        tok.status = 'invalid';
        MGG.saveGlobalTokens();
        callbacks.updateControlsUI();
        if (state.autoRotate) continue;
        break;
      }

      if (res.status === 403 && state.autoRotate) continue;
      if (res.status === 404 && rotateOn404 && state.autoRotate) continue;

      break;
    }

    MGG.saveGlobalTokens();
    callbacks.updateControlsUI();
    return lastRes;
  }

  async function apiFetchAllBranches(owner, repo) {
    const all = [];
    const maxPages = 10;
    let truncated = false;

    for (let page = 1; page <= maxPages; page++) {
      const res = await githubApiFetch(
        `https://api.github.com/repos/${owner}/${repo}/branches?per_page=100&page=${page}`,
        { owner, rotateOn404: page === 1 }
      );
      if (!res || !res.ok) {
        if (page === 1) return res;
        break;
      }
      const list = Array.isArray(res.data) ? res.data : [];
      for (const b of list) {
        all.push({ name: b.name, commit: { sha: b.commit?.sha || '' }, timestamp: 0 });
      }
      if (list.length < 100 && !res.hasNextLink) break;
      if (page === maxPages && (res.hasNextLink || list.length === 100)) {
        truncated = true;
      }
    }

    return { ok: true, status: 200, data: all, truncated };
  }

  async function apiFetchBranchCommits(owner, repo, branchName, limit) {
    const collected = [];
    const seen = new Set();
    const maxPages = Math.ceil(limit / 100);

    for (let page = 1; page <= maxPages; page++) {
      const perPage = Math.min(100, limit - collected.length);
      if (perPage <= 0) break;

      const url = `https://api.github.com/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(
        branchName
      )}&per_page=${perPage}&page=${page}`;
      const res = await githubApiFetch(url, { owner });
      if (!res || !res.ok) {
        if (page === 1) return res;
        break;
      }

      const list = Array.isArray(res.data) ? res.data : [];
      let added = 0;
      for (const item of list) {
        if (item?.sha && !seen.has(item.sha)) {
          seen.add(item.sha);
          collected.push(item);
          added++;
        }
      }

      if (list.length < perPage || added === 0) break;
    }

    return { ok: true, status: 200, data: collected };
  }

  async function apiFetchTags(owner, repo) {
    const collected = [];
    const seen = new Set();
    const maxPages = 8;

    for (let page = 1; page <= maxPages; page++) {
      const res = await githubApiFetch(
        `https://api.github.com/repos/${owner}/${repo}/tags?per_page=100&page=${page}`,
        { owner }
      );
      if (!res || !res.ok) {
        if (page === 1) return res;
        break;
      }
      const list = Array.isArray(res.data) ? res.data : [];
      for (const t of list) {
        if (t?.name && !seen.has(t.name)) {
          seen.add(t.name);
          collected.push({
            name: t.name,
            sha: t.commit?.sha || '',
            timestamp: 0
          });
        }
      }
      if (list.length < 100 && !res.hasNextLink) break;
    }
    return { ok: true, status: 200, data: collected };
  }

  async function apiFetchCommitDiff(owner, repo, sha) {
    const res = await githubApiFetch(
      `https://api.github.com/repos/${owner}/${repo}/commits/${sha}`,
      { owner }
    );
    if (!res || !res.ok || !res.data || typeof res.data !== 'object') {
      return {
        ok: false,
        status: res?.status || 0,
        error: extractErrorMessage(res) || 'No se pudo obtener el diff del commit vía API.'
      };
    }

    const rawFiles = Array.isArray(res.data.files) ? res.data.files : [];
    const files = rawFiles.map((f) => ({
      filename: f.filename || '',
      previousFilename: f.previous_filename || '',
      status: normalizeFileStatus(f.status),
      additions: Number(f.additions) || 0,
      deletions: Number(f.deletions) || 0,
      patch: f.patch || '',
      blobUrl:
        f.blob_url ||
        `https://github.com/${owner}/${repo}/blob/${sha}/${MGG.encodeBranchPath(f.filename || '')}`
    }));

    const needsHydration = files.some(
      (f) => (!f.patch || !f.patch.trim()) && (f.additions > 0 || f.deletions > 0)
    );
    if (needsHydration && typeof MGG.github?.hydrateMissingFilePatches === 'function') {
      await MGG.github.hydrateMissingFilePatches(owner, repo, sha, files, true);
    }

    const stats = {
      additions: res.data.stats?.additions ?? files.reduce((a, f) => a + f.additions, 0),
      deletions: res.data.stats?.deletions ?? files.reduce((a, f) => a + f.deletions, 0),
      total: files.length
    };

    return { ok: true, files, stats };
  }

  async function apiFetchFileHistory(owner, repo, sha, filePath) {
    const url = `https://api.github.com/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(
      sha
    )}&path=${encodeURIComponent(filePath)}&per_page=40`;
    const res = await githubApiFetch(url, { owner });
    if (!res || !res.ok || !Array.isArray(res.data)) {
      return {
        ok: false,
        error: extractErrorMessage(res) || 'No se pudo cargar el historial del archivo.'
      };
    }

    const commits = res.data.map((item) => {
      const dateStr = item.commit?.committer?.date || item.commit?.author?.date || '';
      const msg = item.commit?.message || '';
      return {
        sha: item.sha,
        shortSha: item.sha.slice(0, 7),
        message: msg,
        subject: msg.split('\n')[0],
        author: item.author?.login || item.commit?.author?.name || 'Desconocido',
        authorEmail: item.commit?.author?.email || '',
        date: dateStr,
        timestamp: MGG.parseTimestamp(dateStr),
        htmlUrl: item.html_url || `https://github.com/${owner}/${repo}/commit/${item.sha}`
      };
    });

    return { ok: true, commits };
  }

  async function apiCreateTag(owner, repo, sha, tagName, message) {
    let targetObjectSha = sha;

    if (message && message.trim()) {
      const tagObjRes = await githubApiFetch(
        `https://api.github.com/repos/${owner}/${repo}/git/tags`,
        {
          owner,
          method: 'POST',
          body: {
            tag: tagName,
            message: message.trim(),
            object: sha,
            type: 'commit'
          }
        }
      );
      if (!tagObjRes || !tagObjRes.ok) {
        return {
          ok: false,
          status: tagObjRes?.status || 0,
          isSaml: tagObjRes?.isSaml,
          error: extractErrorMessage(tagObjRes) || 'Error al crear objeto tag anotado.'
        };
      }
      if (tagObjRes.data?.sha) targetObjectSha = tagObjRes.data.sha;
    }

    const refRes = await githubApiFetch(
      `https://api.github.com/repos/${owner}/${repo}/git/refs`,
      {
        owner,
        method: 'POST',
        body: {
          ref: `refs/tags/${tagName}`,
          sha: targetObjectSha
        }
      }
    );

    if (!refRes || !refRes.ok) {
      return {
        ok: false,
        status: refRes?.status || 0,
        isSaml: refRes?.isSaml,
        error: extractErrorMessage(refRes) || 'Error al crear referencia de tag.'
      };
    }

    return {
      ok: true,
      url: `https://github.com/${owner}/${repo}/releases/tag/${encodeURIComponent(tagName)}`
    };
  }

  async function apiDeleteTag(owner, repo, tagName) {
    const encodedTag = MGG.encodeBranchPath(tagName);
    const res = await githubApiFetch(
      `https://api.github.com/repos/${owner}/${repo}/git/refs/tags/${encodedTag}`,
      { owner, method: 'DELETE' }
    );

    if (!res || (!res.ok && res.status !== 204)) {
      return {
        ok: false,
        status: res?.status || 0,
        isSaml: res?.isSaml,
        error: extractErrorMessage(res) || `Error HTTP ${res?.status || 0} al eliminar el tag.`
      };
    }

    return { ok: true };
  }

  async function apiCreatePullRequest(owner, repo, head, base, title, body, draft = false) {
    const res = await githubApiFetch(`https://api.github.com/repos/${owner}/${repo}/pulls`, {
      owner,
      method: 'POST',
      body: {
        title: title.trim(),
        head,
        base,
        body: body || '',
        draft: Boolean(draft)
      }
    });

    if (!res || !res.ok) {
      const detailErrors = Array.isArray(res?.data?.errors)
        ? res.data.errors
            .map((e) => e?.message || e?.code)
            .filter(Boolean)
            .join(' | ')
        : '';
      const baseMsg =
        extractErrorMessage(res) || `Error HTTP ${res?.status || 0} al crear PR.`;
      return {
        ok: false,
        status: res?.status || 0,
        isSaml: res?.isSaml,
        error: detailErrors ? `${baseMsg}: ${detailErrors}` : baseMsg
      };
    }

    return {
      ok: true,
      number: res.data?.number || null,
      url: res.data?.html_url || `https://github.com/${owner}/${repo}/pulls`
    };
  }

  async function checkAllTokensRateLimit() {
    if (state.tokens.length === 0) {
      callbacks.setStatus('No hay PATs guardados para verificar.');
      return;
    }

    callbacks.setStatus(`Verificando cuotas de ${state.tokens.length} PAT(s)...`);

    await Promise.all(
      state.tokens.map(async (tok) => {
        const res = await rawFetchWithToken('https://api.github.com/rate_limit', tok.value);
        if (res.ok && res.data?.resources?.core) {
          const core = res.data.resources.core;
          tok.remaining = core.remaining;
          tok.limit = core.limit;
          tok.resetAt = core.reset ? core.reset * 1000 : null;
          tok.status = core.remaining === 0 ? 'exhausted' : 'ok';
        } else if (res.status === 401) {
          tok.status = 'invalid';
          tok.remaining = null;
        } else if (isRateLimitResponse(res)) {
          tok.status = 'exhausted';
          tok.remaining = 0;
        }
      })
    );

    MGG.saveGlobalTokens();
    callbacks.updateControlsUI();
    callbacks.setStatus('Cuotas de PATs actualizadas.');
  }

  MGG.github = Object.assign(MGG.github || {}, {
    normalizeFileStatus,
    extractOwnerFromApiUrl,
    extractSsoUrl,
    isSamlEnforcementResponse,
    isRateLimitResponse,
    rawFetchWithToken,
    githubApiFetch,
    apiFetchAllBranches,
    apiFetchBranchCommits,
    apiFetchTags,
    apiFetchCommitDiff,
    apiFetchFileHistory,
    apiCreateTag,
    apiDeleteTag,
    apiCreatePullRequest,
    checkAllTokensRateLimit
  });
})();
