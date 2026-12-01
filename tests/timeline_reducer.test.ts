import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AgentTurnTimelineItem } from '../src/types/studio.ts';
import { eventsLogToTimeline, reduceTimelineEvent } from '../src/utils/timelineReducer.ts';

describe('Timeline Reducer & Concurrent Stream Isolation Suite', () => {
  it('keeps interleaved parallel worker streams in separate dedicated boxes without splitting', () => {
    const taskMap = new Map<string, string>();
    let feed = [] as ReturnType<typeof reduceTimelineEvent>;

    // 1. Supervisor starts
    feed = reduceTimelineEvent(
      feed,
      'agent:start',
      {
        executionId: 'exec_sup',
        parentExecutionId: null,
        agentId: 'project_manager',
        agentName: 'Project Manager',
        role: 'supervisor',
      },
      taskMap,
    );
    feed = reduceTimelineEvent(
      feed,
      'agent:reasoning_token',
      { executionId: 'exec_sup', agentId: 'project_manager', token: 'Delegating both tasks.' },
      taskMap,
    );

    // 2. Supervisor delegates two subtasks concurrently
    feed = reduceTimelineEvent(
      feed,
      'agent:ask',
      {
        from: 'project_manager',
        to: 'math_analyst',
        task: 'Calculate 18 * 1250 - 2400',
        parentExecutionId: 'exec_sup',
        childExecutionId: 'exec_math',
      },
      taskMap,
    );
    feed = reduceTimelineEvent(
      feed,
      'agent:ask',
      {
        from: 'project_manager',
        to: 'field_researcher',
        task: 'Check Tokyo weather',
        parentExecutionId: 'exec_sup',
        childExecutionId: 'exec_field',
      },
      taskMap,
    );

    // 3. Both workers start
    feed = reduceTimelineEvent(
      feed,
      'agent:start',
      {
        executionId: 'exec_math',
        parentExecutionId: 'exec_sup',
        agentId: 'math_analyst',
        agentName: 'Math Analyst',
        role: 'worker',
      },
      taskMap,
    );
    feed = reduceTimelineEvent(
      feed,
      'agent:start',
      {
        executionId: 'exec_field',
        parentExecutionId: 'exec_sup',
        agentId: 'field_researcher',
        agentName: 'Field Researcher',
        role: 'worker',
      },
      taskMap,
    );

    // 4. Heavily interleaved reasoning, tool calls, and output tokens
    feed = reduceTimelineEvent(feed, 'agent:reasoning_token', { executionId: 'exec_field', agentId: 'field_researcher', token: 'Checking ' }, taskMap);
    feed = reduceTimelineEvent(feed, 'agent:reasoning_token', { executionId: 'exec_math', agentId: 'math_analyst', token: 'Computing ' }, taskMap);
    feed = reduceTimelineEvent(feed, 'agent:reasoning_token', { executionId: 'exec_field', agentId: 'field_researcher', token: 'Tokyo...' }, taskMap);
    feed = reduceTimelineEvent(feed, 'agent:reasoning_token', { executionId: 'exec_math', agentId: 'math_analyst', token: 'cost...' }, taskMap);

    feed = reduceTimelineEvent(feed, 'agent:tool_call', { executionId: 'exec_math', agentId: 'math_analyst', tool: 'calculate_math', args: { expression: '(18*1250)-2400' } }, taskMap);
    feed = reduceTimelineEvent(feed, 'agent:tool_call', { executionId: 'exec_field', agentId: 'field_researcher', tool: 'get_weather', args: { city: 'Tokyo' } }, taskMap);

    feed = reduceTimelineEvent(feed, 'agent:token', { executionId: 'exec_field', agentId: 'field_researcher', token: '21C ' }, taskMap);
    feed = reduceTimelineEvent(feed, 'agent:token', { executionId: 'exec_math', agentId: 'math_analyst', token: '$20,100' }, taskMap);
    feed = reduceTimelineEvent(feed, 'agent:token', { executionId: 'exec_field', agentId: 'field_researcher', token: 'Clear' }, taskMap);

    feed = reduceTimelineEvent(feed, 'agent:complete', { executionId: 'exec_math', agentId: 'math_analyst', durationMs: 112 }, taskMap);
    feed = reduceTimelineEvent(feed, 'agent:complete', { executionId: 'exec_field', agentId: 'field_researcher', durationMs: 145 }, taskMap);

    // 5. Supervisor resumes synthesis after workers complete
    feed = reduceTimelineEvent(feed, 'agent:token', { executionId: 'exec_sup', agentId: 'project_manager', token: 'Executive Summary Ready.' }, taskMap);
    feed = reduceTimelineEvent(feed, 'agent:complete', { executionId: 'exec_sup', agentId: 'project_manager', durationMs: 320 }, taskMap);

    const agentBoxes = feed.filter((i): i is AgentTurnTimelineItem => i.type === 'agent_turn');
    assert.equal(agentBoxes.length, 4); // Sup Turn 1, Math Analyst, Field Researcher, Sup Synthesis

    const mathBox = agentBoxes[1];
    assert.equal(mathBox.agentId, 'math_analyst');
    assert.equal(mathBox.parentExecutionId, 'exec_sup');
    assert.equal(mathBox.assignedTask, 'Calculate 18 * 1250 - 2400');
    assert.equal(mathBox.reasoning, 'Computing cost...');
    assert.equal(mathBox.content, '$20,100');
    assert.equal(mathBox.toolCalls.length, 1);
    assert.equal(mathBox.status, 'completed');
    assert.equal(mathBox.durationMs, 112);

    const fieldBox = agentBoxes[2];
    assert.equal(fieldBox.agentId, 'field_researcher');
    assert.equal(fieldBox.parentExecutionId, 'exec_sup');
    assert.equal(fieldBox.assignedTask, 'Check Tokyo weather');
    assert.equal(fieldBox.reasoning, 'Checking Tokyo...');
    assert.equal(fieldBox.content, '21C Clear');
    assert.equal(fieldBox.toolCalls.length, 1);
    assert.equal(fieldBox.status, 'completed');

    const supSynthBox = agentBoxes[3];
    assert.equal(supSynthBox.agentId, 'project_manager');
    assert.equal(supSynthBox.isContinuation, true);
    assert.equal(supSynthBox.content, 'Executive Summary Ready.');
  });

  it('replays persisted events_log cleanly including legacy and warning/handoff items', () => {
    const timeline = eventsLogToTimeline([
      { event: 'agent:start', timestamp: 1, data: { executionId: 'e1', agentId: 'a1', agentName: 'A1' } },
      { event: 'agent:token', timestamp: 2, data: { executionId: 'e1', agentId: 'a1', token: 'Done A1' } },
      { event: 'agent:handoff', timestamp: 3, data: { from: 'a1', to: 'a2', instructions: 'Next' } },
      { event: 'agent:warning', timestamp: 4, data: { agentId: 'a2', reason: 'Careful' } },
      { event: 'team:complete', timestamp: 5, data: { finalOutput: 'All good', totalTurns: 2 } },
    ]);

    assert.equal(timeline.length, 4);
    assert.equal(timeline[0].type, 'agent_turn');
    assert.equal(timeline[1].type, 'handoff');
    assert.equal(timeline[2].type, 'warning');
    assert.equal(timeline[3].type, 'final');
  });
});
