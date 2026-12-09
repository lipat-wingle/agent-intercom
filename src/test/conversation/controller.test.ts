import * as assert from 'assert';
import {
  ConversationChange,
  ConversationController,
  ConversationState,
} from '../../conversation/controller';

const NOT_READY: ConversationState = { kind: 'notReady' };
const VOICE_OFF: ConversationState = { kind: 'ready', voice: 'off' };
const VOICE_ON: ConversationState = { kind: 'ready', voice: 'on' };

function record(controller: ConversationController): ConversationChange[] {
  const changes: ConversationChange[] = [];
  controller.onDidChange((change) => changes.push(change));
  return changes;
}

function voiceOnController(): ConversationController {
  const controller = new ConversationController();
  assert.ok(controller.channelAttached());
  assert.ok(controller.turnVoiceOn());
  return controller;
}

suite('Conversation controller', () => {
  test('starts not ready and refuses to turn voice on', () => {
    const controller = new ConversationController();
    const changes = record(controller);
    assert.deepStrictEqual(controller.state, NOT_READY);
    assert.strictEqual(controller.turnVoiceOn(), false);
    assert.deepStrictEqual(controller.state, NOT_READY);
    assert.deepStrictEqual(changes, []);
  });

  test('enters the ready state with voice off when a channel attaches', () => {
    const controller = new ConversationController();
    const changes = record(controller);
    assert.strictEqual(controller.channelAttached(), true);
    assert.deepStrictEqual(controller.state, VOICE_OFF);
    assert.ok(controller.isReady);
    assert.ok(!controller.isVoiceOn);
    assert.deepStrictEqual(changes, [
      { previous: NOT_READY, current: VOICE_OFF, reason: { kind: 'channelAttached' } },
    ]);
  });

  test('ignores a channel attaching while ready', () => {
    const controller = voiceOnController();
    const changes = record(controller);
    assert.strictEqual(controller.channelAttached(), false);
    assert.deepStrictEqual(controller.state, VOICE_ON);
    assert.deepStrictEqual(changes, []);
  });

  test('turns voice on and off while ready', () => {
    const controller = new ConversationController();
    controller.channelAttached();
    const changes = record(controller);
    assert.strictEqual(controller.turnVoiceOn(), true);
    assert.ok(controller.isVoiceOn);
    assert.strictEqual(controller.turnVoiceOn(), false);
    assert.strictEqual(controller.turnVoiceOff(), true);
    assert.deepStrictEqual(controller.state, VOICE_OFF);
    assert.strictEqual(controller.turnVoiceOff(), false);
    assert.deepStrictEqual(changes, [
      { previous: VOICE_OFF, current: VOICE_ON, reason: { kind: 'voiceTurnedOn' } },
      { previous: VOICE_ON, current: VOICE_OFF, reason: { kind: 'voiceTurnedOff' } },
    ]);
  });

  test('leaves the ready state with voice off in one change when the connection is lost', () => {
    const controller = voiceOnController();
    const changes = record(controller);
    assert.strictEqual(controller.connectionLost(), true);
    assert.deepStrictEqual(controller.state, NOT_READY);
    assert.ok(!controller.isReady);
    assert.ok(!controller.isVoiceOn);
    assert.deepStrictEqual(changes, [
      { previous: VOICE_ON, current: NOT_READY, reason: { kind: 'connectionLost' } },
    ]);
    assert.strictEqual(controller.turnVoiceOn(), false);
  });

  test('leaves the ready state with voice off in one change on Disconnect', () => {
    const controller = voiceOnController();
    const changes = record(controller);
    assert.strictEqual(controller.disconnect(), true);
    assert.deepStrictEqual(controller.state, NOT_READY);
    assert.deepStrictEqual(changes, [
      { previous: VOICE_ON, current: NOT_READY, reason: { kind: 'disconnected' } },
    ]);
  });

  test('ignores Disconnect and a lost connection while not ready', () => {
    const controller = voiceOnController();
    controller.disconnect();
    const changes = record(controller);
    assert.strictEqual(controller.connectionLost(), false);
    assert.strictEqual(controller.disconnect(), false);
    assert.deepStrictEqual(controller.state, NOT_READY);
    assert.deepStrictEqual(changes, []);
  });

  test('enters the ready state again after the connection was lost', () => {
    const controller = voiceOnController();
    controller.connectionLost();
    assert.strictEqual(controller.channelAttached(), true);
    assert.deepStrictEqual(controller.state, VOICE_OFF);
  });

  const failures = [
    {
      name: 'the TTS engine fails',
      report: (controller: ConversationController, error: Error) => controller.ttsFailed(error),
      reason: (error: Error) => ({ kind: 'ttsFailed', error }),
    },
    {
      name: 'STT fails',
      report: (controller: ConversationController, error: Error) => controller.sttFailed(error),
      reason: (error: Error) => ({ kind: 'sttFailed', error }),
    },
    {
      name: 'the audio webview is closed',
      report: (controller: ConversationController) => controller.audioViewClosed(),
      reason: () => ({ kind: 'audioViewClosed' }),
    },
  ];

  for (const failure of failures) {
    test(`turns voice off and stays ready when ${failure.name}`, () => {
      const controller = voiceOnController();
      const changes = record(controller);
      const error = new Error('failure');
      assert.strictEqual(failure.report(controller, error), true);
      assert.deepStrictEqual(controller.state, VOICE_OFF);
      assert.deepStrictEqual(changes, [
        { previous: VOICE_ON, current: VOICE_OFF, reason: failure.reason(error) },
      ]);
      assert.strictEqual(controller.turnVoiceOn(), true);
    });

    test(`ignores a report that ${failure.name} while voice is off or not ready`, () => {
      const controller = new ConversationController();
      const changes = record(controller);
      assert.strictEqual(failure.report(controller, new Error('not ready')), false);
      assert.deepStrictEqual(controller.state, NOT_READY);
      controller.channelAttached();
      changes.length = 0;
      assert.strictEqual(failure.report(controller, new Error('voice off')), false);
      assert.deepStrictEqual(controller.state, VOICE_OFF);
      assert.deepStrictEqual(changes, []);
    });
  }

  test('reports only the first of two failures', () => {
    const controller = voiceOnController();
    const changes = record(controller);
    const first = new Error('first');
    controller.sttFailed(first);
    controller.ttsFailed(new Error('second'));
    assert.deepStrictEqual(changes, [
      { previous: VOICE_ON, current: VOICE_OFF, reason: { kind: 'sttFailed', error: first } },
    ]);
  });

  test('notifies listeners after the state changes and keeps calling them after one throws', () => {
    const controller = new ConversationController();
    const seen: ConversationState[] = [];
    controller.onDidChange(() => {
      seen.push(controller.state);
      throw new Error('listener failure');
    });
    const changes = record(controller);
    controller.channelAttached();
    assert.deepStrictEqual(seen, [VOICE_OFF]);
    assert.strictEqual(changes.length, 1);
  });

  test('delivers a change made by a listener after every listener saw the earlier one', () => {
    const controller = new ConversationController();
    controller.channelAttached();
    controller.onDidChange((change) => {
      if (change.reason.kind === 'voiceTurnedOn') {
        controller.turnVoiceOff();
      }
    });
    const changes = record(controller);
    controller.turnVoiceOn();
    assert.deepStrictEqual(controller.state, VOICE_OFF);
    assert.deepStrictEqual(changes, [
      { previous: VOICE_OFF, current: VOICE_ON, reason: { kind: 'voiceTurnedOn' } },
      { previous: VOICE_ON, current: VOICE_OFF, reason: { kind: 'voiceTurnedOff' } },
    ]);
  });

  test('stops notifying a disposed listener', () => {
    const controller = new ConversationController();
    const changes: ConversationChange[] = [];
    const subscription = controller.onDidChange((change) => changes.push(change));
    subscription.dispose();
    controller.channelAttached();
    assert.deepStrictEqual(changes, []);
  });

  test('does not deliver changes made before a listener subscribed during notification', () => {
    const controller = new ConversationController();
    controller.channelAttached();
    const changes: ConversationChange[] = [];
    controller.onDidChange((change) => {
      if (change.reason.kind === 'voiceTurnedOn') {
        controller.turnVoiceOff();
        controller.onDidChange((later) => changes.push(later));
      }
    });
    controller.turnVoiceOn();
    assert.deepStrictEqual(controller.state, VOICE_OFF);
    assert.deepStrictEqual(changes, []);
  });

  test('keeps one subscription of a function subscribed twice after disposing the other', () => {
    const controller = new ConversationController();
    const changes: ConversationChange[] = [];
    const listener = (change: ConversationChange) => changes.push(change);
    controller.onDidChange(listener);
    controller.onDidChange(listener).dispose();
    controller.channelAttached();
    assert.deepStrictEqual(changes, [
      { previous: NOT_READY, current: VOICE_OFF, reason: { kind: 'channelAttached' } },
    ]);
  });

  test('does not call a listener disposed by an earlier listener during the same change', () => {
    const controller = new ConversationController();
    const changes: ConversationChange[] = [];
    controller.onDidChange(() => later.dispose());
    const later = controller.onDidChange((change) => changes.push(change));
    controller.channelAttached();
    assert.deepStrictEqual(changes, []);
  });
});
