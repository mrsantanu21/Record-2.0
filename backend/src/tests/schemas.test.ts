import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CreateIncidentRequestSchema,
  DEFAULT_SOUND_PREFERENCES,
  IncidentStatusSchema,
  SoundPreferencesSchema,
  UrgencyLevelSchema,
} from '../../../shared/schemas.js';

test('IncidentStatusSchema accepts only the five lifecycle statuses', () => {
  for (const status of ['Submitted', 'Under Review', 'In Progress', 'Resolved', 'Closed']) {
    assert.equal(IncidentStatusSchema.safeParse(status).success, true);
  }
  assert.equal(IncidentStatusSchema.safeParse('Archived').success, false);
});

test('UrgencyLevelSchema accepts Low, Medium, High, Critical', () => {
  for (const urgency of ['Low', 'Medium', 'High', 'Critical']) {
    assert.equal(UrgencyLevelSchema.safeParse(urgency).success, true);
  }
  assert.equal(UrgencyLevelSchema.safeParse('Extreme').success, false);
});

test('CreateIncidentRequestSchema validates minimal payload and applies defaults', () => {
  const parsed = CreateIncidentRequestSchema.parse({
    title: 'Blocked sidewalk near Station 4',
    category: 'Street and Utility Hazards',
    originalDescription: 'Fallen branch blocking the north sidewalk.',
    aiSummary: 'Reporter notes a fallen branch blocking the north sidewalk near Station 4.',
  });

  assert.equal(parsed.urgency, 'Medium');
  assert.equal(parsed.aiSource, 'manual');
  assert.deepEqual(parsed.attachmentIds, []);
  assert.deepEqual(parsed.answers, {});
});

test('CreateIncidentRequestSchema rejects too-short title or description', () => {
  const result = CreateIncidentRequestSchema.safeParse({
    title: 'Hi',
    category: 'Safety',
    originalDescription: 'No',
    aiSummary: 'Ok',
  });
  assert.equal(result.success, false);
});

test('SoundPreferencesSchema validates default preferences and rejects out-of-range volume', () => {
  assert.equal(SoundPreferencesSchema.safeParse(DEFAULT_SOUND_PREFERENCES).success, true);
  assert.equal(
    SoundPreferencesSchema.safeParse({ ...DEFAULT_SOUND_PREFERENCES, volume: 120 }).success,
    false,
  );
});
