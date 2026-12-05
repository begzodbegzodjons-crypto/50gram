import type { MediaItem } from '@50gram/shared';

const photo = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1200&q=80`;

/** Curated, reliably hosted media for the demo content pickers. */
export const MEDIA_LIBRARY: ReadonlyArray<MediaItem & { label: string }> = [
  { url: photo('photo-1500530855697-b586d89ba3ee'), type: 'image', label: 'Tabiat' },
  { url: photo('photo-1519681393784-d120267933ba'), type: 'image', label: 'Tog‘lar' },
  { url: photo('photo-1493246507139-91e8fad9978e'), type: 'image', label: 'Ko‘l' },
  { url: photo('photo-1507525428034-b723cf961d3e'), type: 'image', label: 'Dengiz' },
  { url: photo('photo-1470770841072-f978cf4d019e'), type: 'image', label: 'Manazara' },
  { url: photo('photo-1464822759023-fed622ff2c3b'), type: 'image', label: 'Cho‘qqi' },
  { url: photo('photo-1477959858617-67f85cf4f1df'), type: 'image', label: 'Shahar' },
  { url: photo('photo-1519125323398-675f0ddb6308'), type: 'image', label: 'Kofe' },
  { url: photo('photo-1441974231531-c6227db76b6e'), type: 'image', label: 'O‘rmon' },
  { url: photo('photo-1504674900247-0877df9cc836'), type: 'image', label: 'Taom' },
  { url: photo('photo-1524504388940-b1c1722653e1'), type: 'image', label: 'Portret' },
  { url: photo('photo-1544005313-94ddf0286df2'), type: 'image', label: 'Gullar' },
];

export const SAMPLE_VIDEOS: ReadonlyArray<string> = [
  'https://storage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
  'https://storage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
  'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
  'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4',
  'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
];
