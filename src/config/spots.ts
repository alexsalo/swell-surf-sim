export const SPOTS = {
  uluwatu: {
    id: 'uluwatu',
    name: 'Uluwatu',
    location: 'Bukit Peninsula, Bali',
  },
  teahupoo: {
    id: 'teahupoo',
    name: 'Teahupo’o',
    location: 'Tahiti, French Polynesia',
  },
} as const;
export const WAVE_SIZE_LIST = [
  { id: 'fun', rangeFt: '4–6 ft' },
  { id: 'overhead', rangeFt: '7–9 ft' },
  { id: 'heavy', rangeFt: '11–15 ft' },
] as const;
