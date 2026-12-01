import type { EDimension } from '../dimensions/dimensions';
import { DEFAULT_HERO_ORIGIN } from '../dimensions/hero-origin';
import { normalizeHealthValue, roundToSingleDecimal } from '../utils/combat/health-format';

export const MAX_HERO_HEALTH = 10;
export const HERO_BASE_HEALTH = 3;

export interface HeroHealthState {
  current: number;
  bonus: number;
  debt: number;
}

export class HeroModel {
  id = '';
  name = '';
  currentHealth = 0;
  maxHealth: number;
  maxHealthBonus = 0;
  private bonusHealthDebt = 0;
  kills = 0;
  heroSteps: number;
  origin: EDimension = DEFAULT_HERO_ORIGIN;

  constructor() {
    this.maxHealth = 100;
    this.heroSteps = 0;
  }

  public restoreHealth(state: HeroHealthState): HeroModel {
    this.currentHealth = state.current;
    this.maxHealthBonus = state.bonus;
    this.bonusHealthDebt = state.debt;
    return this;
  }

  public healthState(): HeroHealthState {
    return {
      current: this.currentHealth,
      bonus: this.maxHealthBonus,
      debt: this.bonusHealthDebt,
    };
  }

  public getName(): string {
    return this.name;
  }

  public setName(name: string): HeroModel {
    this.name = name;
    return this;
  }

  public setMaxHealth(amount: number): HeroModel {
    this.maxHealth = normalizeHealthValue(amount, 0.1);
    return this;
  }

  public getEffectiveMaxHealth(): number {
    return Math.min(
      MAX_HERO_HEALTH,
      normalizeHealthValue(this.maxHealth + this.maxHealthBonus, 0.1),
    );
  }

  /**
   * A full hero who gains maximum health stays full; a hurt hero keeps the health he has. Losing the
   * bonus remembers how many hearts were missing, so unequipping and re-equipping cannot heal.
   */
  public setMaxHealthBonus(bonus: number): HeroModel {
    const before = this.getEffectiveMaxHealth();
    const wasFull = this.currentHealth >= before;
    const missing = roundToSingleDecimal(Math.max(0, before - this.currentHealth));

    this.maxHealthBonus = Math.max(0, bonus);
    const after = this.getEffectiveMaxHealth();

    if (after > before) {
      if (wasFull) {
        const regained = roundToSingleDecimal(after - this.bonusHealthDebt);
        this.currentHealth = Math.max(this.currentHealth, regained);
      }
      this.bonusHealthDebt = 0;
    } else if (after < before) {
      this.bonusHealthDebt = Math.min(missing, roundToSingleDecimal(before - after));
    }
    this.adjustHealthOnStatChange();
    return this;
  }

  public setHealth(health: number): HeroModel {
    const next = normalizeHealthValue(health);
    if (next !== this.currentHealth) this.bonusHealthDebt = 0;
    this.currentHealth = next;
    return this;
  }

  public setKills(kills: number): HeroModel {
    this.kills = kills;
    return this;
  }

  public setSteps(steps: number): HeroModel {
    this.heroSteps = steps;
    return this;
  }

  public getHealth(): number {
    return this.currentHealth;
  }

  public takeDamage(damage: number): void {
    this.currentHealth = normalizeHealthValue(this.currentHealth - damage);
  }

  public adjustHealthOnStatChange(): void {
    const cap = this.getEffectiveMaxHealth();
    if (this.currentHealth > cap) {
      this.currentHealth = cap;
    }
    this.currentHealth = roundToSingleDecimal(this.currentHealth);
  }
}
