export const bindings = {
  climb: ['W', 'Up', '↑'],
  drop: ['S', 'Down', '↓'],
  drive: ['D', 'Right', '→'],
  stall: ['A', 'Left', '←'],
} as const;
export const resolution = {
  balanced: 2_100_000,
  native: 8_294_400,
  ultra: 12_000_000,
};
export type Quality = keyof typeof resolution;
export function axes(keys: Set<string>, x: number, y: number) {
  const held = ([code, arrow]: readonly string[]) =>
    Number(keys.has('Arrow' + arrow) || keys.has('Key' + code));
  const pressure = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 0.45 : 1;
  return [
    y || pressure * (held(bindings.climb) - held(bindings.drop)),
    x || held(bindings.drive) - held(bindings.stall),
  ];
}
