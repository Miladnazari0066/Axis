import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_TACTILE_PREFERENCES,
  TACTILE_VIBRATION_MS,
  classifyButtonTactileStyle,
  parseTactilePreferences,
  shouldTriggerTactile,
  triggerHaptic,
  triggerTactileFeedback,
} from './tactileFeedback';

test('parseTactilePreferences falls back safely on missing, malformed, or partial input', () => {
  assert.deepEqual(parseTactilePreferences(null), DEFAULT_TACTILE_PREFERENCES);
  assert.deepEqual(parseTactilePreferences('{bad-json'), DEFAULT_TACTILE_PREFERENCES);
  assert.deepEqual(parseTactilePreferences('null'), DEFAULT_TACTILE_PREFERENCES);
  assert.deepEqual(parseTactilePreferences(JSON.stringify({ hapticEnabled: false })), {
    hapticEnabled: false,
    soundEnabled: true,
  });
  assert.deepEqual(
    parseTactilePreferences(JSON.stringify({ hapticEnabled: false, soundEnabled: false })),
    {
      hapticEnabled: false,
      soundEnabled: false,
    }
  );
  assert.deepEqual(
    parseTactilePreferences(JSON.stringify({ hapticEnabled: 'yes', soundEnabled: 0 })),
    DEFAULT_TACTILE_PREFERENCES
  );
});

test('shouldTriggerTactile enforces debounce gap between rapid events', () => {
  assert.equal(shouldTriggerTactile(1000, 0), true);
  assert.equal(shouldTriggerTactile(1020, 1000), false);
  assert.equal(shouldTriggerTactile(1044, 1000), false);
  assert.equal(shouldTriggerTactile(1045, 1000), true);
  assert.equal(shouldTriggerTactile(1030, 1000, 25), true);
});

test('classifyButtonTactileStyle distinguishes primary CTA, navigation/toggle, and standard buttons', () => {
  assert.equal(
    classifyButtonTactileStyle({ className: 'px-4 py-2 clay-btn-violet', tagName: 'BUTTON' }),
    'medium'
  );
  assert.equal(
    classifyButtonTactileStyle({ className: 'clay-btn-emerald', tagName: 'BUTTON' }),
    'medium'
  );
  assert.equal(
    classifyButtonTactileStyle({ className: 'clay-row', type: 'submit', tagName: 'BUTTON' }),
    'medium'
  );
  assert.equal(
    classifyButtonTactileStyle({ className: 'clay-row', inNav: true, tagName: 'BUTTON' }),
    'selection'
  );
  assert.equal(
    classifyButtonTactileStyle({ className: 'clay-inset', ariaPressed: 'true', tagName: 'BUTTON' }),
    'selection'
  );
  assert.equal(
    classifyButtonTactileStyle({ className: 'clay-inset', role: 'tab', tagName: 'BUTTON' }),
    'selection'
  );
  assert.equal(
    classifyButtonTactileStyle({ className: 'clay-row', tagName: 'BUTTON' }),
    'light'
  );
  assert.equal(
    classifyButtonTactileStyle({
      className: 'clay-btn-violet',
      dataTactile: 'light',
      tagName: 'BUTTON',
    }),
    'light'
  );
});

test('triggerHaptic prefers Telegram HapticFeedback and falls back to navigator.vibrate', () => {
  const telegramCalls: string[] = [];
  const vibrateCalls: number[] = [];

  const telegramResult = triggerHaptic('medium', true, {
    telegramHaptic: (style) => {
      telegramCalls.push(style);
      return true;
    },
    vibrate: (ms) => {
      vibrateCalls.push(ms);
    },
  });
  assert.equal(telegramResult, 'telegram');
  assert.deepEqual(telegramCalls, ['medium']);
  assert.deepEqual(vibrateCalls, []);

  const fallbackResult = triggerHaptic('selection', true, {
    telegramHaptic: () => false,
    vibrate: (ms) => {
      vibrateCalls.push(ms);
    },
  });
  assert.equal(fallbackResult, 'vibrate');
  assert.deepEqual(vibrateCalls, [TACTILE_VIBRATION_MS.selection]);

  const lightFallback = triggerHaptic('light', true, {
    telegramHaptic: () => false,
    vibrate: (ms) => {
      vibrateCalls.push(ms);
    },
  });
  assert.equal(lightFallback, 'vibrate');
  assert.deepEqual(vibrateCalls, [TACTILE_VIBRATION_MS.selection, TACTILE_VIBRATION_MS.light]);

  const disabledResult = triggerHaptic('medium', false, {
    telegramHaptic: () => true,
    vibrate: (ms) => {
      vibrateCalls.push(ms);
    },
  });
  assert.equal(disabledResult, 'none');

  const errorResult = triggerHaptic('light', true, {
    telegramHaptic: () => false,
    vibrate: () => {
      throw new Error('blocked');
    },
  });
  assert.equal(errorResult, 'none');
});

test('triggerTactileFeedback respects hapticEnabled and soundEnabled independently', () => {
  let vibrateCount = 0;
  let soundCount = 0;

  const adapters = {
    telegramHaptic: () => false,
    vibrate: () => {
      vibrateCount += 1;
    },
    playSound: (_style: 'light' | 'medium' | 'selection', enabled: boolean) => {
      if (!enabled) return false;
      soundCount += 1;
      return true;
    },
  };

  assert.deepEqual(
    triggerTactileFeedback('light', { hapticEnabled: true, soundEnabled: true }, adapters),
    { haptic: 'vibrate', sound: true }
  );
  assert.deepEqual(
    triggerTactileFeedback('light', { hapticEnabled: false, soundEnabled: true }, adapters),
    { haptic: 'none', sound: true }
  );
  assert.deepEqual(
    triggerTactileFeedback('light', { hapticEnabled: true, soundEnabled: false }, adapters),
    { haptic: 'vibrate', sound: false }
  );
  assert.deepEqual(
    triggerTactileFeedback('light', { hapticEnabled: false, soundEnabled: false }, adapters),
    { haptic: 'none', sound: false }
  );

  assert.equal(vibrateCount, 2);
  assert.equal(soundCount, 2);
});
