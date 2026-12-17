import { describe, expect, it } from 'vitest';
import { elapsedSeconds, formatDuration, stepLabel, stepNeedsRecord } from './steps';

describe('timed steps (ADR 0009)', () => {
  it('formats a duration the way a timer reads', () => {
    expect(formatDuration(0)).toBe('0 s');
    expect(formatDuration(45)).toBe('45 s');
    expect(formatDuration(120)).toBe('2 min');
    expect(formatDuration(125.4)).toBe('2 min 5 s');
    expect(formatDuration(3725)).toBe('1 h 2 min 5 s');
    expect(formatDuration(-1)).toBe('');
  });

  it('measures the time between start and finish, never backwards', () => {
    expect(elapsedSeconds('2026-12-17T10:00:00Z', '2026-12-17T10:01:30Z')).toBe(90);
    expect(elapsedSeconds('2026-12-17T10:01:30Z', '2026-12-17T10:00:00Z')).toBeNull();
    expect(elapsedSeconds(null, '2026-12-17T10:00:00Z')).toBeNull();
  });

  it('labels a step with its number and title', () => {
    expect(stepLabel({ step_number: 7, title: 'Hand squeeze call' })).toBe('7. Hand squeeze call');
    expect(stepLabel({ step_number: 3, title: '' })).toBe('3.');
  });

  it('asks for a record only for timed or recording steps', () => {
    expect(stepNeedsRecord({ timed: true, variable_keys: [] })).toBe(true);
    expect(stepNeedsRecord({ timed: false, variable_keys: ['squeeze_done'] })).toBe(true);
    expect(stepNeedsRecord({ timed: false, variable_keys: [] })).toBe(false);
    expect(stepNeedsRecord({ timed: false, variable_keys: [], photo_required: true })).toBe(true);
    expect(stepNeedsRecord({ timed: false, variable_keys: [], video_required: true })).toBe(true);
  });
});
