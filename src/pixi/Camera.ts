import type { Container as PixiContainer } from 'pixi.js';

/** Simple 2D camera: world position at the screen center, uniform zoom (pixels per meter). */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  width = 800;
  height = 600;

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  /** Applies the camera transform to a world container. */
  apply(world: PixiContainer): void {
    world.scale.set(this.zoom);
    world.position.set(this.width / 2 - this.x * this.zoom, this.height / 2 - this.y * this.zoom);
  }

  /** Visible world rectangle, optionally enlarged by `margin` meters. */
  viewRect(margin = 0): { minX: number; minY: number; maxX: number; maxY: number } {
    const hw = this.width / 2 / this.zoom + margin;
    const hh = this.height / 2 / this.zoom + margin;
    return { minX: this.x - hw, minY: this.y - hh, maxX: this.x + hw, maxY: this.y + hh };
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: this.x + (sx - this.width / 2) / this.zoom, y: this.y + (sy - this.height / 2) / this.zoom };
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return { x: (wx - this.x) * this.zoom + this.width / 2, y: (wy - this.y) * this.zoom + this.height / 2 };
  }

  /** Zooms so that a box of the given world size fits into the view. */
  fit(width: number, height: number, padding = 0.85): void {
    this.zoom = Math.min((this.width * padding) / Math.max(1e-3, width), (this.height * padding) / Math.max(1e-3, height));
  }
}
