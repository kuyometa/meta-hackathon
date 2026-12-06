// Offline rule-based advice for the demo room's runs that have no recorded Muse Glimmer
// analysis (#155, #161; the recordings are in demoV3Glimmer.ts). Labelled `demo` (shown as
// "Rule-based", never as Glimmer). Every line
// follows that stop's recorded baseline run (contracts/fixtures/demo-v3, README table).
// `runId` is filled in with the run being explained.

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

const anchorBookshelf = (why: string, priority: Recommendation['priority']): Recommendation => ({
  id: 'rec_01',
  title: 'Consider anchoring the bookshelf to the wall',
  why,
  actionType: 'anchor',
  targetObjectId: 'obj_01',
  priority,
  uncertainty: 'Wall type and existing anchoring could not be determined from the photo.',
  sourceRefs: [source.id],
});

const skateboardDown = (why: string, priority: Recommendation['priority']): Recommendation => ({
  id: 'rec_02',
  title: 'Consider keeping the skateboard on the floor',
  why,
  actionType: 'move_object',
  targetObjectId: 'obj_10',
  priority,
  uncertainty: 'Its weight is a typical value, not measured.',
  sourceRefs: [source.id],
});

function advice(
  headline: string,
  observations: Observation[],
  recommendations: Recommendation[],
): SafetyAnalysis {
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
  'Nothing serious moved at this strength',
  [seen('obj_04', 'In this scenario the wooden chair wobbled.', 'low')],
  [anchorBookshelf('It stayed up at this strength, but tipped over in the Violent training shake.', 'medium')],
);

export const analysisByScenario: Record<string, SafetyAnalysis> = {
  shake_training_mmi5_v1: calm,
  shake_training_mmi6_v1: calm,
  shake_training_mmi7_v1: advice(
    'Little moved at this strength',
    [
      seen('obj_01', 'In this scenario the bookshelf rocked slightly.', 'low'),
      seen('obj_10', 'In this scenario the skateboard slid on top of the bookshelf.', 'low'),
    ],
    [
      anchorBookshelf('It rocked at this strength, and tipped over in the Violent training shake.', 'medium'),
      skateboardDown('It slid on top of the bookshelf, and fell off in stronger shakes.', 'low'),
    ],
  ),
  shake_training_mmi8_v1: advice(
    'Keep the skateboard off the top of the bookshelf',
    [
      seen('obj_10', 'In this scenario the skateboard fell from the top of the bookshelf.', 'medium'),
      seen('obj_01', 'In this scenario the bookshelf rocked but stayed up.', 'low'),
    ],
    [
      skateboardDown('It fell from the top of the bookshelf in the simulation.', 'high'),
      anchorBookshelf('It rocked at this strength, and tipped over in the Violent training shake.', 'medium'),
    ],
  ),
  shake_training_strong_v1: advice(
    'Anchor the bookshelf and keep the way to the door clear',
    [
      seen('obj_01', 'In this scenario the bookshelf tipped over.', 'medium'),
      seen('obj_03', 'In this scenario the desk slid into the way to the door.', 'medium'),
      seen('obj_06', 'In this scenario the office chair tipped and blocked the way to the door.', 'low'),
      seen('obj_10', 'In this scenario the skateboard fell from the top of the bookshelf.', 'medium'),
    ],
    [
      anchorBookshelf('It tipped over in the simulation, and the way to the door was blocked.', 'high'),
      skateboardDown('It fell from the top of the bookshelf in the simulation.', 'medium'),
      {
        id: 'rec_03',
        title: 'Consider locking the office chair’s castors or putting it away',
        why: 'It tipped and blocked the way to the door in the simulation.',
        actionType: 'anchor',
        targetObjectId: 'obj_06',
        priority: 'medium',
        uncertainty: 'Castor brakes could not be seen in the photo.',
        sourceRefs: [source.id],
      },
    ],
  ),
};
