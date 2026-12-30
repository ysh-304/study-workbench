import type { AmbientParticlePreset, BuiltinAmbientSoundId } from '../types/models';

export const FOLLOW_GLOBAL_SCENE_ID = 'follow-global';

export interface StudySceneDescriptor {
  id: string;
  name: string;
  tag: string;
  particlePreset: AmbientParticlePreset;
  defaultSoundId: BuiltinAmbientSoundId;
  backgroundCss: string;
  glowCss: string;
  accentHex: string;
}

export interface BuiltinSoundDescriptor {
  id: Exclude<BuiltinAmbientSoundId, 'auto' | 'none'>;
  label: string;
}

export const BUILTIN_STUDY_SCENES: StudySceneDescriptor[] = [
  {
    id: 'study-snow',
    name: '雪山书房',
    tag: '雪山',
    particlePreset: 'snow',
    defaultSoundId: 'forest',
    backgroundCss:
      'radial-gradient(ellipse at 25% 20%, rgba(186,230,253,0.32), transparent 55%), radial-gradient(ellipse at 80% 82%, rgba(251,191,36,0.16), transparent 50%), linear-gradient(155deg, #0f172a 0%, #1e3a5f 48%, #334155 100%)',
    glowCss: 'radial-gradient(circle at 50% 0%, rgba(224,242,254,0.22), transparent 62%)',
    accentHex: '#38bdf8',
  },
  {
    id: 'study-sakura',
    name: '京都樱庭',
    tag: '樱庭',
    particlePreset: 'sakura',
    defaultSoundId: 'stream',
    backgroundCss:
      'radial-gradient(ellipse at 72% 18%, rgba(253,164,175,0.34), transparent 52%), radial-gradient(ellipse at 18% 82%, rgba(254,215,170,0.24), transparent 52%), linear-gradient(145deg, #2e1f3d 0%, #5c3756 46%, #8f5c78 100%)',
    glowCss: 'radial-gradient(circle at 65% 25%, rgba(255,228,230,0.22), transparent 58%)',
    accentHex: '#fb7185',
  },
  {
    id: 'study-rain',
    name: '雨山暖灯',
    tag: '雨景',
    particlePreset: 'rain',
    defaultSoundId: 'rain',
    backgroundCss:
      'radial-gradient(ellipse at 78% 76%, rgba(245,158,11,0.28), transparent 48%), radial-gradient(ellipse at 20% 24%, rgba(56,189,248,0.2), transparent 55%), linear-gradient(160deg, #0c1824 0%, #19303f 50%, #263f48 100%)',
    glowCss: 'radial-gradient(circle at 80% 70%, rgba(251,191,36,0.18), transparent 55%)',
    accentHex: '#fbbf24',
  },
  {
    id: 'study-forest',
    name: '晨雾林屋',
    tag: '森系',
    particlePreset: 'sunmotes',
    defaultSoundId: 'forest',
    backgroundCss:
      'radial-gradient(ellipse at 26% 18%, rgba(167,243,208,0.26), transparent 55%), radial-gradient(ellipse at 78% 75%, rgba(253,230,138,0.16), transparent 50%), linear-gradient(150deg, #0d231d 0%, #194338 50%, #2f604e 100%)',
    glowCss: 'radial-gradient(circle at 22% 16%, rgba(209,250,229,0.22), transparent 60%)',
    accentHex: '#34d399',
  },
  {
    id: 'study-summer',
    name: '晴夏海窗',
    tag: '海窗',
    particlePreset: 'sunmotes',
    defaultSoundId: 'ocean',
    backgroundCss:
      'radial-gradient(ellipse at 72% 16%, rgba(254,240,138,0.26), transparent 48%), radial-gradient(ellipse at 22% 76%, rgba(56,189,248,0.34), transparent 55%), linear-gradient(165deg, #0c4a6e 0%, #0369a1 48%, #0d9488 100%)',
    glowCss: 'radial-gradient(circle at 68% 12%, rgba(254,249,195,0.22), transparent 52%)',
    accentHex: '#22d3ee',
  },
  {
    id: 'study-night',
    name: '星夜阁楼',
    tag: '星夜',
    particlePreset: 'stars',
    defaultSoundId: 'night',
    backgroundCss:
      'radial-gradient(ellipse at 50% 12%, rgba(129,140,248,0.26), transparent 55%), radial-gradient(ellipse at 82% 85%, rgba(192,132,252,0.18), transparent 48%), linear-gradient(165deg, #090d1f 0%, #171c3a 52%, #1e1b4b 100%)',
    glowCss: 'radial-gradient(circle at 50% 15%, rgba(165,180,252,0.2), transparent 55%)',
    accentHex: '#818cf8',
  },
];

export const BUILTIN_AMBIENT_SOUNDS: BuiltinSoundDescriptor[] = [
  { id: 'rain', label: '窗外细雨' },
  { id: 'ocean', label: '海浪拍岸' },
  { id: 'stream', label: '山涧清泉' },
  { id: 'forest', label: '林间微风' },
  { id: 'campfire', label: '篝火噼啪' },
  { id: 'night', label: '夏夜虫鸣' },
];

export function getSceneById(sceneId: string): StudySceneDescriptor {
  return BUILTIN_STUDY_SCENES.find((s) => s.id === sceneId) ?? BUILTIN_STUDY_SCENES[0];
}

export function resolveParticlePreset(
  sceneId: string,
  override: 'auto' | AmbientParticlePreset,
): AmbientParticlePreset {
  if (override !== 'auto') return override;
  if (sceneId.startsWith('custom:') || sceneId === FOLLOW_GLOBAL_SCENE_ID) return 'none';
  return getSceneById(sceneId).particlePreset;
}
