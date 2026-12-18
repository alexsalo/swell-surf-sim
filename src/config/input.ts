export const layouts = {
  directional: {
    climb: ['W', 'Up', '↑'],
    drop: ['S', 'Down', '↓'],
    drive: ['D', 'Right', '→'],
    stall: ['A', 'Left', '←'],
  },
  classic: {
    climb: ['D', 'Right', '→'],
    drop: ['A', 'Left', '←'],
    drive: ['W', 'Up', '↑'],
    stall: ['S', 'Down', '↓'],
  },
} as const;
export type Layout = keyof typeof layouts;
export const resolution = {
  balanced: 2_100_000,
  native: 8_294_400,
  ultra: 12_000_000,
};
export type Quality = keyof typeof resolution;
export function axes(layout: Layout, keys: Set<string>, x: number, y: number) {
  const bindings = layouts[layout];
  const held = ([code, arrow]: readonly string[]) =>
    Number(keys.has('Arrow' + arrow) || keys.has('Key' + code));
  const [steer, trim] = layout === 'classic' ? [x, y] : [y, x];
  return [
    steer || held(bindings.climb) - held(bindings.drop),
    trim || held(bindings.drive) - held(bindings.stall),
  ];
}
