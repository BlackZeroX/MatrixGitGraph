# >_ MATRIX // GIT GRAPH v2.5

Extensión de Chrome (Manifest V3) con estética **Matrix** para visualizar y operar repositorios de GitHub con un grafo de commits y ramas estilo **SourceTree** o por **Columnas**, soporte dual **API GitHub (Multi-PAT)** y **Sesión Web (SAML SSO)**, visor de diffs/historial y gestión rápida de repositorios, ramas, tags y Pull Requests.

**Autor:** Ortega Avila, Miguel Angel

---

## Características principales

* **Motor topológico y de trazado SVG (`js/mgg-graph.js`):**
  * Ordenamiento topológico mediante algoritmo de Kahn con desempate por fecha.
  * Cálculo transitivo de pertenencia de commits (`ownershipOrder`) respetando ramas troncales (`main`, `master`, `develop`, `dev`) y cadenas `first-parent`.
  * **Dos modos de visualización:** *Vista: Columnas* (con sub-carriles paralelos y desvíos sin colisiones) y *Vista: SourceTree* (grafo compacto con colores diferenciados por rama/integración).
  * Control de flechas de flujo (*Todas*, *Integraciones*, *Ocultas*), encabezados cortos (`Headers cortos`) y visibilidad de `Tags`.
  * Reordenamiento por *drag & drop* y redimensionamiento de columnas y metadatos (`Commit / Referencias`, `Hash`, `Autor`, `Fecha`).
* **Soporte dual API + Sesión Web SAML SSO (`js/mgg-github-api.js`, `js/mgg-github-web.js`):**
  * Pool de múltiples PATs con auto-rotación ante límites de tasa (`403`/`429`), tokens inválidos (`401`) o bloqueos SAML aislados por organización.
  * Modo **Sesión Web (SAML)** para repositorios corporativos protegidos por SSO o cuando se requiere operar con las cookies de sesión activa del navegador.
  * Caché de padres por repositorio con política LRU y guardado con *debounce* en `chrome.storage.local` (`js/mgg-core.js`).
* **Explorador de archivos, Diff y panel inferior 30% / 70% (`js/mgg-diff.js`, `js/mgg-explorer.js`, `js/mgg-panels.js`):**
  * Selección individual o múltiple (`Ctrl+Clic` / `Shift+Clic`) con historial de navegación (`⌂`, `◀`, `▶`, `✕` y `Alt+←` / `Alt+→`).
  * Visor de diffs en **Split / Merge** o **Unificado**, navegación entre cambios y pestaña de **Historial por archivo** (quién editó y cuándo).
* **Acciones rápidas desde interfaz y menú contextual (`js/mgg-ui-dialogs.js`, `js/content.js`):**
  * Switcher y gestor de repositorios con favoritos, grupos, búsqueda y ordenamiento.
  * Árbol jerárquico de ramas (`/`), filtro rápido, chips por prefijo y sección colapsable de `Tags`.
  * Creación de Pull Requests (vía API PAT, Sesión SAML o enlace de comparación en GitHub), creación/eliminación de Tags y ejecución de **PR Revert**.

---

## Estructura del proyecto

```text
MatrixGitGraph/
├── manifest.json
├── css/
│   ├── mgg-base.css
│   ├── mgg-panels.css
│   ├── mgg-graph.css
│   └── mgg-explorer.css
└── js/
    ├── mgg-core.js
    ├── mgg-diff.js
    ├── mgg-github-api.js
    ├── mgg-github-web.js
    ├── mgg-graph.js
    ├── mgg-ui-dialogs.js
    ├── mgg-explorer.js
    ├── mgg-panels.js
    └── content.js
