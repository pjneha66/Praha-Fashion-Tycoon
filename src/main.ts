import './style.css';
import {
  GARMENTS,
  GARMENT_IDS,
  FABRICS,
  FABRIC_IDS,
  PATTERNS,
  PATTERN_IDS,
  NECKLINES,
  NECKLINE_IDS,
  SLEEVES,
  SLEEVE_IDS,
  COLLARS,
  COLLAR_IDS,
  FITS,
  FIT_IDS,
  PLACEMENTS,
  PLACEMENT_IDS,
  defaultDesign,
  normalizeDesign,
  summarizeDesign,
  maxProductionBatch,
  designSignature,
  runwayLookScore,
  targetDemographic,
  brandPositioning,
  type GarmentDesign,
  type GarmentId,
  type FabricId,
  type PatternId,
  type NecklineId,
  type SleeveId,
  type CollarId,
  type FitId,
  type PlacementId,
  isGarmentId,
  isFabricId,
  isPatternId,
} from './fashion.ts';
import {
  TYPES,
  money,
  newGame,
  season,
  trend,
  unitCost,
  type GameAction,
  type GameState,
  type Product,
  type Quality,
} from './sim.ts';
import { loadGame, saveGame } from './save.ts';
import { createSimulationRunner } from './simulation.ts';
import {
  SKIN_TONES,
  HAIR_COLORS,
  EYE_COLORS,
  HAIR_STYLES,
  HAIR_STYLE_LABELS,
  FOOTWEAR_IDS,
  FOOTWEAR_LABELS,
  ACCESSORY_IDS,
  ACCESSORY_LABELS,
  ANIMATION_CLIPS,
  ANIMATION_LABELS,
  EXPRESSION_IDS,
  defaultAppearance,
  normalizeAppearance,
  seededAppearance,
  type CharacterAppearance,
  type AnimationClipId,
  type ExpressionId,
  type Gender,
  type AccessoryId,
  type HairStyleId,
  type FootwearId,
} from './body.ts';
import type {
  AtelierOptions,
  BackgroundPreset,
  CameraView,
  FashionScene,
  LightingPreset,
  QualityPreset,
  RunwayCameraMode,
  SceneMode,
  SceneStats,
} from './scene.ts';

type PanelTab = 'designer' | 'collections' | 'business' | 'runway' | 'reports';
type BusinessAction = 'hire' | 'campaign' | 'runway' | 'expand';
type DesignerSheet = 'garments' | 'fabric' | 'color' | 'fit' | 'model' | 'pricing';

const BUSINESS_ACTIONS: readonly BusinessAction[] = ['hire', 'campaign', 'runway', 'expand'];
const TABS: ReadonlyArray<readonly [PanelTab, string]> = [
  ['designer', 'Designer'],
  ['collections', 'Collections'],
  ['business', 'Business'],
  ['runway', 'Runway'],
  ['reports', 'Reports'],
];
const QUALITY_LABELS: Record<Quality, string> = { 1: 'Standard', 2: 'Premium', 3: 'Luxury' };
const BACKGROUNDS: Record<BackgroundPreset, string> = {
  ivory: 'Ivory Studio', rose: 'Rose Atelier', midnight: 'Midnight Editorial', garden: 'Garden Studio',
};
const LIGHTINGS: Record<LightingPreset, string> = {
  softbox: 'Softbox', golden: 'Golden Hour', editorial: 'Editorial Contrast', cool: 'Cool Studio',
};
const EXPRESSIONS: Record<ExpressionId, string> = {
  neutral: 'Neutral', smile: 'Smile', confident: 'Confident', surprised: 'Surprised', serious: 'Focused',
};
const SKIN_NAMES = ['Porcelain', 'Light Sand', 'Warm Beige', 'Golden Tan', 'Deep Bronze', 'Rich Umber', 'Espresso', 'Fair Rose'];
const HAIR_NAMES = ['Espresso', 'Dark Cocoa', 'Chestnut', 'Caramel', 'Honey Blonde', 'Raven', 'Auburn', 'Platinum'];
const EYE_NAMES = ['Brown', 'Ocean Blue', 'Forest Green', 'Hazel', 'Storm Grey', 'Amber'];
const CURATED_COLORS = [
  '#f4f0e7', '#1f252b', '#a6c2a2', '#df8a68', '#bb82a1', '#46717a',
  '#cba65c', '#9c2f3a', '#384b7a', '#e6c89c', '#6b7b5e', '#8c4a5e',
];
const NUMERIC_DRAFT_FIELDS = new Set([
  'patternScale', 'patternRotation', 'patternSpacing', 'pockets', 'embroidery', 'thickness', 'garmentLength',
]);
const BOOLEAN_DRAFT_FIELDS = new Set(['buttons', 'zipper', 'belt']);
const STRING_DRAFT_FIELDS = new Set([
  'color', 'patternColor', 'patternAccent', 'patternPlacement', 'neckline', 'sleeve', 'collar', 'fit',
  'logo', 'logoPlacement', 'logoColor',
]);
const APPEARANCE_SLIDERS = new Set(['height', 'shoulders', 'bust', 'waist', 'hips', 'legs']);
const APPEARANCE_SELECTS = new Set(['hairStyle', 'hairColor', 'eyeColor', 'footwear', 'accessory']);

const app = getElement<HTMLDivElement>('#app');
app.innerHTML = `
<div class="app-shell">
  <header class="topbar">
    <div class="brand"><span class="mark" aria-hidden="true">P</span><div><strong>PRAHA</strong><small>FASHION TYCOON</small></div></div>
    <div id="stats" class="stats" aria-label="Business summary"></div>
    <div class="top-actions"><button id="next" class="primary day-button" type="button">Open for day <span aria-hidden="true">→</span></button></div>
  </header>
  <main class="workspace">
    <section class="studio" aria-label="3D preview and stage">
      <div class="studio-head">
        <div><span class="eyebrow" id="stage-eyebrow">FASHION STUDIO</span><h1 id="stage-title">Praha Atelier</h1><p id="season"></p></div>
        <div class="stage-switch" role="group" aria-label="3D scene">
          <button type="button" data-stage="atelier">Atelier</button>
          <button type="button" data-stage="boutique">Boutique</button>
          <button type="button" data-stage="runway">Runway</button>
        </div>
      </div>
      <div class="viewport" id="viewport">
        <div class="scene-host" id="scene-host"></div>
        <div class="stage-toolbar" id="stage-toolbar"></div>
        <div class="scene-overlay" id="scene-loading">Preparing the 3D studio…</div>
      </div>
      <div class="studio-footer"><span id="gesture-hint">Drag to rotate · Scroll or pinch to zoom</span><span id="scene-status">3D studio loading</span></div>
    </section>
    <aside class="panel-shell">
      <nav id="nav" class="main-nav" aria-label="Sections">
        ${TABS.map(([id, label]) => `<button type="button" data-tab="${id}">${label}</button>`).join('')}
      </nav>
      <div id="panel" class="panel"></div>
      <div id="notice" class="notice" role="status" aria-live="polite"></div>
    </aside>
  </main>
  <footer class="footer">
    <span>PRAHA FASHION TYCOON · ATELIER EDITION</span>
    <span class="footer-right"><span id="save-status">Local save ready</span><button id="reset" class="quiet" type="button">New game</button></span>
  </footer>
</div>`;

const panel = getElement<HTMLDivElement>('#panel');
const notice = getElement<HTMLDivElement>('#notice');
const sceneHost = getElement<HTMLDivElement>('#scene-host');
const sceneLoadingEl = getElement<HTMLDivElement>('#scene-loading');
const stageToolbar = getElement<HTMLDivElement>('#stage-toolbar');
const stageSwitch = getElement<HTMLDivElement>('.stage-switch');

const simulation = createSimulationRunner();
let state: GameState = newGame();
let activeTab: PanelTab = 'designer';
let stageMode: SceneMode = 'atelier';
let draft: GarmentDesign = defaultDesign('dress');
let draftQuality: Quality = 2;
let collectionName = 'Aurora Look';
let editingProductId: number | null = null;
let appearance: CharacterAppearance = defaultAppearance('female');
let poseChoice: AnimationClipId = 'pose';
let expressionChoice: ExpressionId = 'confident';
let backgroundPreset: BackgroundPreset = 'ivory';
let lightingPreset: LightingPreset = 'softbox';
let cameraView: CameraView = 'front';
let photoMode = false;
let launchQuantity = 10;
let undoStack: GarmentDesign[] = [];
let redoStack: GarmentDesign[] = [];
let editSnapshot: GarmentDesign | null = null;
let actionQueue: Promise<void> = Promise.resolve();
let designBusy = false;
let designerSheet: DesignerSheet = 'garments';
const sectionOpen: Record<string, boolean> = { garment: true, pattern: true, fit: true, model: false };

let sceneApi: FashionScene | null = null;
let sceneModulePromise: Promise<typeof import('./scene.ts')> | null = null;
let sceneModule: typeof import('./scene.ts') | null = null;
let sceneLoading = false;
let sceneFailed = false;
let latestStats: SceneStats | null = null;
let previewTimer: number | null = null;
let contextRecoveryTimer: number | null = null;
let configuredRunwaySig = '';
let runwayCameraSetting: RunwayCameraMode = 'auto';
let qualityPreset: QualityPreset = 'auto';
let batterySaving = false;
let lowMemoryMode = false;
let thumbnailToken = 0;

function getElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Required page element not found: ${selector}`);
  return element;
}

function getElementWithin<T extends Element>(selector: string, parent: ParentNode): T {
  const element = parent.querySelector<T>(selector);
  if (!element) throw new Error(`Required element not found: ${selector}`);
  return element;
}

function escapeHtml(value: unknown): string {
  const entities: Record<string, string> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  };
  return String(value).replace(/[&<>"']/g, (character) => entities[character] ?? character);
}

function setNotice(message: string, kind: 'info' | 'error' = 'info'): void {
  notice.textContent = message;
  notice.classList.toggle('error', kind === 'error' && message.length > 0);
  notice.classList.toggle('info', kind === 'info' && message.length > 0);
}

function setSaveStatus(message: string): void {
  const element = document.getElementById('save-status');
  if (element) element.textContent = message;
}

function isQuality(value: number): value is Quality {
  return value === 1 || value === 2 || value === 3;
}

function isBusinessAction(value: string | undefined): value is BusinessAction {
  return value !== undefined && BUSINESS_ACTIONS.includes(value as BusinessAction);
}

function isPanelTab(value: string | undefined): value is PanelTab {
  return value === 'designer' || value === 'collections' || value === 'business' || value === 'runway' || value === 'reports';
}

function save(): void {
  setSaveStatus('Saving…');
  void saveGame(state).then(() => {
    setSaveStatus('Saved locally');
  }).catch(() => {
    setSaveStatus('Local save unavailable');
    setNotice('Local save is unavailable on this device.', 'error');
  });
}

async function dispatch(action: GameAction): Promise<GameState | null> {
  let resolveResult: (value: GameState | null) => void = () => undefined;
  const resultPromise = new Promise<GameState | null>((resolve) => { resolveResult = resolve; });
  actionQueue = actionQueue.then(async () => {
    try {
      const result = await simulation.run(state, action);
      if (!result.ok) {
        setNotice(result.error, 'error');
        resolveResult(null);
        return;
      }
      state = result.state;
      save();
      setNotice(state.log[0] ?? '', 'info');
      render();
      if (sceneApi) {
        if (stageMode === 'boutique') sceneApi.update(state);
        if (stageMode === 'runway') {
          configuredRunwaySig = '';
          syncRunwayScene(false);
        }
      }
      resolveResult(state);
    } catch {
      setNotice('The simulation could not complete that action.', 'error');
      resolveResult(null);
    }
  });
  return resultPromise;
}

// ---------------------------------------------------------------------------
// Local visual helpers (no Three.js in the main bundle)
// ---------------------------------------------------------------------------

function patternStyle(pattern: PatternId, base: string, color: string, accent: string): string {
  const b = escapeHtml(base);
  const c = escapeHtml(color);
  const a = escapeHtml(accent);
  switch (pattern) {
    case 'solid':
      return `background:${b};`;
    case 'stripes':
      return `background:repeating-linear-gradient(90deg, ${c} 0 8px, ${b} 8px 18px, ${a} 18px 19px);`;
    case 'checks':
      return `background-color:${b};background-image:linear-gradient(45deg, ${c} 25%, transparent 25%, transparent 75%, ${c} 75%), linear-gradient(45deg, ${c} 25%, transparent 25%, transparent 75%, ${c} 75%);background-size:18px 18px;background-position:0 0, 9px 9px;`;
    case 'polka':
      return `background-color:${b};background-image:radial-gradient(circle, ${c} 0 24%, transparent 26%);background-size:20px 20px;`;
    case 'floral':
      return `background-color:${b};background-image:radial-gradient(circle at 50% 50%, ${a} 0 10%, ${c} 11% 28%, transparent 30%), radial-gradient(circle at 20% 20%, ${c} 0 8%, transparent 10%);background-size:34px 34px, 34px 34px;`;
    case 'paisley':
      return `background-color:${b};background-image:radial-gradient(ellipse at 35% 50%, ${c} 0 16%, transparent 19%), radial-gradient(ellipse at 78% 80%, ${a} 0 12%, transparent 15%);background-size:34px 34px;`;
    case 'geometric':
      return `background-color:${b};background-image:linear-gradient(135deg, ${c} 25%, transparent 25%), linear-gradient(225deg, ${c} 25%, transparent 25%), linear-gradient(45deg, ${a} 25%, transparent 25%);background-size:22px 22px;`;
    case 'abstract':
      return `background:linear-gradient(125deg, ${b} 0 28%, ${c} 28% 48%, ${a} 48% 58%, ${b} 58% 74%, ${c} 74% 100%);`;
    case 'camouflage':
      return `background-color:${b};background-image:radial-gradient(ellipse at 28% 36%, ${c} 0 24%, transparent 26%), radial-gradient(ellipse at 74% 68%, ${a} 0 22%, transparent 25%), radial-gradient(ellipse at 62% 18%, ${c} 0 15%, transparent 18%);background-size:42px 38px;`;
    case 'traditional':
      return `background-color:${b};background-image:radial-gradient(circle, ${c} 0 14%, transparent 16%), radial-gradient(circle, ${a} 0 7%, transparent 9%);background-size:24px 24px, 24px 24px;background-position:0 0, 12px 12px;`;
  }
}

function fabricSwatchStyle(id: FabricId, highlightColor?: string): string {
  const fabric = FABRICS[id];
  const base = highlightColor ?? fabric.colors[0];
  const second = fabric.colors[1] ?? '#ffffff';
  switch (id) {
    case 'denim':
      return `background-color:${base};background-image:repeating-linear-gradient(135deg, rgba(255,255,255,.16) 0 2px, transparent 2px 5px);`;
    case 'knit':
      return `background-color:${base};background-image:repeating-linear-gradient(90deg, rgba(255,255,255,.18) 0 2px, transparent 2px 6px);`;
    case 'lace':
      return `background-color:${base};background-image:radial-gradient(circle, transparent 0 28%, ${second} 30% 36%, transparent 38%);background-size:14px 14px;`;
    case 'velvet':
      return `background:radial-gradient(circle at 30% 25%, ${second} 0 12%, transparent 45%), ${base};`;
    case 'satin':
    case 'silk':
      return `background:linear-gradient(125deg, ${base} 0%, ${second} 45%, ${base} 100%);`;
    case 'leather':
      return `background-color:${base};background-image:radial-gradient(circle at 70% 30%, rgba(255,255,255,.18), transparent 35%);`;
    case 'linen':
      return `background-color:${base};background-image:repeating-linear-gradient(0deg, rgba(0,0,0,.07) 0 1px, transparent 1px 4px), repeating-linear-gradient(90deg, rgba(0,0,0,.05) 0 1px, transparent 1px 5px);`;
    default:
      return `background:linear-gradient(140deg, ${base}, ${second});`;
  }
}

// ---------------------------------------------------------------------------
// Scene lifecycle and lazy loading
// ---------------------------------------------------------------------------

function getSceneModule(): Promise<typeof import('./scene.ts')> {
  if (!sceneModulePromise) {
    sceneModulePromise = import('./scene.ts').then((module) => {
      sceneModule = module;
      return module;
    }).catch((error) => {
      sceneModulePromise = null;
      throw error;
    });
  }
  return sceneModulePromise;
}

function updateRuntimeDom(): void {
  const sceneStatus = document.getElementById('scene-status');
  const units = state.products.reduce((total, product) => total + product.stock, 0);
  const businessText = `${state.store} boutique${state.store === 1 ? '' : 's'} · ${state.staff} staff · ${units} units`;
  if (sceneStatus) {
    if (sceneFailed) sceneStatus.textContent = `${businessText} · 2D management mode`;
    else if (sceneApi) {
      if (latestStats) {
        sceneStatus.textContent = `${businessText} · ${latestStats.backend === 'webgpu' ? 'WebGPU' : 'WebGL2'} · ${latestStats.fps.toFixed(0)} FPS · ${latestStats.pixelRatio.toFixed(2)}×`;
      } else {
        sceneStatus.textContent = `${businessText} · ${sceneApi.backend === 'webgpu' ? 'WebGPU' : 'WebGL2'} · measuring performance…`;
      }
    } else {
      sceneStatus.textContent = `${businessText} · 3D studio loading`;
    }
  }
  const diagnostics = document.getElementById('runtime-diagnostics');
  if (diagnostics) diagnostics.innerHTML = runtimeDiagnosticsHtml();
}

function runtimeDiagnosticsHtml(): string {
  if (!sceneApi && !latestStats) {
    return '<p class="muted">The 3D engine is still loading. Live measurements will appear here once the first frames render.</p>';
  }
  const stats = latestStats;
  const backendName = stats?.backend ?? sceneApi?.backend ?? 'webgl2';
  return `
    <div class="diagnostic-grid">
      <div><small>RENDERER</small><strong>${backendName === 'webgpu' ? 'WebGPU' : 'WebGL2'}</strong></div>
      <div><small>MEASURED FPS</small><strong>${stats ? stats.fps.toFixed(1) : '—'}</strong></div>
      <div><small>FRAME TIME</small><strong>${stats ? `${stats.frameMs.toFixed(1)} ms` : '—'}</strong></div>
      <div><small>PIXEL RATIO</small><strong>${stats ? `${stats.pixelRatio.toFixed(2)}×` : '—'}</strong></div>
      <div><small>QUALITY</small><strong>${qualityPreset}${batterySaving ? ' · battery' : ''}${lowMemoryMode ? ' · low memory' : ''}</strong></div>
      <div><small>DRAW CALLS / TRIS</small><strong>${stats ? `${stats.calls} / ${stats.triangles.toLocaleString()}` : '—'}</strong></div>
    </div>
    <p class="hint">Measured live in this browser from the active scene. Frame rate varies by device, view and quality preset.</p>`;
}

async function initializeScene(): Promise<void> {
  if (sceneLoading) return;
  sceneLoading = true;
  sceneFailed = false;
  sceneLoadingEl.hidden = false;
  sceneLoadingEl.textContent = 'Preparing the 3D studio…';
  sceneHost.replaceChildren();
  updateRuntimeDom();
  try {
    const module = await getSceneModule();
    const mounted = await module.mountScene(sceneHost, {
      onStats: (stats) => {
        latestStats = stats;
        updateRuntimeDom();
      },
      onContextLost: () => {
        setNotice('3D graphics context lost — rebuilding the scene…', 'error');
        if (contextRecoveryTimer !== null) return;
        contextRecoveryTimer = window.setTimeout(() => {
          contextRecoveryTimer = null;
          void rebuildScene();
        }, 1500);
      },
      onContextRestored: () => {
        setNotice('3D graphics restored.', 'info');
      },
    });
    sceneApi = mounted;
    latestStats = null;
    sceneApi.setQuality(qualityPreset);
    sceneApi.setBatterySaving(batterySaving);
    sceneLoadingEl.hidden = true;
    sceneLoading = false;
    if (notice.textContent.includes('context lost')) setNotice('3D graphics restored — scene rebuilt.', 'info');
    syncScene();
  } catch (error) {
    console.warn('Could not initialize the 3D studio.', error);
    sceneApi = null;
    sceneFailed = true;
    sceneLoading = false;
    sceneLoadingEl.hidden = true;
    sceneHost.innerHTML = `<div class="fallback"><strong>3D preview unavailable on this device</strong><p>You can still design, price, produce and manage your fashion house.</p><button type="button" data-retry-scene>Retry 3D</button></div>`;
    updateRuntimeDom();
  }
}

async function rebuildScene(): Promise<void> {
  if (sceneApi) {
    try { sceneApi.dispose(); } catch { /* ignore disposal issues during recovery */ }
  }
  sceneApi = null;
  configuredRunwaySig = '';
  latestStats = null;
  sceneHost.replaceChildren();
  await initializeScene();
}

function atelierOptions(): AtelierOptions {
  return {
    design: draft,
    appearance,
    pose: poseChoice,
    expression: expressionChoice,
    background: backgroundPreset,
    lighting: lightingPreset,
    cameraView,
    autoRotate: false,
    photoMode,
  };
}

function applyDesignerPreviewNow(): void {
  if (!sceneApi) return;
  if (stageMode === 'atelier') sceneApi.setAtelier(atelierOptions());
}

function schedulePreview(): void {
  if (previewTimer !== null) return;
  previewTimer = window.setTimeout(() => {
    previewTimer = null;
    applyDesignerPreviewNow();
  }, 45);
}

function runwayLookProducts(currentState: GameState): Product[] {
  return currentState.products.filter((product) => product.stock > 0).slice(-4);
}

function runwayAppearances(): CharacterAppearance[] {
  const first = normalizeAppearance(appearance);
  const list: CharacterAppearance[] = [first];
  const genderOrder: Gender[] = ['male', 'female', 'male'];
  for (let index = 0; index < 3; index++) {
    const seeded = seededAppearance(510 + index * 83);
    list.push(normalizeAppearance({
      ...seeded,
      gender: genderOrder[index]!,
      height: 1.74 + index * 0.05,
      hairStyle: index === 0 ? 'short' : index === 1 ? 'ponytail' : 'curly',
      accessory: index === 1 ? 'necklace' : 'none',
    }));
  }
  return list;
}

function runwaySignature(currentState: GameState): string {
  return runwayLookProducts(currentState).map((product) => `${product.id}:${designSignature(product.design)}`).join('|');
}

function syncRunwayScene(forcePlay: boolean): void {
  if (!sceneApi) {
    configuredRunwaySig = '';
    return;
  }
  if (!sceneApi) return;
  const looks = runwayLookProducts(state);
  const signature = runwaySignature(state);
  if (forcePlay || signature !== configuredRunwaySig) {
    configuredRunwaySig = signature;
    const latest = looks[looks.length - 1];
    sceneApi.setRunway(looks, runwayAppearances(), latest?.name ?? 'Atelier Collection');
  }
  sceneApi.setMode('runway');
  if (forcePlay && looks.length) sceneApi.playRunway();
  sceneApi.setRunwayCameraMode(runwayCameraSetting);
}

function syncScene(): void {
  if (!sceneApi) {
    updateRuntimeDom();
    return;
  }
  if (stageMode === 'atelier') {
    sceneApi.setMode('atelier');
    sceneApi.setAtelier(atelierOptions());
  } else if (stageMode === 'boutique') {
    sceneApi.setMode('boutique');
    sceneApi.update(state);
  } else {
    syncRunwayScene(false);
  }
  renderStageToolbar();
  updateRuntimeDom();
}

// ---------------------------------------------------------------------------
// Rendering: header, navigation and stage chrome
// ---------------------------------------------------------------------------

function renderHeader(): void {
  const stats: Array<[string, string]> = [
    ['CASH', money(state.cash)],
    ['REPUTATION', `${state.fame}/100`],
    ['BUZZ', `${state.buzz}/100`],
    ['DAY', String(state.day)],
  ];
  getElement<HTMLDivElement>('#stats').innerHTML = stats
    .map(([label, value]) => `<div><small>${label}</small><strong>${value}</strong></div>`)
    .join('');
  getElement<HTMLParagraphElement>('#season').textContent =
    `${season(state)} season · Trending: ${trend(state)} · ${state.store} boutique${state.store === 1 ? '' : 's'} · ${state.staff} staff`;
}

function renderNav(): void {
  getElement<HTMLElement>('#nav').querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
    const selected = button.dataset.tab === activeTab;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
}

function renderStageToolbar(): void {
  let html = '';
  if (stageMode === 'atelier') {
    const views: Array<[CameraView, string]> = [
      ['front', 'Front'], ['side', 'Side'], ['rear', 'Rear'], ['orbit', '360°'], ['portrait', 'Portrait'], ['detail', 'Close-up'],
    ];
    html += views.map(([view, label]) =>
      `<button type="button" data-stage-view="${view}" aria-pressed="${cameraView === view}">${label}</button>`,
    ).join('');
    html += `<button type="button" data-stage-photo aria-pressed="${photoMode}">Photo mode</button>`;
    html += '<button type="button" data-stage-reset>Reset view</button>';
  } else if (stageMode === 'boutique') {
    html += '<button type="button" data-stage-reset>Reset view</button>';
  } else {
    html += `<button type="button" data-runway-camera="auto" aria-pressed="${runwayCameraSetting === 'auto'}">Auto camera</button>`;
    html += `<button type="button" data-runway-camera="manual" aria-pressed="${runwayCameraSetting === 'manual'}">Manual camera</button>`;
    html += '<button type="button" data-stage-replay>Replay show</button>';
    html += '<button type="button" data-stage-reset>Reset camera</button>';
  }
  stageToolbar.innerHTML = html;
}

function updateStageChrome(): void {
  const meta: Record<SceneMode, { eyebrow: string; title: string }> = {
    atelier: { eyebrow: 'FASHION STUDIO', title: 'Praha Atelier' },
    boutique: { eyebrow: 'FLAGSHIP BOUTIQUE', title: 'The Boutique Floor' },
    runway: { eyebrow: 'RUNWAY', title: 'Praha Runway' },
  };
  const selected = meta[stageMode];
  getElement<HTMLSpanElement>('#stage-eyebrow').textContent = selected.eyebrow;
  getElement<HTMLHeadingElement>('#stage-title').textContent = selected.title;
  getElement<HTMLSpanElement>('#gesture-hint').textContent = stageMode === 'runway'
    ? (runwayCameraSetting === 'auto' ? 'Automatic cinematic camera · choose Manual for free orbit' : 'Drag to orbit · Scroll / pinch to zoom')
    : stageMode === 'boutique'
      ? 'Drag to explore the boutique · Scroll / pinch to zoom'
      : 'Drag to rotate · Scroll / pinch to zoom · Arrow keys walk model';
  stageSwitch.querySelectorAll<HTMLButtonElement>('[data-stage]').forEach((button) => {
    const active = button.dataset.stage === stageMode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  renderStageToolbar();
  updateRuntimeDom();
}

function render(): void {
  renderHeader();
  renderNav();
  renderPanel();
  updateStageChrome();
}

function renderPanel(): void {
  if (activeTab === 'designer') renderDesignerPanel();
  else if (activeTab === 'collections') renderCollectionsPanel();
  else if (activeTab === 'business') renderBusinessPanel();
  else if (activeTab === 'runway') renderRunwayPanel();
  else renderReportsPanel();
}

// ---------------------------------------------------------------------------
// Designer workspace
// ---------------------------------------------------------------------------

function formatOutput(name: string, value: string | number | boolean): string {
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  if (typeof value === 'number') {
    if (name === 'height') return `${value.toFixed(2)} m`;
    if (name === 'patternRotation') return `${Math.round(value)}°`;
    if (name === 'patternScale' || name === 'patternSpacing' || name === 'thickness') return `${value.toFixed(2)}×`;
    if (name === 'garmentLength') return `${Math.round(value * 100)}%`;
    if (name === 'embroidery') return `${Math.round(value)}%`;
    if (name === 'pockets') return `${Math.round(value)} pocket${Math.round(value) === 1 ? '' : 's'}`;
    if (APPEARANCE_SLIDERS.has(name)) return `${Math.round(value * 100)}%`;
    return String(value);
  }
  return value;
}

function rangeField(
  name: string,
  label: string,
  min: number,
  max: number,
  step: number,
  value: number,
): string {
  const id = `field-${name}`;
  return `<div class="range-field">
    <div class="range-head"><label for="${id}">${label}</label><output for="${id}" data-output="${name}">${formatOutput(name, value)}</output></div>
    <input id="${id}" name="${name}" type="range" min="${min}" max="${max}" step="${step}" value="${value}">
  </div>`;
}

function selectField(
  name: string,
  label: string,
  options: ReadonlyArray<readonly [string, string]>,
  selected: string,
): string {
  return `<label class="field">${label}<select name="${name}">${options.map(([value, text]) =>
    `<option value="${escapeHtml(value)}"${value === selected ? ' selected' : ''}>${escapeHtml(text)}</option>`,
  ).join('')}</select></label>`;
}

function optionsFromIds<T extends string>(
  ids: readonly T[],
  labels: Record<T, string>,
  selected: T,
): ReadonlyArray<readonly [T, string]> {
  return ids.map((id) => [id, labels[id]] as const);
}

function selectedFabricDetail(id: FabricId): string {
  const fabric = FABRICS[id];
  return `<div class="fabric-detail-card">
    <div class="fabric-detail-head"><span class="fabric-swatch fabric-${id}" style="${fabricSwatchStyle(id)}"></span><div><strong>${fabric.label}</strong><p>${fabric.description}</p></div></div>
    <div class="stat-pills">
      <span>Weight ${fabric.weight} gsm</span><span>Durability ${fabric.durability}/5</span><span>Comfort ${fabric.comfort}/5</span>
      <span>Flexibility ${fabric.flexibility}/5</span><span>Drape ${Math.round(fabric.drape * 100)}%</span><span>Quality ${fabric.perceivedQuality.toFixed(2)}×</span>
      <span>Cost ${fabric.costFactor.toFixed(2)}×</span><span>Returns +${(fabric.returnRisk * 100).toFixed(1)}%</span>
    </div>
  </div>`;
}

function designerMetricsHtml(): string {
  const category = GARMENTS[draft.garment].category;
  const summary = summarizeDesign(draft, draftQuality, TYPES[category].cost, TYPES[category].price);
  return `
    <div class="metric-card highlight"><small>RECOMMENDED RETAIL</small><strong>${money(summary.recommendedPrice)}</strong><span>${summary.profitMargin}% gross margin</span></div>
    <div class="metric-card"><small>UNIT COST</small><strong>${money(summary.materialCost)}</strong><span>Includes materials & labour</span></div>
    <div class="metric-card"><small>FABRIC REQUIRED</small><strong>${summary.fabricUnits.toFixed(2)} yd</strong><span>${FABRICS[draft.fabric].label} · ${FABRICS[draft.fabric].weight} gsm</span></div>
    <div class="metric-card"><small>PRODUCTION</small><strong>${summary.productionMinutes} min</strong><span>Complexity ${summary.manufacturingComplexity}/5</span></div>
    <div class="metric-card"><small>BRAND POSITIONING</small><strong>${escapeHtml(summary.brandPositioning)}</strong><span>${escapeHtml(summary.targetDemographic)}</span></div>
    <div class="metric-card"><small>DEMAND SIGNAL</small><strong>${summary.demandMultiplier.toFixed(2)}×</strong><span>Quality ${summary.qualityScore}/100 · Returns ${(summary.returnRate * 100).toFixed(1)}%</span></div>
    <div class="metric-card wide"><small>COST BREAKDOWN & RUNWAY</small><span>Fabric ${money(summary.costBreakdown.fabric)} · Labour ${money(summary.costBreakdown.labor)} · Detailing ${money(summary.costBreakdown.detailing)} · Pattern ${money(summary.costBreakdown.pattern)} · Runway appeal ${summary.runwayAppeal}</span></div>`;
}

function editSnapshotArm(): void {
  if (activeTab === 'designer' && editSnapshot === null) editSnapshot = structuredClone(draft);
}

function commitEdit(): void {
  if (editSnapshot === null) return;
  if (designSignature(editSnapshot) !== designSignature(draft)) {
    undoStack.push(editSnapshot);
    if (undoStack.length > 60) undoStack.shift();
    redoStack = [];
  }
  editSnapshot = null;
  refreshUndoButtons();
}

function applyDraftChange(next: GarmentDesign): void {
  const before = structuredClone(draft);
  draft = normalizeDesign(next, draft);
  if (designSignature(before) !== designSignature(draft)) {
    undoStack.push(before);
    if (undoStack.length > 60) undoStack.shift();
    redoStack = [];
  }
  editSnapshot = null;
  refreshDesignerDynamic();
  schedulePreview();
}

function refreshUndoButtons(): void {
  const undo = document.querySelector<HTMLButtonElement>('#undo-btn');
  const redo = document.querySelector<HTMLButtonElement>('#redo-btn');
  if (undo) undo.disabled = undoStack.length === 0;
  if (redo) redo.disabled = redoStack.length === 0;
}

function refreshPatternPreviews(): void {
  panel.querySelectorAll<HTMLElement>('[data-pattern-preview]').forEach((element) => {
    const pattern = element.dataset.patternPreview;
    if (pattern && isPatternId(pattern)) {
      element.setAttribute('style', patternStyle(pattern, draft.color, draft.patternColor, draft.patternAccent));
    }
  });
  const detail = document.getElementById('pattern-detail');
  if (detail) {
    const pattern = PATTERNS[draft.pattern];
    detail.textContent = `${pattern.label}: ${pattern.description} Appeal ${pattern.appeal.toFixed(2)}× · Cost ${pattern.costFactor.toFixed(2)}×`;
  }
}

function refreshDesignerDynamic(): void {
  const metrics = document.getElementById('designer-metrics');
  if (metrics) metrics.innerHTML = designerMetricsHtml();
  const fabricDetail = document.getElementById('fabric-detail');
  if (fabricDetail) fabricDetail.innerHTML = selectedFabricDetail(draft.fabric);
  const batch = Math.min(200, maxProductionBatch(draft, state.staff));
  if (launchQuantity > batch) launchQuantity = batch;
  if (launchQuantity < 1) launchQuantity = 1;
  const quantityInput = panel.querySelector<HTMLInputElement>('input[name="launchQuantity"]');
  if (quantityInput) {
    quantityInput.max = String(batch);
    if (Number(quantityInput.value) !== launchQuantity) quantityInput.value = String(launchQuantity);
  }
  const category = GARMENTS[draft.garment].category;
  const summary = summarizeDesign(draft, draftQuality, TYPES[category].cost, TYPES[category].price);
  const quick = document.getElementById('designer-quick-metrics');
  if (quick) quick.textContent = `${money(summary.recommendedPrice)} retail · ${money(summary.materialCost)} cost · ${summary.profitMargin}% margin`;
  const editing = editingProductId !== null && state.products.some((product) => product.id === editingProductId);
  const saveFee = editing ? Math.round(90 * draftQuality) : 180 * draftQuality;
  const saveCost = document.getElementById('save-cost');
  if (saveCost) saveCost.textContent = money(saveFee);
  const saveButton = document.getElementById('save-design-btn');
  if (saveButton) saveButton.textContent = `${editing ? 'Update saved design' : 'Save design'} · ${money(saveFee)}`;
  const launchCost = document.getElementById('launch-cost');
  if (launchCost) launchCost.textContent = money(180 * draftQuality + launchQuantity * summary.materialCost);
  const batchHint = document.getElementById('batch-hint');
  if (batchHint) {
    batchHint.textContent = `Atelier capacity: ${batch} units per batch with ${state.staff} staff · ${summary.productionMinutes} min labour per unit. Saving stores the design; launching also produces ${launchQuantity} units.`;
  }
  const duplicateHint = document.getElementById('duplicate-hint');
  if (duplicateHint) duplicateHint.textContent = `Duplicate creates a fresh collection from this design for ${money(180 * draftQuality)}.`;
  refreshPatternPreviews();
  refreshUndoButtons();
}

function renderDesignerPanelLegacy(): void {
  const garment = GARMENTS[draft.garment];
  const editing = editingProductId !== null && state.products.some((product) => product.id === editingProductId);
  panel.innerHTML = `
    <div class="panel-heading">
      <div><h2>Design workspace</h2><p>Sculpt the garment, fit it to a body, check the economics and send it to the floor.</p></div>
      <div class="undo-group" role="group" aria-label="Design history">
        <button type="button" id="undo-btn" data-action="undo">Undo</button>
        <button type="button" id="redo-btn" data-action="redo">Redo</button>
      </div>
    </div>
    <div id="designer-metrics" class="metrics-grid">${designerMetricsHtml()}</div>
    <details class="section" data-section="garment" ${sectionOpen.garment ? 'open' : ''}>
      <summary>Garment & fabric library <span class="section-note">${escapeHtml(garment.label)} · ${escapeHtml(FABRICS[draft.fabric].label)}</span></summary>
      <div class="section-body">
        <div class="field-label">Garment category</div>
        <div class="garment-grid">
          ${GARMENT_IDS.map((id) => {
            const item = GARMENTS[id];
            return `<button type="button" class="garment-chip${draft.garment === id ? ' selected' : ''}" data-garment="${id}" aria-pressed="${draft.garment === id}"><strong>${escapeHtml(item.label)}</strong><small>${escapeHtml(item.category)}</small></button>`;
          }).join('')}
        </div>
        <p class="hint">${escapeHtml(garment.description)} <em>${escapeHtml(garment.silhouette)}</em></p>
        <div class="field-label">Fabric library</div>
        <div class="fabric-grid">
          ${FABRIC_IDS.map((id) => {
            const fabric = FABRICS[id];
            return `<button type="button" class="fabric-chip${draft.fabric === id ? ' selected' : ''}" data-fabric="${id}" aria-pressed="${draft.fabric === id}"><span class="fabric-swatch fabric-${id}" style="${fabricSwatchStyle(id)}"></span><span><strong>${escapeHtml(fabric.label)}</strong><small>${fabric.costFactor.toFixed(2)}× cost · ${fabric.weight} gsm</small></span></button>`;
          }).join('')}
        </div>
        <div id="fabric-detail">${selectedFabricDetail(draft.fabric)}</div>
        <div class="field-row color-field">
          <label for="primary-color">Primary colour</label>
          <input id="primary-color" name="color" type="color" value="${escapeHtml(draft.color)}">
          <code id="color-text">${escapeHtml(draft.color)}</code>
        </div>
        <div class="swatch-row" role="group" aria-label="Curated colour palette">
          ${CURATED_COLORS.map((color) => `<button type="button" class="color-swatch" data-color="${color}" style="background:${color}" aria-label="Use colour ${color}"></button>`).join('')}
        </div>
      </div>
    </details>
    <details class="section" data-section="pattern" ${sectionOpen.pattern ? 'open' : ''}>
      <summary>Pattern, print & brand <span class="section-note">${escapeHtml(PATTERNS[draft.pattern].label)}${draft.logo ? ` · logo ${escapeHtml(draft.logo)}` : ''}</span></summary>
      <div class="section-body">
        <div class="field-label">Pattern library</div>
        <div class="pattern-grid">
          ${PATTERN_IDS.map((id) => `<button type="button" class="pattern-chip${draft.pattern === id ? ' selected' : ''}" data-pattern="${id}" aria-pressed="${draft.pattern === id}"><span class="pattern-preview" data-pattern-preview="${id}" style="${patternStyle(id, draft.color, draft.patternColor, draft.patternAccent)}"></span><strong>${escapeHtml(PATTERNS[id].label)}</strong></button>`).join('')}
        </div>
        <p class="hint" id="pattern-detail">${escapeHtml(PATTERNS[draft.pattern].label)}: ${escapeHtml(PATTERNS[draft.pattern].description)} Appeal ${PATTERNS[draft.pattern].appeal.toFixed(2)}× · Cost ${PATTERNS[draft.pattern].costFactor.toFixed(2)}×</p>
        <div class="two-col">
          <label class="field">Pattern colour<input name="patternColor" type="color" value="${escapeHtml(draft.patternColor)}"></label>
          <label class="field">Accent colour<input name="patternAccent" type="color" value="${escapeHtml(draft.patternAccent)}"></label>
        </div>
        ${rangeField('patternScale', 'Pattern scale', 0.25, 3, 0.05, draft.patternScale)}
        ${rangeField('patternRotation', 'Pattern rotation', 0, 360, 1, draft.patternRotation)}
        ${rangeField('patternSpacing', 'Pattern spacing', 0.5, 3, 0.05, draft.patternSpacing)}
        ${selectField('patternPlacement', 'Pattern placement', optionsFromIds(PLACEMENT_IDS, PLACEMENTS, draft.patternPlacement), draft.patternPlacement)}
        <div class="divider"></div>
        <div class="field-label">Custom brand logo</div>
        <label class="field">Logo text (max 12 characters)<input name="logo" maxlength="12" placeholder="e.g. PRAHA" value="${escapeHtml(draft.logo)}"></label>
        <div class="two-col">
          ${selectField('logoPlacement', 'Logo placement', optionsFromIds(PLACEMENT_IDS, PLACEMENTS, draft.logoPlacement), draft.logoPlacement)}
          <label class="field">Logo colour<input name="logoColor" type="color" value="${escapeHtml(draft.logoColor)}"></label>
        </div>
        <p class="hint">The logo is applied as a real textured decal on the 3D garment and rendered into product thumbnails.</p>
      </div>
    </details>
    <details class="section" data-section="fit" ${sectionOpen.fit ? 'open' : ''}>
      <summary>Fit & tailoring <span class="section-note">${escapeHtml(FITS[draft.fit])} · ${escapeHtml(SLEEVES[draft.sleeve])}</span></summary>
      <div class="section-body">
        <div class="two-col">
          ${selectField('neckline', 'Neckline', optionsFromIds(NECKLINE_IDS, NECKLINES, draft.neckline), draft.neckline)}
          ${selectField('sleeve', 'Sleeve', optionsFromIds(SLEEVE_IDS, SLEEVES, draft.sleeve), draft.sleeve)}
          ${selectField('collar', 'Collar', optionsFromIds(COLLAR_IDS, COLLARS, draft.collar), draft.collar)}
          ${selectField('fit', 'Fit', optionsFromIds(FIT_IDS, FITS, draft.fit), draft.fit)}
        </div>
        ${rangeField('garmentLength', 'Garment length', 0.55, 1.3, 0.01, draft.garmentLength)}
        ${rangeField('thickness', 'Fabric thickness', 0.5, 2, 0.05, draft.thickness)}
        ${rangeField('embroidery', 'Embroidery', 0, 100, 5, draft.embroidery)}
        ${rangeField('pockets', 'Pockets', 0, 3, 1, draft.pockets)}
        <div class="toggle-row">
          <label class="toggle"><input type="checkbox" name="buttons" ${draft.buttons ? 'checked' : ''}><span>Buttons</span></label>
          <label class="toggle"><input type="checkbox" name="zipper" ${draft.zipper ? 'checked' : ''}><span>Zipper</span></label>
          <label class="toggle"><input type="checkbox" name="belt" ${draft.belt ? 'checked' : ''}><span>Belt</span></label>
        </div>
      </div>
    </details>
    <details class="section" data-section="model" ${sectionOpen.model ? 'open' : ''}>
      <summary>Model, body & presentation <span class="section-note">${appearance.gender === 'female' ? 'Female' : 'Male'} · ${appearance.height.toFixed(2)} m</span></summary>
      <div class="section-body">
        <div class="segmented" role="group" aria-label="Model type">
          <button type="button" data-gender="female" aria-pressed="${appearance.gender === 'female'}" class="${appearance.gender === 'female' ? 'selected' : ''}">Female model</button>
          <button type="button" data-gender="male" aria-pressed="${appearance.gender === 'male'}" class="${appearance.gender === 'male' ? 'selected' : ''}">Male model</button>
        </div>
        ${rangeField('height', 'Height', 1.5, 2.02, 0.01, appearance.height)}
        ${rangeField('shoulders', 'Shoulders', 0.76, 1.28, 0.01, appearance.shoulders)}
        ${rangeField('bust', 'Chest / bust', 0.76, 1.34, 0.01, appearance.bust)}
        ${rangeField('waist', 'Waist', 0.74, 1.36, 0.01, appearance.waist)}
        ${rangeField('hips', 'Hips', 0.76, 1.36, 0.01, appearance.hips)}
        ${rangeField('legs', 'Leg proportion', 0.84, 1.16, 0.01, appearance.legs)}
        <div class="field-label">Skin tone</div>
        <div class="swatch-row" role="group" aria-label="Skin tones">
          ${SKIN_TONES.map((tone, index) => `<button type="button" class="tone-swatch${appearance.skinTone === index ? ' selected' : ''}" data-skin="${index}" style="background:${tone}" aria-label="${SKIN_NAMES[index] ?? `Tone ${index + 1}`}" aria-pressed="${appearance.skinTone === index}" title="${SKIN_NAMES[index] ?? `Tone ${index + 1}`}"></button>`).join('')}
        </div>
        <div class="two-col">
          ${selectField('hairStyle', 'Hairstyle', optionsFromIds(HAIR_STYLES, HAIR_STYLE_LABELS, appearance.hairStyle), appearance.hairStyle)}
          ${selectField('hairColor', 'Hair colour', HAIR_COLORS.map((color, index) => [color, HAIR_NAMES[index] ?? `Hair ${index + 1}`] as const), appearance.hairColor)}
          ${selectField('eyeColor', 'Eye colour', EYE_COLORS.map((color, index) => [color, EYE_NAMES[index] ?? `Eye ${index + 1}`] as const), appearance.eyeColor)}
          ${selectField('footwear', 'Footwear', optionsFromIds(FOOTWEAR_IDS, FOOTWEAR_LABELS, appearance.footwear), appearance.footwear)}
        </div>
        ${selectField('accessory', 'Accessory', optionsFromIds(ACCESSORY_IDS, ACCESSORY_LABELS, appearance.accessory), appearance.accessory)}
        <div class="divider"></div>
        <div class="field-label">Stage & photography</div>
        <div class="two-col">
          ${selectField('pose', 'Pose', optionsFromIds(ANIMATION_CLIPS, ANIMATION_LABELS, poseChoice), poseChoice)}
          ${selectField('expression', 'Expression', EXPRESSION_IDS.map((id) => [id, EXPRESSIONS[id]] as const), expressionChoice)}
          ${selectField('background', 'Background', Object.entries(BACKGROUNDS) as Array<[string, string]>, backgroundPreset)}
          ${selectField('lighting', 'Lighting', Object.entries(LIGHTINGS) as Array<[string, string]>, lightingPreset)}
        </div>
        <label class="toggle"><input type="checkbox" name="photoMode" ${photoMode ? 'checked' : ''}><span>Product photography mode (clean backdrop, closer framing)</span></label>
      </div>
    </details>
    <div class="section actions-section">
      <h3>Pricing & launch</h3>
      <label class="field">Collection name<input name="collectionName" maxlength="32" value="${escapeHtml(collectionName)}" placeholder="e.g. Aurora Look"></label>
      <div class="two-col">
        <label class="field">Craft tier<select name="quality">${([1, 2, 3] as Quality[]).map((quality) => `<option value="${quality}"${draftQuality === quality ? ' selected' : ''}>${QUALITY_LABELS[quality]} · ${quality}×</option>`).join('')}</select></label>
        <label class="field">Launch quantity<input name="launchQuantity" type="number" min="1" max="${Math.min(200, maxProductionBatch(draft, state.staff))}" step="1" value="${launchQuantity}"></label>
      </div>
      <p id="batch-hint" class="hint"></p>
      <p id="duplicate-hint" class="hint"></p>
      <div class="designer-actions">
        <button type="button" id="save-design-btn" class="primary" data-action="save">Save design</button>
        <button type="button" data-action="duplicate">Duplicate design</button>
        <button type="button" class="gold" data-action="launch">Launch collection · <span id="launch-cost"></span></button>
      </div>
      ${editing ? `<p class="hint editing-note">Editing saved collection #${editingProductId}. Update it here, or launch a new stocked collection.</p>` : ''}
    </div>`;
  refreshDesignerDynamic();
}

function renderDesignerPanel(): void {
  const garment = GARMENTS[draft.garment];
  const editing = editingProductId !== null && state.products.some((product) => product.id === editingProductId);
  const sheets: ReadonlyArray<readonly [DesignerSheet, string]> = [
    ['garments', 'Garments'], ['fabric', 'Fabric'], ['color', 'Color & print'],
    ['fit', 'Fit'], ['model', 'Model'], ['pricing', 'Pricing'],
  ];
  let body = '';
  if (designerSheet === 'garments') {
    body = `
      <div class="sheet-grid garment-grid">
        ${GARMENT_IDS.map((id) => {
          const item = GARMENTS[id];
          return `<button type="button" class="garment-chip${draft.garment === id ? ' selected' : ''}" data-garment="${id}" aria-pressed="${draft.garment === id}"><strong>${escapeHtml(item.label)}</strong><small>${escapeHtml(item.category)}</small></button>`;
        }).join('')}
      </div>
      <p class="hint sheet-note">${escapeHtml(garment.description)} <em>${escapeHtml(garment.silhouette)}</em></p>`;
  } else if (designerSheet === 'fabric') {
    body = `
      <div class="sheet-grid fabric-grid">
        ${FABRIC_IDS.map((id) => {
          const fabric = FABRICS[id];
          return `<button type="button" class="fabric-chip${draft.fabric === id ? ' selected' : ''}" data-fabric="${id}" aria-pressed="${draft.fabric === id}"><span class="fabric-swatch fabric-${id}" style="${fabricSwatchStyle(id)}"></span><span><strong>${escapeHtml(fabric.label)}</strong><small>${fabric.costFactor.toFixed(2)}× cost · ${fabric.weight} gsm</small></span></button>`;
        }).join('')}
      </div>
      <div id="fabric-detail">${selectedFabricDetail(draft.fabric)}</div>`;
  } else if (designerSheet === 'color') {
    body = `
      <div class="color-row">
        <div class="field-row color-field">
          <label for="primary-color">Primary colour</label>
          <input id="primary-color" name="color" type="color" value="${escapeHtml(draft.color)}">
          <code id="color-text">${escapeHtml(draft.color)}</code>
        </div>
        <div class="swatch-row" role="group" aria-label="Curated colour palette">
          ${CURATED_COLORS.map((color) => `<button type="button" class="color-swatch" data-color="${color}" style="background:${color}" aria-label="Use colour ${color}"></button>`).join('')}
        </div>
      </div>
      <div class="field-label">Pattern library</div>
      <div class="pattern-grid">
        ${PATTERN_IDS.map((id) => `<button type="button" class="pattern-chip${draft.pattern === id ? ' selected' : ''}" data-pattern="${id}" aria-pressed="${draft.pattern === id}"><span class="pattern-preview" data-pattern-preview="${id}" style="${patternStyle(id, draft.color, draft.patternColor, draft.patternAccent)}"></span><strong>${escapeHtml(PATTERNS[id].label)}</strong></button>`).join('')}
      </div>
      <p class="hint" id="pattern-detail">${escapeHtml(PATTERNS[draft.pattern].label)}: ${escapeHtml(PATTERNS[draft.pattern].description)} Appeal ${PATTERNS[draft.pattern].appeal.toFixed(2)}× · Cost ${PATTERNS[draft.pattern].costFactor.toFixed(2)}×</p>
      <div class="two-col">
        <label class="field">Pattern colour<input name="patternColor" type="color" value="${escapeHtml(draft.patternColor)}"></label>
        <label class="field">Accent colour<input name="patternAccent" type="color" value="${escapeHtml(draft.patternAccent)}"></label>
      </div>
      ${rangeField('patternScale', 'Pattern scale', 0.25, 3, 0.05, draft.patternScale)}
      ${rangeField('patternRotation', 'Pattern rotation', 0, 360, 1, draft.patternRotation)}
      ${rangeField('patternSpacing', 'Pattern spacing', 0.5, 3, 0.05, draft.patternSpacing)}
      ${selectField('patternPlacement', 'Pattern placement', optionsFromIds(PLACEMENT_IDS, PLACEMENTS, draft.patternPlacement), draft.patternPlacement)}
      <div class="field-label">Custom brand logo</div>
      <div class="two-col">
        <label class="field">Logo text<input name="logo" maxlength="12" placeholder="PRAHA" value="${escapeHtml(draft.logo)}"></label>
        ${selectField('logoPlacement', 'Logo placement', optionsFromIds(PLACEMENT_IDS, PLACEMENTS, draft.logoPlacement), draft.logoPlacement)}
        <label class="field">Logo colour<input name="logoColor" type="color" value="${escapeHtml(draft.logoColor)}"></label>
      </div>`;
  } else if (designerSheet === 'fit') {
    body = `
      <div class="two-col compact-selects">
        ${selectField('neckline', 'Neckline', optionsFromIds(NECKLINE_IDS, NECKLINES, draft.neckline), draft.neckline)}
        ${selectField('sleeve', 'Sleeve', optionsFromIds(SLEEVE_IDS, SLEEVES, draft.sleeve), draft.sleeve)}
        ${selectField('collar', 'Collar', optionsFromIds(COLLAR_IDS, COLLARS, draft.collar), draft.collar)}
        ${selectField('fit', 'Fit', optionsFromIds(FIT_IDS, FITS, draft.fit), draft.fit)}
      </div>
      ${rangeField('garmentLength', 'Garment length', 0.55, 1.3, 0.01, draft.garmentLength)}
      ${rangeField('thickness', 'Fabric thickness', 0.5, 2, 0.05, draft.thickness)}
      ${rangeField('embroidery', 'Embroidery', 0, 100, 5, draft.embroidery)}
      ${rangeField('pockets', 'Pockets', 0, 3, 1, draft.pockets)}
      <div class="toggle-row">
        <label class="toggle"><input type="checkbox" name="buttons" ${draft.buttons ? 'checked' : ''}><span>Buttons</span></label>
        <label class="toggle"><input type="checkbox" name="zipper" ${draft.zipper ? 'checked' : ''}><span>Zipper</span></label>
        <label class="toggle"><input type="checkbox" name="belt" ${draft.belt ? 'checked' : ''}><span>Belt</span></label>
      </div>`;
  } else if (designerSheet === 'model') {
    body = `
      <div class="segmented" role="group" aria-label="Model type">
        <button type="button" data-gender="female" aria-pressed="${appearance.gender === 'female'}" class="${appearance.gender === 'female' ? 'selected' : ''}">Female</button>
        <button type="button" data-gender="male" aria-pressed="${appearance.gender === 'male'}" class="${appearance.gender === 'male' ? 'selected' : ''}">Male</button>
      </div>
      ${rangeField('height', 'Height', 1.5, 2.02, 0.01, appearance.height)}
      ${rangeField('shoulders', 'Shoulders', 0.76, 1.28, 0.01, appearance.shoulders)}
      ${rangeField('bust', 'Chest / bust', 0.76, 1.34, 0.01, appearance.bust)}
      ${rangeField('waist', 'Waist', 0.74, 1.36, 0.01, appearance.waist)}
      ${rangeField('hips', 'Hips', 0.76, 1.36, 0.01, appearance.hips)}
      ${rangeField('legs', 'Leg proportion', 0.84, 1.16, 0.01, appearance.legs)}
      <div class="swatch-row" role="group" aria-label="Skin tones">
        ${SKIN_TONES.map((tone, index) => `<button type="button" class="tone-swatch${appearance.skinTone === index ? ' selected' : ''}" data-skin="${index}" style="background:${tone}" aria-label="${SKIN_NAMES[index] ?? `Tone ${index + 1}`}" aria-pressed="${appearance.skinTone === index}" title="${SKIN_NAMES[index] ?? `Tone ${index + 1}`}"></button>`).join('')}
      </div>
      <div class="two-col compact-selects">
        ${selectField('hairStyle', 'Hairstyle', optionsFromIds(HAIR_STYLES, HAIR_STYLE_LABELS, appearance.hairStyle), appearance.hairStyle)}
        ${selectField('hairColor', 'Hair colour', HAIR_COLORS.map((color, index) => [color, HAIR_NAMES[index] ?? `Hair ${index + 1}`] as const), appearance.hairColor)}
        ${selectField('eyeColor', 'Eye colour', EYE_COLORS.map((color, index) => [color, EYE_NAMES[index] ?? `Eye ${index + 1}`] as const), appearance.eyeColor)}
        ${selectField('footwear', 'Footwear', optionsFromIds(FOOTWEAR_IDS, FOOTWEAR_LABELS, appearance.footwear), appearance.footwear)}
        ${selectField('accessory', 'Accessory', optionsFromIds(ACCESSORY_IDS, ACCESSORY_LABELS, appearance.accessory), appearance.accessory)}
        ${selectField('pose', 'Pose', optionsFromIds(ANIMATION_CLIPS, ANIMATION_LABELS, poseChoice), poseChoice)}
        ${selectField('expression', 'Expression', EXPRESSION_IDS.map((id) => [id, EXPRESSIONS[id]] as const), expressionChoice)}
        ${selectField('background', 'Backdrop', Object.entries(BACKGROUNDS) as Array<[string, string]>, backgroundPreset)}
        ${selectField('lighting', 'Lighting', Object.entries(LIGHTINGS) as Array<[string, string]>, lightingPreset)}
      </div>
      <label class="toggle"><input type="checkbox" name="photoMode" ${photoMode ? 'checked' : ''}><span>Product photography mode</span></label>`;
  } else {
    body = `
      <div id="designer-metrics" class="metrics-grid">${designerMetricsHtml()}</div>
      <label class="field">Collection name<input name="collectionName" maxlength="32" value="${escapeHtml(collectionName)}" placeholder="e.g. Aurora Look"></label>
      <div class="two-col">
        <label class="field">Craft tier<select name="quality">${([1, 2, 3] as Quality[]).map((quality) => `<option value="${quality}"${draftQuality === quality ? ' selected' : ''}>${QUALITY_LABELS[quality]} · ${quality}×</option>`).join('')}</select></label>
        <label class="field">Launch quantity<input name="launchQuantity" type="number" min="1" max="${Math.min(200, maxProductionBatch(draft, state.staff))}" step="1" value="${launchQuantity}"></label>
      </div>
      <p id="batch-hint" class="hint"></p>
      <p id="duplicate-hint" class="hint"></p>
      <div class="designer-actions">
        <button type="button" id="save-design-btn" class="primary" data-action="save">Save design</button>
        <button type="button" data-action="duplicate">Duplicate design</button>
        <button type="button" class="gold" data-action="launch">Launch collection · <span id="launch-cost"></span></button>
      </div>
      ${editing ? `<p class="hint editing-note">Editing saved collection #${editingProductId}. Update here or launch a new stocked collection.</p>` : ''}`;
  }
  panel.innerHTML = `
    <div class="sheet-head">
      <div class="sheet-title">
        <span class="eyebrow">Praha Atelier</span>
        <strong>${escapeHtml(garment.label)} · ${escapeHtml(FABRICS[draft.fabric].label)}</strong>
        <span id="designer-quick-metrics" class="sheet-quick"></span>
      </div>
      <div class="undo-group" role="group" aria-label="Design history">
        <button type="button" id="undo-btn" data-action="undo">Undo</button>
        <button type="button" id="redo-btn" data-action="redo">Redo</button>
      </div>
    </div>
    <div class="sheet-tabs" role="tablist" aria-label="Designer sheets">
      ${sheets.map(([id, label]) => `<button type="button" role="tab" aria-selected="${designerSheet === id}" class="sheet-tab${designerSheet === id ? ' active' : ''}" data-sheet="${id}">${label}</button>`).join('')}
    </div>
    <div class="sheet-body">${body}</div>`;
  refreshDesignerDynamic();
}

function rerenderDesignerPreservingScroll(): void {
  const scroll = panel.scrollTop;
  renderDesignerPanel();
  panel.scrollTop = scroll;
}

function applyDesignerField(name: string, element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): void {
  if (NUMERIC_DRAFT_FIELDS.has(name)) {
    draft = normalizeDesign({ ...draft, [name]: Number(element.value) }, draft);
  } else if (STRING_DRAFT_FIELDS.has(name)) {
    draft = normalizeDesign({ ...draft, [name]: element.value }, draft);
  } else if (BOOLEAN_DRAFT_FIELDS.has(name) && element instanceof HTMLInputElement) {
    draft = normalizeDesign({ ...draft, [name]: element.checked }, draft);
  } else {
    return;
  }
  const output = panel.querySelector<HTMLOutputElement>(`output[data-output="${name}"]`);
  if (output) output.textContent = formatOutput(name, (draft as unknown as Record<string, unknown>)[name] as number | string | boolean);
}

function updateSliderOutput(name: string, raw: string): void {
  const output = panel.querySelector<HTMLOutputElement>(`output[data-output="${name}"]`);
  if (!output) return;
  if (NUMERIC_DRAFT_FIELDS.has(name)) {
    output.textContent = formatOutput(name, Number(raw));
  } else if (APPEARANCE_SLIDERS.has(name)) {
    output.textContent = formatOutput(name, Number(raw));
  }
}

async function saveDesignFromDraft(): Promise<void> {
  if (designBusy) return;
  const name = collectionName.trim().slice(0, 32);
  if (!name) {
    setNotice('Name your collection before saving it.', 'error');
    panel.querySelector<HTMLInputElement>('input[name="collectionName"]')?.focus();
    return;
  }
  designBusy = true;
  try {
    const existing = editingProductId !== null ? state.products.find((product) => product.id === editingProductId) : undefined;
    if (existing) {
      const next = await dispatch({ type: 'redesign', id: existing.id, design: draft, quality: draftQuality });
      if (next) {
        setNotice(`Updated ${existing.name}. ${money(90 * draftQuality)} design fee charged.`, 'info');
      }
    } else {
      const before = state.nextId;
      const next = await dispatch({ type: 'design', name, quality: draftQuality, color: draft.color, design: draft });
      if (next) {
        const created = next.products.find((product) => product.id >= before);
        editingProductId = created?.id ?? null;
        setNotice(`Saved ${name}${created ? ` as collection #${created.id}` : ''}.`, 'info');
      }
    }
  } finally {
    designBusy = false;
    render();
    refreshDesignerDynamic();
  }
}

async function duplicateDraftDesign(): Promise<void> {
  if (designBusy) return;
  const baseName = (collectionName.trim() || GARMENTS[draft.garment].label).slice(0, 27);
  const name = `${baseName} Copy`.slice(0, 32);
  designBusy = true;
  try {
    const before = state.nextId;
    const next = await dispatch({ type: 'design', name, quality: draftQuality, color: draft.color, design: draft });
    if (next) {
      const created = next.products.find((product) => product.id >= before);
      editingProductId = created?.id ?? editingProductId;
      setNotice(`Duplicated design as ${name}.`, 'info');
    }
  } finally {
    designBusy = false;
    render();
    refreshDesignerDynamic();
  }
}

async function launchCollectionFromDraft(): Promise<void> {
  if (designBusy) return;
  const name = collectionName.trim().slice(0, 32);
  if (!name) {
    setNotice('Name your collection before launching it.', 'error');
    panel.querySelector<HTMLInputElement>('input[name="collectionName"]')?.focus();
    return;
  }
  const batch = Math.min(200, maxProductionBatch(draft, state.staff));
  launchQuantity = Math.max(1, Math.min(batch, Math.round(launchQuantity)));
  designBusy = true;
  try {
    const before = state.nextId;
    const next = await dispatch({ type: 'launch', name, quality: draftQuality, design: draft, quantity: launchQuantity });
    if (next) {
      const created = next.products.find((product) => product.id >= before);
      editingProductId = created?.id ?? null;
      setNotice(`Launched ${name} with ${launchQuantity} units ready for sale.`, 'info');
    }
  } finally {
    designBusy = false;
    render();
    refreshDesignerDynamic();
  }
}

// ---------------------------------------------------------------------------
// Collections panel and real thumbnails
// ---------------------------------------------------------------------------

function thumbnailAppearanceForProduct(product: Product): CharacterAppearance {
  return seededAppearance(product.id * 31 + 7);
}

function collectionCardHtml(product: Product): string {
  const category = product.category;
  const design = product.design;
  const garment = GARMENTS[design.garment];
  const fabric = FABRICS[design.fabric];
  const summary = summarizeDesign(design, product.quality, TYPES[category].cost, TYPES[category].price);
  const batch = Math.min(200, maxProductionBatch(design, state.staff));
  const key = designSignature(design);
  const editing = editingProductId === product.id;
  return `<article class="collection-card" data-thumb-card="${product.id}" data-thumb-key="${escapeHtml(key)}">
    <div class="collection-main">
      <div class="thumb">
        <img class="thumb-img" alt="${escapeHtml(product.name)} — ${escapeHtml(garment.label)}" hidden>
        <div class="thumb-fallback" style="${patternStyle(design.pattern, design.color, design.patternColor, design.patternAccent)}"><span>${escapeHtml(garment.label)}</span></div>
      </div>
      <div class="collection-info">
        <div class="card-head"><h3>${escapeHtml(product.name)}</h3><span class="tag">${escapeHtml(category)}</span>${editing ? '<span class="tag editing">In studio</span>' : ''}</div>
        <p class="muted">${escapeHtml(garment.label)} · ${escapeHtml(fabric.label)} · ${escapeHtml(PATTERNS[design.pattern].label)} · ${QUALITY_LABELS[product.quality]}</p>
        <div class="mini-stats">
          <span><b>${product.stock}</b> in stock</span><span><b>${product.sold}</b> sold</span>
          <span>Cost <b>${money(unitCost(product))}</b></span><span>Price <b>${money(product.price)}</b></span>
          <span>Margin <b>${summary.profitMargin}%</b></span><span>Quality <b>${summary.qualityScore}/100</b></span>
          <span>Returns <b>${(summary.returnRate * 100).toFixed(1)}%</b></span><span>Batch max <b>${batch}</b></span>
        </div>
        <p class="hint">${escapeHtml(summary.brandPositioning)} · ${escapeHtml(summary.targetDemographic)} · ${summary.productionMinutes} min production · ${summary.fabricUnits.toFixed(2)} yd fabric</p>
      </div>
    </div>
    <div class="card-forms">
      <form data-produce="${product.id}" class="inline-form">
        <label>Produce<input name="quantity" type="number" min="1" max="${batch}" value="${Math.min(20, batch)}" required></label>
        <button type="submit">Produce · ${money(unitCost(product))}/unit</button>
      </form>
      <form data-price="${product.id}" class="inline-form">
        <label>Retail price $<input name="price" type="number" min="1" max="1500" value="${product.price}" required></label>
        <button type="submit">Set price</button>
      </form>
    </div>
    <div class="card-actions">
      <button type="button" data-edit-product="${product.id}">Edit in studio</button>
      <button type="button" data-duplicate-product="${product.id}">Duplicate · ${money(120 * product.quality)}</button>
    </div>
  </article>`;
}

function renderCollectionsPanel(): void {
  const products = [...state.products].reverse();
  panel.innerHTML = `
    <div class="panel-heading"><h2>Collections</h2><p>Every look is shared between the studio, factory, boutique, catalogue and runway.</p></div>
    ${products.length
      ? `<p class="panel-intro">${products.length} saved collection${products.length === 1 ? '' : 's'} · ${products.reduce((total, product) => total + product.stock, 0)} units in inventory · Made by ${state.staff} staff, batch limit depends on garment complexity.</p><div class="collection-list">${products.map(collectionCardHtml).join('')}</div>`
      : `<div class="empty-state"><h3>Your first collection starts in the studio</h3><p>Choose a silhouette, fabric and print, then save or launch it to see a real rendered thumbnail and stock it in your boutique.</p><button type="button" class="primary" data-go-designer>Open designer</button></div>`}`;
  hydrateThumbnails();
}

async function hydrateThumbnails(): Promise<void> {
  const run = ++thumbnailToken;
  const cards = Array.from(panel.querySelectorAll<HTMLElement>('[data-thumb-card]'));
  if (!cards.length) return;
  let module: typeof import('./scene.ts');
  try {
    module = await getSceneModule();
  } catch {
    return;
  }
  for (const card of cards) {
    if (run !== thumbnailToken || !card.isConnected) return;
    const id = Number(card.dataset.thumbCard);
    const product = state.products.find((entry) => entry.id === id);
    if (!product) continue;
    const key = designSignature(product.design);
    if (card.dataset.thumbKey !== key) continue;
    const image = card.querySelector<HTMLImageElement>('img.thumb-img');
    const fallback = card.querySelector<HTMLElement>('.thumb-fallback');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    if (run !== thumbnailToken || !card.isConnected) return;
    const url = module.renderDesignThumbnail(product.design, thumbnailAppearanceForProduct(product), 240, 300);
    if (url && image && card.dataset.thumbKey === key) {
      image.src = url;
      image.hidden = false;
      if (fallback) fallback.hidden = true;
    }
  }
}

// ---------------------------------------------------------------------------
// Business panel
// ---------------------------------------------------------------------------

function renderBusinessPanel(): void {
  const stockedCount = state.products.filter((product) => product.stock > 0).length;
  const runwayCooldown = state.runwayDay && state.day - state.runwayDay < 7 ? 7 - state.day + state.runwayDay : 0;
  const items: Array<{ id: BusinessAction; title: string; description: string; cost: string; status: string }> = [
    {
      id: 'hire', title: 'Team', description: 'Raise sales capacity and production batch size. $35 daily wages per employee.',
      cost: money(350), status: `${state.staff} / 16 employees · production capacity scales with team`,
    },
    {
      id: 'campaign', title: 'Social campaign', description: 'Boost consumer demand for five days across all collections.',
      cost: money(650), status: state.campaign ? `${state.campaign} days remaining` : 'Inactive',
    },
    {
      id: 'runway', title: 'Runway show', description: 'Stage your stocked looks. Reputation, customer interest and short-term demand rise with show quality.',
      cost: '$1,200', status: stockedCount < 2 ? `${stockedCount} stocked collections · 2 required` : runwayCooldown ? `Available in ${runwayCooldown} days` : `${stockedCount} stocked looks ready`,
    },
    {
      id: 'expand', title: 'New boutique', description: 'Grow market reach, daily sales capacity and brand presence.',
      cost: money(state.store * 3500), status: state.store === 5 ? 'Maximum network size' : `Requires ${state.store * 12} reputation`,
    },
  ];
  panel.innerHTML = `
    <div class="panel-heading"><h2>Grow your brand</h2><p>Invest in people, visibility, retail and runway moments.</p></div>
    <div class="business-banner"><span>Customer interest (buzz)</span><strong>${state.buzz}/100</strong><small>Buzz lifts daily demand and decays each day. Runway shows restore it.</small></div>
    ${items.map(({ id, title, description, cost, status }) => `<article class="investment"><div><h3>${title}</h3><p>${description}</p><small>${status}</small></div><button type="button" data-business="${id}">${cost}</button></article>`).join('')}
    <div class="summary-bar">Daily operating costs <b>${money(70 * state.store + 35 * state.staff)}</b><span>${state.store} boutique${state.store === 1 ? '' : 's'} · ${state.staff} staff</span></div>`;
}

async function stagePaidRunway(): Promise<void> {
  const next = await dispatch({ type: 'runway' });
  if (!next) return;
  activeTab = 'runway';
  stageMode = 'runway';
  runwayCameraSetting = 'auto';
  configuredRunwaySig = '';
  render();
  syncScene();
}

// ---------------------------------------------------------------------------
// Runway panel
// ---------------------------------------------------------------------------

function runwayShowPreview(currentState: GameState): { score: number; fameGain: number; buzzGain: number; looks: number; variety: number } | null {
  const stocked = currentState.products.filter((product) => product.stock > 0);
  if (!stocked.length) return null;
  const scores = stocked.map((product) => runwayLookScore(product.design, product.quality));
  const average = scores.reduce((total, score) => total + score, 0) / scores.length;
  const variety = new Set(stocked.map((product) => product.design.garment)).size;
  const score = Math.round(Math.max(0, Math.min(100, average + variety * 1.5)));
  return {
    score,
    fameGain: 15 + Math.round(Math.max(0, score - 62) * 0.12),
    buzzGain: Math.min(40, Math.round(10 + score * 0.18)),
    looks: stocked.length,
    variety,
  };
}

function renderRunwayPanel(): void {
  const stocked = state.products.filter((product) => product.stock > 0);
  const looks = runwayLookProducts(state);
  const preview = runwayShowPreview(state);
  const cooldown = state.runwayDay && state.day - state.runwayDay < 7 ? 7 - state.day + state.runwayDay : 0;
  panel.innerHTML = `
    <div class="panel-heading"><h2>Runway studio</h2><p>Multiple models wear your actual stocked designs. Camera choreography, backstage prep, audience, spotlights and flash photography are generated live.</p></div>
    ${preview ? `<div class="runway-summary">
      <div><small>SHOW SCORE ESTIMATE</small><strong>${preview.score}/100</strong></div>
      <div><small>REPUTATION</small><strong>+${preview.fameGain}</strong></div>
      <div><small>CUSTOMER INTEREST</small><strong>+${preview.buzzGain} buzz</strong></div>
    </div>` : ''}
    <div class="runway-controls">
      <div class="segmented" role="group" aria-label="Runway camera mode">
        <button type="button" data-runway-camera="auto" class="${runwayCameraSetting === 'auto' ? 'selected' : ''}" aria-pressed="${runwayCameraSetting === 'auto'}">Auto camera</button>
        <button type="button" data-runway-camera="manual" class="${runwayCameraSetting === 'manual' ? 'selected' : ''}" aria-pressed="${runwayCameraSetting === 'manual'}">Manual camera</button>
      </div>
      <button type="button" data-runway="stage" class="gold">Stage paid show · $1,200</button>
      <button type="button" data-runway="preview">Replay choreography</button>
    </div>
    <p class="hint">${stocked.length < 2 ? 'Two stocked collections are required for a paid show.' : cooldown ? `Paid show cooldown: ${cooldown} day${cooldown === 1 ? '' : 's'} remaining.` : 'Ready to stage. The paid show charges $1,200 once and applies reputation and buzz from your actual designs.'}</p>
    ${looks.length ? `<div class="section-label">FEATURED LOOKS ON THE RUNWAY <span>${looks.length} of ${stocked.length} stocked</span></div>
      <div class="runway-looks">${looks.map((product) => {
        const garment = GARMENTS[product.design.garment];
        return `<article class="runway-look">
          <span class="runway-swatch" style="${patternStyle(product.design.pattern, product.design.color, product.design.patternColor, product.design.patternAccent)}"></span>
          <div><h3>${escapeHtml(product.name)}</h3><p>${escapeHtml(garment.label)} · ${escapeHtml(FABRICS[product.design.fabric].label)} · ${escapeHtml(PATTERNS[product.design.pattern].label)}</p><small>${product.stock} units stocked · Runway appeal ${summarizeDesign(product.design, product.quality, TYPES[product.category].cost, TYPES[product.category].price).runwayAppeal}</small></div>
        </article>`;
      }).join('')}</div>` : `<div class="empty-state"><h3>No stocked looks yet</h3><p>Save a collection, launch it with stock, then stage it on the runway. Two stocked collections unlock paid shows.</p><button type="button" class="primary" data-go-collections>Go to collections</button></div>`}
    <p class="hint">${stocked.length ? 'The runway preview is free to replay. Paid shows are 7-day cooldown events that grow reputation and buzz.' : ''}</p>`;
}

function playRunwayPreview(): void {
  const looks = runwayLookProducts(state);
  if (!looks.length) {
    setNotice('Stock a collection before staging it on the runway.', 'error');
    return;
  }
  runwayCameraSetting = 'auto';
  stageMode = 'runway';
  if (activeTab !== 'runway') activeTab = 'runway';
  render();
  syncRunwayScene(true);
}

// ---------------------------------------------------------------------------
// Reports panel
// ---------------------------------------------------------------------------

function renderReportsPanel(): void {
  const history = state.history.slice(-7);
  const maxRevenue = Math.max(1, ...history.map((entry) => entry.revenue));
  const sortedProducts = [...state.products].sort((a, b) => b.sold * b.price - a.sold * a.price).slice(0, 5);
  panel.innerHTML = `
    <div class="panel-heading"><h2>Business overview</h2><p>Track the atelier's performance and live runtime diagnostics.</p></div>
    <div class="report-grid">
      <div><small>LIFETIME SALES</small><b>${money(state.totalRevenue)}</b></div>
      <div><small>GARMENTS SOLD</small><b>${state.totalSold}</b></div>
      <div><small>CASH</small><b>${money(state.cash)}</b></div>
      <div><small>REPUTATION / BUZZ</small><b>${state.fame} / ${state.buzz}</b></div>
    </div>
    <h3>Revenue · last 7 days</h3>
    <div class="chart">${history.length
      ? history.map((entry) => `<div title="Day ${entry.day}: ${money(entry.revenue)} revenue, ${money(entry.expenses)} expenses, ${entry.sold} sold, ${entry.returns} returned"><span>${money(entry.revenue)}</span><i style="height:${Math.max(2, (entry.revenue / maxRevenue) * 100)}%"></i><small>D${entry.day}</small></div>`).join('')
      : '<p class="muted">Open for business to see daily revenue; the chart appears after your first trading day.</p>'}</div>
    <h3>Performance & battery</h3>
    <div class="runtime-settings">
      <label class="field">Graphics quality<select name="qualityPreset">
        ${(['auto', 'high', 'medium', 'low'] as QualityPreset[]).map((preset) => `<option value="${preset}"${qualityPreset === preset ? ' selected' : ''}>${preset === 'auto' ? 'Auto (adaptive)' : preset[0]!.toUpperCase() + preset.slice(1)}</option>`).join('')}
      </select></label>
      <label class="toggle"><input type="checkbox" name="batterySaving" ${batterySaving ? 'checked' : ''}><span>Battery-saving mode · 30 FPS cap, lower pixel ratio, reduced shadows</span></label>
      <label class="toggle"><input type="checkbox" name="lowMemoryMode" ${lowMemoryMode ? 'checked' : ''}><span>Low-memory mode · low quality preset + battery saving</span></label>
    </div>
    <h3>Runtime diagnostics</h3>
    <div id="runtime-diagnostics" class="diagnostics-card">${runtimeDiagnosticsHtml()}</div>
    <h3>Top collections by revenue</h3>
    ${sortedProducts.length ? `<ul class="performance-list">${sortedProducts.map((product) => `<li><span><b>${escapeHtml(product.name)}</b><small>${product.sold} sold · ${product.stock} in stock</small></span><strong>${money(product.sold * product.price)}</strong></li>`).join('')}</ul>` : '<p class="muted">No sales yet.</p>'}
    <h3>Activity</h3>
    <ul class="activity">${state.log.map((entry) => `<li>${escapeHtml(entry)}</li>`).join('')}</ul>`;
}

// ---------------------------------------------------------------------------
// Navigation and stage switching
// ---------------------------------------------------------------------------

function pushHistory(tab: PanelTab): void {
  try {
    window.history.pushState({ tab }, '');
  } catch {
    // History may be unavailable in sandboxed contexts; navigation still works.
  }
}

function setActiveTab(tab: PanelTab, options: { fromHistory?: boolean } = {}): void {
  if (!isPanelTab(tab)) return;
  activeTab = tab;
  if (tab === 'designer') stageMode = 'atelier';
  else if (tab === 'runway') stageMode = 'runway';
  else stageMode = 'boutique';
  if (!options.fromHistory) pushHistory(tab);
  render();
  if (!options.fromHistory) syncScene();
  else syncScene();
}

function setStageMode(nextMode: SceneMode): void {
  if (nextMode !== 'atelier' && nextMode !== 'boutique' && nextMode !== 'runway') return;
  stageMode = nextMode;
  updateStageChrome();
  if (sceneApi) {
    if (stageMode === 'atelier') {
      sceneApi.setAtelier(atelierOptions());
    } else if (stageMode === 'boutique') {
      sceneApi.setMode('boutique');
      sceneApi.update(state);
    } else {
      syncRunwayScene(false);
    }
  }
}

function applyRouteFromHistory(): void {
  const tab = (window.history.state as { tab?: string } | null)?.tab;
  if (isPanelTab(tab)) {
    activeTab = tab;
    stageMode = tab === 'designer' ? 'atelier' : tab === 'runway' ? 'runway' : 'boutique';
    render();
    syncScene();
  }
}

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

panel.addEventListener('focusin', (event) => {
  if (activeTab !== 'designer') return;
  if (!(event.target instanceof HTMLElement)) return;
  const name = (event.target as HTMLInputElement).name;
  if (name && (NUMERIC_DRAFT_FIELDS.has(name) || STRING_DRAFT_FIELDS.has(name) || BOOLEAN_DRAFT_FIELDS.has(name))) {
    editSnapshotArm();
  }
});

panel.addEventListener('pointerdown', (event) => {
  if (activeTab !== 'designer') return;
  if (!(event.target instanceof HTMLElement)) return;
  const name = (event.target as HTMLInputElement).name;
  if (name && (NUMERIC_DRAFT_FIELDS.has(name) || STRING_DRAFT_FIELDS.has(name) || BOOLEAN_DRAFT_FIELDS.has(name))) {
    editSnapshotArm();
  }
});

panel.addEventListener('toggle', (event) => {
  if (activeTab !== 'designer') return;
  const target = event.target;
  if (target instanceof HTMLDetailsElement && target.dataset.section) {
    sectionOpen[target.dataset.section] = target.open;
  }
}, true);

panel.addEventListener('input', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement)) return;
  if (activeTab !== 'designer') return;
  const name = target.name;
  if (!name) return;
  if (target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && target.type === 'checkbox')) return;
  if (NUMERIC_DRAFT_FIELDS.has(name) || STRING_DRAFT_FIELDS.has(name)) {
    if (editSnapshot === null) editSnapshotArm();
    applyDesignerField(name, target);
    updateSliderOutput(name, target.value);
    if (name === 'color') {
      const colorText = document.getElementById('color-text');
      if (colorText) colorText.textContent = draft.color;
    }
    refreshDesignerDynamic();
    schedulePreview();
  } else if (APPEARANCE_SLIDERS.has(name)) {
    appearance = normalizeAppearance({ ...appearance, [name]: Number(target.value) });
    updateSliderOutput(name, target.value);
    schedulePreview();
  } else if (name === 'launchQuantity') {
    const batch = Math.min(200, maxProductionBatch(draft, state.staff));
    launchQuantity = Math.max(1, Math.min(batch, Math.round(Number(target.value) || 1)));
    refreshDesignerDynamic();
  } else if (name === 'collectionName') {
    collectionName = target.value;
  }
});

panel.addEventListener('change', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement)) return;
  if (activeTab === 'reports') {
    handleRuntimeSettingsChange(target);
    return;
  }
  if (activeTab !== 'designer') return;
  const name = target.name;
  if (!name) return;
  if (DRAFT_FIELDS_HAS(name)) {
    if (target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'color' && name !== 'logo') {
      // select elements arrive here too
    }
    if (target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && target.type === 'checkbox')) {
      if (editSnapshot === null) editSnapshotArm();
      applyDesignerField(name, target);
      commitEdit();
      refreshDesignerDynamic();
      schedulePreview();
      const details = target.closest('details');
      if (details?.dataset.section) sectionOpen[details.dataset.section] = true;
    } else {
      if (editSnapshot === null) editSnapshotArm();
      applyDesignerField(name, target);
      commitEdit();
      refreshDesignerDynamic();
      schedulePreview();
    }
    return;
  }
  if (APPEARANCE_SELECTS.has(name)) {
    appearance = normalizeAppearance({ ...appearance, [name]: target.value });
    schedulePreview();
    return;
  }
  if (name === 'quality') {
    const value = Number(target.value);
    if (isQuality(value)) draftQuality = value;
    refreshDesignerDynamic();
    return;
  }
  if (name === 'pose' && target instanceof HTMLSelectElement) {
    if ((ANIMATION_CLIPS as readonly string[]).includes(target.value)) {
      poseChoice = target.value as AnimationClipId;
      schedulePreview();
    }
    return;
  }
  if (name === 'expression' && target instanceof HTMLSelectElement) {
    if ((EXPRESSION_IDS as readonly string[]).includes(target.value)) {
      expressionChoice = target.value as ExpressionId;
      schedulePreview();
    }
    return;
  }
  if (name === 'background' && target instanceof HTMLSelectElement) {
    if (target.value in BACKGROUNDS) {
      backgroundPreset = target.value as BackgroundPreset;
      schedulePreview();
    }
    return;
  }
  if (name === 'lighting' && target instanceof HTMLSelectElement) {
    if (target.value in LIGHTINGS) {
      lightingPreset = target.value as LightingPreset;
      schedulePreview();
    }
    return;
  }
  if (name === 'photoMode' && target instanceof HTMLInputElement) {
    photoMode = target.checked;
    schedulePreview();
    renderStageToolbar();
    return;
  }
  if (name === 'launchQuantity' && target instanceof HTMLInputElement) {
    const batch = Math.min(200, maxProductionBatch(draft, state.staff));
    launchQuantity = Math.max(1, Math.min(batch, Math.round(Number(target.value) || 1)));
    target.value = String(launchQuantity);
    refreshDesignerDynamic();
    return;
  }
  if (name === 'collectionName' && target instanceof HTMLInputElement) {
    collectionName = target.value;
  }
});

function applyRuntimeSettings(): void {
  if (sceneApi) {
    sceneApi.setQuality(qualityPreset);
    sceneApi.setBatterySaving(batterySaving);
  }
  updateRuntimeDom();
}

function handleRuntimeSettingsChange(target: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): void {
  if (target.name === 'qualityPreset' && target instanceof HTMLSelectElement) {
    const value = target.value;
    if (value === 'auto' || value === 'high' || value === 'medium' || value === 'low') {
      qualityPreset = value;
      lowMemoryMode = false;
      applyRuntimeSettings();
      renderPanel();
    }
  } else if (target.name === 'batterySaving' && target instanceof HTMLInputElement) {
    batterySaving = target.checked;
    lowMemoryMode = false;
    applyRuntimeSettings();
    renderPanel();
  } else if (target.name === 'lowMemoryMode' && target instanceof HTMLInputElement) {
    lowMemoryMode = target.checked;
    if (lowMemoryMode) {
      qualityPreset = 'low';
      batterySaving = true;
    } else {
      qualityPreset = 'auto';
      batterySaving = false;
    }
    applyRuntimeSettings();
    renderPanel();
  }
}

function DRAFT_FIELDS_HAS(name: string): boolean {
  return NUMERIC_DRAFT_FIELDS.has(name) || BOOLEAN_DRAFT_FIELDS.has(name) || STRING_DRAFT_FIELDS.has(name);
}

panel.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (activeTab === 'collections') {
    if (form.dataset.produce) {
      const id = Number(form.dataset.produce);
      const quantity = Number(getElementWithin<HTMLInputElement>('input[name="quantity"]', form).value);
      void dispatch({ type: 'produce', id, quantity });
    } else if (form.dataset.price) {
      const id = Number(form.dataset.price);
      const price = Number(getElementWithin<HTMLInputElement>('input[name="price"]', form).value);
      void dispatch({ type: 'price', id, price });
    }
  }
});

panel.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const trigger = event.target.closest<HTMLElement>('button, [data-go-designer], [data-go-collections]');
  if (!trigger) return;

  if (trigger.dataset.goDesigner !== undefined) {
    setActiveTab('designer');
    return;
  }
  if (trigger.dataset.goCollections !== undefined) {
    setActiveTab('collections');
    return;
  }

  if (activeTab === 'designer') {
    if (trigger.dataset.sheet) {
      const sheet = trigger.dataset.sheet as DesignerSheet;
      if (['garments', 'fabric', 'color', 'fit', 'model', 'pricing'].includes(sheet)) {
        designerSheet = sheet;
        renderDesignerPanel();
        panel.scrollTop = 0;
      }
      return;
    }
    const action = trigger.dataset.action;
    if (action === 'undo') {
      if (!undoStack.length) return;
      redoStack.push(structuredClone(draft));
      draft = undoStack.pop()!;
      editSnapshot = null;
      rerenderDesignerPreservingScroll();
      schedulePreview();
      return;
    }
    if (action === 'redo') {
      if (!redoStack.length) return;
      undoStack.push(structuredClone(draft));
      draft = redoStack.pop()!;
      editSnapshot = null;
      rerenderDesignerPreservingScroll();
      schedulePreview();
      return;
    }
    if (action === 'save') { void saveDesignFromDraft(); return; }
    if (action === 'duplicate') { void duplicateDraftDesign(); return; }
    if (action === 'launch') { void launchCollectionFromDraft(); return; }

    if (trigger.dataset.garment) {
      const id = trigger.dataset.garment;
      if (isGarmentId(id)) {
        const definition = GARMENTS[id];
        applyDraftChange(normalizeDesign({
          ...draft,
          garment: id,
          neckline: definition.defaultNeckline,
          sleeve: definition.defaultSleeve,
          collar: definition.defaultCollar,
          garmentLength: definition.defaultLength,
        }));
        rerenderDesignerPreservingScroll();
        schedulePreview();
      }
      return;
    }
    if (trigger.dataset.fabric) {
      const id = trigger.dataset.fabric;
      if (isFabricId(id)) {
        applyDraftChange({ ...draft, fabric: id });
        rerenderDesignerPreservingScroll();
        schedulePreview();
      }
      return;
    }
    if (trigger.dataset.pattern) {
      const id = trigger.dataset.pattern;
      if (isPatternId(id)) {
        applyDraftChange({ ...draft, pattern: id });
        rerenderDesignerPreservingScroll();
        schedulePreview();
      }
      return;
    }
    if (trigger.dataset.color) {
      const color = trigger.dataset.color;
      if (/^#[0-9a-f]{6}$/i.test(color)) {
        applyDraftChange({ ...draft, color });
        const input = panel.querySelector<HTMLInputElement>('input[name="color"]');
        if (input) input.value = draft.color;
        const text = document.getElementById('color-text');
        if (text) text.textContent = draft.color;
        refreshPatternPreviews();
        schedulePreview();
      }
      return;
    }
    if (trigger.dataset.skin) {
      const tone = Number(trigger.dataset.skin);
      if (Number.isInteger(tone) && tone >= 0 && tone < SKIN_TONES.length) {
        appearance = normalizeAppearance({ ...appearance, skinTone: tone });
        panel.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((button) => {
          const selected = Number(button.dataset.skin) === tone;
          button.classList.toggle('selected', selected);
          button.setAttribute('aria-pressed', String(selected));
        });
        schedulePreview();
      }
      return;
    }
    if (trigger.dataset.gender) {
      const gender = trigger.dataset.gender as Gender;
      if (gender === 'female' || gender === 'male') {
        const previousDefault = defaultAppearance(appearance.gender);
        const nextDefault = defaultAppearance(gender);
        appearance = normalizeAppearance({
          ...appearance,
          gender,
          hairStyle: appearance.hairStyle === previousDefault.hairStyle ? nextDefault.hairStyle : appearance.hairStyle,
          footwear: appearance.footwear === previousDefault.footwear ? nextDefault.footwear : appearance.footwear,
        });
        rerenderDesignerPreservingScroll();
        schedulePreview();
      }
      return;
    }
    return;
  }

  if (activeTab === 'collections') {
    if (trigger.dataset.editProduct) {
      const id = Number(trigger.dataset.editProduct);
      const product = state.products.find((entry) => entry.id === id);
      if (!product) return;
      draft = normalizeDesign(product.design);
      draftQuality = product.quality;
      collectionName = product.name;
      editingProductId = product.id;
      undoStack = [];
      redoStack = [];
      editSnapshot = null;
      setActiveTab('designer');
      setNotice(`Editing ${product.name}. Changes update the saved collection when you press Update saved design.`, 'info');
      return;
    }
    if (trigger.dataset.duplicateProduct) {
      const id = Number(trigger.dataset.duplicateProduct);
      void dispatch({ type: 'duplicate', id });
      return;
    }
    return;
  }

  if (activeTab === 'business') {
    if (isBusinessAction(trigger.dataset.business)) {
      if (trigger.dataset.business === 'runway') void stagePaidRunway();
      else void dispatch({ type: trigger.dataset.business });
      return;
    }
    return;
  }

  if (activeTab === 'runway') {
    const runwayAction = trigger.dataset.runway;
    if (runwayAction === 'stage') { void stagePaidRunway(); return; }
    if (runwayAction === 'preview') { playRunwayPreview(); return; }
    if (trigger.dataset.runwayCamera) {
      const mode = trigger.dataset.runwayCamera;
      if (mode === 'auto' || mode === 'manual') {
        runwayCameraSetting = mode;
        if (sceneApi && stageMode === 'runway') sceneApi.setRunwayCameraMode(mode);
        renderPanel();
        updateStageChrome();
      }
      return;
    }
    return;
  }
});

// ---------------------------------------------------------------------------
// Top-level controls and lifecycle
// ---------------------------------------------------------------------------

getElement<HTMLElement>('#nav').addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>('[data-tab]');
  const tab = button?.dataset.tab;
  if (isPanelTab(tab)) {
    setNotice('', 'info');
    setActiveTab(tab);
  }
});

stageSwitch.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>('[data-stage]');
  const mode = button?.dataset.stage;
  if (mode === 'atelier' || mode === 'boutique' || mode === 'runway') setStageMode(mode);
});

stageToolbar.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const trigger = event.target.closest<HTMLButtonElement>('button');
  if (!trigger) return;
  if (trigger.dataset.stageView) {
    const view = trigger.dataset.stageView;
    if (view === 'front' || view === 'side' || view === 'rear' || view === 'orbit' || view === 'portrait' || view === 'detail') {
      cameraView = view;
      sceneApi?.setCameraView(view);
      renderStageToolbar();
    }
    return;
  }
  if (trigger.dataset.stagePhoto !== undefined) {
    photoMode = !photoMode;
    const checkbox = panel.querySelector<HTMLInputElement>('input[name="photoMode"]');
    if (checkbox) checkbox.checked = photoMode;
    if (sceneApi && stageMode === 'atelier') sceneApi.setAtelier(atelierOptions());
    renderStageToolbar();
    return;
  }
  if (trigger.dataset.stageReset !== undefined) {
    sceneApi?.resetCamera();
    return;
  }
  if (trigger.dataset.stageReplay !== undefined) {
    playRunwayPreview();
    return;
  }
  if (trigger.dataset.runwayCamera) {
    const mode = trigger.dataset.runwayCamera;
    if (mode === 'auto' || mode === 'manual') {
      runwayCameraSetting = mode;
      if (sceneApi && stageMode === 'runway') sceneApi.setRunwayCameraMode(mode);
      renderStageToolbar();
      if (activeTab === 'runway') renderPanel();
      updateStageChrome();
    }
  }
});

sceneHost.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  if (event.target.closest('[data-retry-scene]')) {
    setNotice('', 'info');
    void initializeScene();
  }
});

getElement<HTMLButtonElement>('#next').addEventListener('click', () => {
  void dispatch({ type: 'day' });
});

getElement<HTMLButtonElement>('#reset').addEventListener('click', () => {
  if (!confirm('Start again? This replaces your saved game.')) return;
  state = newGame();
  editingProductId = null;
  undoStack = [];
  redoStack = [];
  editSnapshot = null;
  collectionName = 'Aurora Look';
  draft = defaultDesign('dress');
  draftQuality = 2;
  activeTab = 'designer';
  stageMode = 'atelier';
  configuredRunwaySig = '';
  setNotice('Started a new atelier.', 'info');
  save();
  render();
  syncScene();
});

window.addEventListener('popstate', () => {
  applyRouteFromHistory();
});

window.addEventListener('keydown', (event) => {
  const modifier = event.metaKey || event.ctrlKey;
  if (!modifier || activeTab !== 'designer') return;
  const target = event.target;
  const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
  if (typing) return;
  if (event.key.toLowerCase() === 'z') {
    event.preventDefault();
    const action = event.shiftKey ? 'redo' : 'undo';
    panel.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)?.click();
  }
});

document.addEventListener('visibilitychange', () => {
  const hidden = document.hidden;
  sceneApi?.setPaused(hidden);
  if (hidden) {
    void saveGame(state).catch(() => undefined);
  }
});

window.addEventListener('pageshow', () => {
  sceneApi?.setPaused(false);
});

window.addEventListener('pagehide', () => {
  sceneApi?.setPaused(true);
});

window.addEventListener('beforeunload', () => {
  sceneApi?.dispose();
  sceneApi = null;
  simulation.dispose();
  sceneModule?.disposeThumbnailRenderer();
});

declare global {
  interface Window {
    __prahaHandleBack?: () => boolean;
  }
}

// Native Android hardware back button hook: step back to the atelier before exiting.
window.__prahaHandleBack = (): boolean => {
  if (activeTab !== 'designer') {
    activeTab = 'designer';
    stageMode = 'atelier';
    setNotice('', 'info');
    render();
    syncScene();
    return true;
  }
  if (stageMode !== 'atelier') {
    setStageMode('atelier');
    return true;
  }
  return false;
};

function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    const swUrl = new URL('service-worker.js', document.baseURI);
    navigator.serviceWorker.register(swUrl, { scope: new URL('./', swUrl).pathname }).then(async (registration) => {
      await navigator.serviceWorker.ready;
      const urls = new Set<string>([location.href, document.baseURI]);
      for (const entry of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
        if (entry.name.startsWith(location.origin)) urls.add(entry.name);
      }
      const worker = registration.active ?? navigator.serviceWorker.controller;
      worker?.postMessage({ type: 'CACHE_APP_SHELL', urls: [...urls] });
    }).catch(() => {
      // Offline caching is optional; the app still runs without it.
    });
  }, { once: true });
}

async function initialize(): Promise<void> {
  registerServiceWorker();
  app.setAttribute('aria-busy', 'true');
  try {
    state = await loadGame();
  } catch {
    setNotice('Could not load the saved game. Starting a new atelier.', 'error');
    state = newGame();
  }
  try {
    window.history.replaceState({ tab: activeTab }, '');
  } catch {
    // ignore history failures
  }
  app.removeAttribute('aria-busy');
  render();
  void initializeScene();
}

void initialize();
