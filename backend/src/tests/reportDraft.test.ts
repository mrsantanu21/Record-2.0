import test from 'node:test';
import assert from 'node:assert/strict';
import type { AiAnalysisResponse } from '../../../shared/schemas.js';
import {
  applyAnalysisToDraft,
  applyAnswerToDraft,
  type ReportDraftState,
} from '../../../shared/reportDraft.js';

function makeEmptyDraft(overrides?: Partial<ReportDraftState>): ReportDraftState {
  return {
    description: 'Water pipe burst near Building B entrance',
    location: '',
    attachments: [],
    analysis: null,
    answers: {},
    structuredReport: null,
    additionalDetails: '',
    submittedIncident: null,
    ...overrides,
  };
}

function makeAnalysis(overrides?: Partial<AiAnalysisResponse>): AiAnalysisResponse {
  return {
    source: 'gemini',
    category: 'Public Infrastructure',
    urgency: 'High',
    assistantReply: 'Analyzed water leak.',
    observedFromImage: [],
    visibleHazards: [],
    evidenceSummary: '',
    uncertainties: [],
    safetyNotice: null,
    suggestedTitle: 'Water Pipe Burst Near Building B',
    suggestedSummary: 'Reported water pipe burst near Building B entrance.',
    detectedLocation: '',
    components: [
      {
        id: 'location_confirmation',
        type: 'location_confirmation',
        registryName: 'LocationConfirmationCard',
        question: 'Confirm the exact location',
        optional: false,
      },
      {
        id: 'water_flow',
        type: 'single_choice_chips',
        registryName: 'SingleChoiceChips',
        question: 'How fast is the water flowing?',
        optional: false,
        options: [
          { id: 'slow', label: 'Slow drip' },
          { id: 'fast', label: 'Flooding' },
        ],
      },
    ],
    ...overrides,
  };
}

test('Location sync: updates draft.location for location_confirmation regardless of component ID', () => {
  const analysis = makeAnalysis({
    components: [
      {
        id: 'incident_location',
        type: 'location_confirmation',
        registryName: 'LocationConfirmationCard',
        question: 'Confirm exact street or landmark',
        optional: false,
      },
    ],
  });

  const initial = makeEmptyDraft({ analysis });
  const updated = applyAnswerToDraft(initial, 'incident_location', 'Building B, North Gate');

  assert.equal(updated.location, 'Building B, North Gate');
  assert.equal(updated.answers.incident_location, 'Building B, North Gate');
});

test('Location sync: works with explicit componentType when analysis is not yet attached', () => {
  const initial = makeEmptyDraft();
  const updated = applyAnswerToDraft(
    initial,
    'location_confirmation',
    '37.77490, -122.41940 (GPS)',
    'location_confirmation',
  );

  assert.equal(updated.location, '37.77490, -122.41940 (GPS)');
  assert.equal(updated.answers.location_confirmation, '37.77490, -122.41940 (GPS)');
});

test('Location sync: does not overwrite confirmed location with empty or whitespace value', () => {
  const analysis = makeAnalysis();
  const initial = makeEmptyDraft({
    location: 'Building B, North Gate',
    analysis,
    answers: { location_confirmation: 'Building B, North Gate' },
  });

  const afterBlank = applyAnswerToDraft(initial, 'location_confirmation', '   ');
  assert.equal(afterBlank.location, 'Building B, North Gate');
});

test('Category override regeneration: preserves previous answers, attachments, and location while replacing analysis', () => {
  const att = {
    id: 'att-1',
    originalName: 'pipe.png',
    mimeType: 'image/png',
    sizeBytes: 1200,
    url: '/api/attachments/att-1',
    isImage: true,
  };
  const initial = makeEmptyDraft({
    location: 'Building B',
    attachments: [att],
    answers: {
      location_confirmation: 'Building B',
      water_flow: 'Flooding',
    },
    analysis: makeAnalysis({ category: 'Public Infrastructure' }),
  });

  const regenerated = makeAnalysis({
    category: 'Health & Environment',
    components: [
      {
        id: 'confirmed_location_pin',
        type: 'location_confirmation',
        registryName: 'LocationConfirmationCard',
        question: 'Confirm affected area',
        optional: false,
      },
      {
        id: 'contamination_risk',
        type: 'single_choice_chips',
        registryName: 'SingleChoiceChips',
        question: 'Is there a chemical odor?',
        optional: false,
        options: [
          { id: 'yes', label: 'Yes' },
          { id: 'no', label: 'No' },
        ],
      },
    ],
  });

  const next = applyAnalysisToDraft(initial, regenerated);
  assert.equal(next.analysis?.category, 'Health & Environment');
  assert.equal(next.location, 'Building B');
  assert.equal(next.attachments.length, 1);
  assert.equal(next.answers.water_flow, 'Flooding');
  assert.equal(next.answers.confirmed_location_pin, 'Building B');
});

test('Category override failure: clearing analysis to null preserves user answers and attachments', () => {
  const initial = makeEmptyDraft({
    location: 'Oak Street',
    answers: { custom_note: 'Blocking eastbound lane' },
    analysis: makeAnalysis(),
  });

  const failed = applyAnalysisToDraft(initial, null);
  assert.equal(failed.analysis, null);
  assert.equal(failed.location, 'Oak Street');
  assert.equal(failed.answers.custom_note, 'Blocking eastbound lane');
});
