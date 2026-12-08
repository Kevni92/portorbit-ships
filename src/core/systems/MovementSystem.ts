import { clamp, rotate, wrapAngle } from '../math/vec2';
import { isOperational, type ShipContext } from './context';

/** Linear command in thruster units (ship local), shared with the thruster visualisation. */
interface Command {
  ax: number;
  ay: number;
  torque: number;
}

/**
 * Newtonian flight model. Main engines push forward, maneuvering thrusters provide
 * rotation, strafing, reverse thrust and (with flight assist) drift compensation.
 * Only powered modules contribute; engines additionally need fuel.
 */
export class MovementSystem {
  private fuelWarned = false;

  update(ctx: ShipContext, dt: number): void {
    const st = ctx.state;
    const stats = ctx.stats;
    const c = st.controls;
    if (st.destroyed) {
      st.propulsion.main = 0;
      st.propulsion.thrusters = {};
      this.integrate(ctx, dt);
      return;
    }

    let thrust = 0;
    let maneuver = 0;
    let fuelUse = 0;
    for (const m of ctx.modules.values()) {
      if (!isOperational(ctx, m)) continue;
      if (m.def.type === 'engine') {
        thrust += (m.def.stats.thrust ?? 0) * m.data.condition;
        fuelUse += m.def.stats.fuelUse ?? 0;
      } else if (m.def.type === 'thruster') {
        maneuver += (m.def.stats.maneuverThrust ?? 0) * m.data.condition;
      }
    }
    if (st.fuel <= 0) thrust = 0;
    const mass = stats.mass;
    const aMain = thrust / mass;
    const aMan = (maneuver * 0.5) / mass;
    const alphaMax = (6 * maneuver) / (mass * Math.max(1, ctx.definition.dimensions.length));
    const turnRate = Math.min(3.5, Math.sqrt(alphaMax) * 1.2);

    const vLocal = rotate(st.velocity, -st.angle);
    let ax: number;
    let ay: number;
    if (c.brake) {
      ax = -vLocal.x * 2;
      ay = -vLocal.y * 2;
    } else {
      ax = c.throttle >= 0 ? c.throttle * (aMain + aMan) : c.throttle * aMan;
      ay = c.strafe * aMan;
      if (c.flightAssist) {
        if (Math.abs(c.strafe) < 0.01) ay = -vLocal.y * 1.5;
        if (Math.abs(c.throttle) < 0.01) ax = -vLocal.x * 0.6;
      }
    }
    ax = clamp(ax, -aMan, aMain + aMan);
    ay = clamp(ay, -aMan, aMan);
    const main = aMain > 0 ? clamp(ax / aMain, 0, 1) : 0;
    const rest = ax - main * aMain;

    const assist = c.flightAssist || c.brake;
    let wTarget: number;
    if (c.targetHeading !== null) wTarget = clamp(wrapAngle(c.targetHeading - st.angle) * 3, -turnRate, turnRate);
    else if (Math.abs(c.turn) > 0.01) wTarget = c.turn * turnRate;
    else wTarget = assist ? 0 : st.angularVelocity;
    const alpha = clamp((wTarget - st.angularVelocity) / dt, -alphaMax, alphaMax);
    st.angularVelocity += alpha * dt;

    const accel = rotate({ x: ax, y: ay }, st.angle);
    st.velocity.x += accel.x * dt;
    st.velocity.y += accel.y * dt;
    const speed = Math.hypot(st.velocity.x, st.velocity.y);
    const limit = stats.maxSpeed > 0 ? stats.maxSpeed : 40;
    if (speed > limit) {
      const k = Math.max(limit / speed, 1 - dt * 2);
      st.velocity.x *= k;
      st.velocity.y *= k;
    }
    this.integrate(ctx, dt);

    st.propulsion.main = main;
    this.updateThrusters(ctx, {
      ax: aMan > 0 ? rest / aMan : 0,
      ay: aMan > 0 ? ay / aMan : 0,
      torque: alphaMax > 0 ? alpha / alphaMax : 0,
    });

    if (main > 0 && fuelUse > 0) {
      st.fuel = Math.max(0, st.fuel - fuelUse * main * dt);
      if (st.fuel <= 0 && !this.fuelWarned) {
        this.fuelWarned = true;
        ctx.emit({ type: 'fuelChanged', shipId: ctx.id, time: st.time, fuel: 0, delta: 0, reason: 'depleted' });
      }
    }
    if (st.fuel > 0) this.fuelWarned = false;
  }

  private integrate(ctx: ShipContext, dt: number): void {
    const st = ctx.state;
    st.angle = wrapAngle(st.angle + st.angularVelocity * dt);
    st.position.x += st.velocity.x * dt;
    st.position.y += st.velocity.y * dt;
  }

  /**
   * Maps the linear and angular command onto the individual thrusters: a thruster
   * fires when its reaction force points along the command or creates torque in the
   * requested direction.
   */
  private updateThrusters(ctx: ShipContext, cmd: Command): void {
    const out: Record<string, number> = {};
    for (const m of ctx.modules.values()) {
      if (m.def.type !== 'thruster' || !isOperational(ctx, m)) continue;
      const s = m.slot;
      const fx = -Math.cos(s.angle);
      const fy = -Math.sin(s.angle);
      const torque = s.x * fy - s.y * fx;
      let a = Math.max(0, fx * cmd.ax + fy * cmd.ay);
      if (Math.abs(cmd.torque) > 0.02 && Math.sign(torque) === Math.sign(cmd.torque)) a += Math.abs(cmd.torque);
      if (a > 0.02) out[s.id] = Math.min(1, a);
    }
    ctx.state.propulsion.thrusters = out;
  }
}
