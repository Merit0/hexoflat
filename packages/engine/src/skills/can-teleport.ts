import { getPortalAbility, type SkillRanks } from './skill-rules';

interface TeleportSource {
  readonly skills: SkillRanks;
  readonly devTeleport?: boolean;
}

export function canTeleport({ skills, devTeleport }: TeleportSource): boolean {
  return devTeleport === true || getPortalAbility(skills).unlocked;
}
