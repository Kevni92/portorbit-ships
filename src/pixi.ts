/**
 * PixiJS 8 layer: ship views with level of detail, renderer, camera, effects and
 * starfield. Depends on `pixi.js` (peer dependency) and on the core entry.
 */
export { Camera } from './pixi/Camera';
export { GeometryCache, shapeColor, type DetailLevel, type GeometryPart } from './pixi/GeometryCache';
export { ShipView, type ShipLod, type ShipViewOptions, type ShipViewSource } from './pixi/ShipView';
export { ShipRenderer, type LodThresholds, type RenderStats, type ShipRendererOptions, type StaticShip } from './pixi/ShipRenderer';
export { EffectsSystem, EFFECT_COLORS, type EffectStats, type EffectsOptions, type HitResolver, type HitResult } from './pixi/EffectsSystem';
export { Starfield } from './pixi/Starfield';
export { effectTexture, destroyEffectTextures, type EffectTextureId } from './pixi/textures';
