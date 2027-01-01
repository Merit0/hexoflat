import { expect, it } from 'vitest';
import { FLIP_DURATION_MS, flipPose } from './token-flip';

const FRAMES = Array.from({ length: 101 }, (_, index) => flipPose(index / 100));

it('REQ-RT-066 the flip takes from 800 to 900 ms', () => {
  expect(FLIP_DURATION_MS).toBeGreaterThanOrEqual(800);
  expect(FLIP_DURATION_MS).toBeLessThanOrEqual(900);
});

it('REQ-RT-066 the token lies flat on its front at the start and on its back at the end', () => {
  expect(FRAMES[0]).toEqual({ height: 0, turn: 0, bodyAlpha: 0, isBackShown: false });
  expect(FRAMES[100]).toEqual({ height: 0, turn: 1, bodyAlpha: 0, isBackShown: true });
});

it('REQ-RT-066 the token turns one way and shows its back only after the edge', () => {
  for (const [index, pose] of FRAMES.entries()) {
    expect(pose.turn).toBeGreaterThanOrEqual(FRAMES[Math.max(0, index - 1)].turn);
    expect(pose.isBackShown).toBe(pose.turn >= 0.5);
    if (pose.turn > 0 && pose.turn < 1) expect(pose.bodyAlpha).toBe(1);
  }
});

it('REQ-RT-066 the token is above the board while it stands on its edge', () => {
  const upright = FRAMES.filter(({ turn }) => turn > 0.1 && turn < 0.9);
  expect(upright.length).toBeGreaterThan(20);
  for (const { height } of upright) expect(height).toBeGreaterThan(0.5);
});

it('REQ-RT-066 the body of the token never appears or vanishes in one frame', () => {
  for (const [index, { bodyAlpha }] of FRAMES.slice(1).entries())
    expect(Math.abs(bodyAlpha - FRAMES[index].bodyAlpha)).toBeLessThan(0.1);
});

it('REQ-RT-066 the token touches the board, bounces once a little and lies still', () => {
  const touch = FRAMES.findIndex(({ height }, index) => index > 50 && height < 0.001);
  const bounce = FRAMES.slice(touch).map(({ height }) => height);
  const peak = Math.max(...bounce);

  expect(touch).toBeLessThan(100);
  expect(peak).toBeGreaterThan(0.05);
  expect(peak).toBeLessThan(0.25);
  expect(FRAMES.slice(touch).every(({ turn }) => turn === 1)).toBe(true);
});
