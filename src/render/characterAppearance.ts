export interface CharacterAppearance {
  readonly jersey: { readonly base: number; readonly panels: number; readonly trim: number; readonly number?: string };
  readonly shorts: { readonly base: number; readonly panels: number };
  readonly shoes: { readonly upper: number; readonly accent: number; readonly sole: number };
  readonly socks: { readonly color: number; readonly height: 'low' | 'crew'; readonly stripe?: number };
  readonly skin: number;
  readonly hair: { readonly color: number; readonly style: 'swept' | 'crop' | 'curls' };
  readonly wristbands?: { readonly left?: number; readonly right?: number };
}

export const CHARACTER_APPEARANCES = {
  blue: {
    jersey: { base: 0x327fdc, panels: 0x22589e, trim: 0xc3f0ff, number: '7' },
    shorts: { base: 0x263855, panels: 0x42618d },
    shoes: { upper: 0xe9eff5, accent: 0x346cc0, sole: 0xc4ad8c },
    socks: { color: 0xe8eff4, height: 'crew', stripe: 0x427bcc },
    skin: 0xf0c39a,
    hair: { color: 0x39291f, style: 'swept' },
    wristbands: { right: 0xe6edf2 },
  },
  red: {
    jersey: { base: 0xe85a50, panels: 0xa3333d, trim: 0xffc68b, number: '12' },
    shorts: { base: 0x35252e, panels: 0x7d3b49 },
    shoes: { upper: 0xf2eee8, accent: 0xc1464b, sole: 0xc1aa90 },
    socks: { color: 0xf3e7dd, height: 'low' },
    skin: 0xd9a57c,
    hair: { color: 0x231e21, style: 'crop' },
  },
  gold: {
    jersey: { base: 0xdd9c36, panels: 0x9d542c, trim: 0xffebad, number: '23' },
    shorts: { base: 0x322941, panels: 0x71628f },
    shoes: { upper: 0xe4d6f1, accent: 0x745494, sole: 0xe6c294 },
    socks: { color: 0xf2e5d7, height: 'crew', stripe: 0x745494 },
    skin: 0x9c5e40,
    hair: { color: 0x30212c, style: 'curls' },
    wristbands: { left: 0x967bb0, right: 0xf5dfaa },
  },
} as const satisfies Record<string, CharacterAppearance>;

export type AppearancePreset = keyof typeof CHARACTER_APPEARANCES;
