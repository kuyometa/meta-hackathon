// Offline rule-based advice for the office lobby's earthquake runs (#195). There is no
// Muse Glimmer recording for the lobby, so every stop is labelled `demo` (shown as
// "Rule-based", never as Glimmer). Every line follows that stop's recorded baseline run
// (contracts/fixtures/demo-lobby, README table). `runId` is filled in with the run explained.

import type { SafetyAnalysis } from './types';

type Observation = SafetyAnalysis['observations'][number];
type Recommendation = SafetyAnalysis['recommendations'][number];

const source = {
  id: 'src_afad_home_preparedness',
  title: 'AFAD home earthquake preparedness guidance',
  publisher: 'AFAD',
  url: null,
  accessedAt: null,
};

const seen = (objectId: string, text: string, confidence: Observation['confidence']): Observation => ({
  objectId,
  text,
  basis: 'simulation_event',
  confidence,
});

/** The recorded one-anchor fix (levels.json 'anchor-booth'): "Try this fix" compares it. */
const anchorBooth = (why: string, priority: Recommendation['priority']): Recommendation => ({
  id: 'rec_01',
  title: 'Consider anchoring the phone booth to the wall or floor',
  why,
  actionType: 'anchor',
  targetObjectId: 'obj_03',
  priority,
  uncertainty: 'How the booth is fixed to the building could not be seen in the photo.',
  sourceRefs: [source.id],
});

const movePlant = (why: string, priority: Recommendation['priority']): Recommendation => ({
  id: 'rec_02',
  title: 'Consider moving the small potted plant away from the way to the door',
  why,
  actionType: 'move_object',
  targetObjectId: 'obj_06',
  priority,
  uncertainty: 'Its weight is an estimate, not measured.',
  sourceRefs: [source.id],
});

const moveStanchions = (why: string, priority: Recommendation['priority']): Recommendation => ({
  id: 'rec_03',
  title: 'Consider moving the stanchions to the side wall',
  why,
  actionType: 'move_object',
  targetObjectId: 'obj_07',
  priority,
  uncertainty: 'The weight of their bases is an estimate.',
  sourceRefs: [source.id],
});

function advice(headline: string, observations: Observation[], recommendations: Recommendation[]): SafetyAnalysis {
  return {
    apiVersion: 'v1',
    moduleId: 'earthquake',
    runId: '',
    source: 'demo',
    headline,
    observations,
    recommendations,
    sources: [source],
    followUpQuestion: null,
    disclaimer: 'Prevention awareness tool, not a professional safety or structural assessment.',
    modelRun: { provider: 'fixture', status: 'mock', latencyMs: null },
  };
}

const calm = advice(
  'Nothing fell at this strength',
  [seen('obj_05', 'In this scenario a tall potted plant wobbled.', 'low')],
  [anchorBooth('It stayed up at this strength, but tipped over in the Violent training shake.', 'medium')],
);

export const analysisByScenario: Record<string, SafetyAnalysis> = {
  shake_training_mmi5_v1: calm,
  shake_training_mmi6_v1: calm,
  shake_training_mmi7_v1: advice(
    'Move the small potted plant',
    [seen('obj_06', 'In this scenario the small potted plant tipped over.', 'medium')],
    [
      movePlant('It tipped over at this strength.', 'medium'),
      anchorBooth('It stayed up at this strength, but tipped over in the Violent training shake.', 'medium'),
    ],
  ),
  shake_training_mmi8_v1: advice(
    'Move the small plant and the stanchions',
    [
      seen('obj_06', 'In this scenario the small potted plant tipped over and hit the phone booth.', 'medium'),
      seen('obj_07', 'In this scenario a stanchion tipped over.', 'medium'),
    ],
    [
      movePlant('It tipped over at this strength.', 'medium'),
      moveStanchions('One tipped over at this strength.', 'medium'),
      anchorBooth('It stayed up at this strength, but tipped over in the Violent training shake.', 'medium'),
    ],
  ),
  shake_training_strong_v1: advice(
    'Anchor the phone booth and keep the way to the door clear',
    [
      seen('obj_03', 'In this scenario the phone booth tipped over.', 'medium'),
      seen('obj_06', 'In this scenario the small potted plant fell into the way to the door.', 'medium'),
      seen('obj_07', 'In this scenario both stanchions tipped over.', 'medium'),
      seen('obj_01', 'In this scenario the chair tipped over.', 'low'),
    ],
    [
      anchorBooth('It tipped over in the simulation.', 'high'),
      movePlant('It fell into the way to the door in the simulation.', 'high'),
      moveStanchions('Both tipped over in the simulation.', 'medium'),
    ],
  ),
};
